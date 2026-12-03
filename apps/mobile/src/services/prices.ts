import type {
  CardVariantPriceMap,
  LatestPricesIndex,
  SetPriceSidecar,
  VariantPriceSeries,
} from '../types/catalog';
import { fetchStaticJson } from './api';

export type PriceRangeKey = '1M' | '3M' | '1Y' | 'ALL';

const PRIMARY_VARIANT_PRIORITY = [
  'holo',
  'normal',
  '1stHolo',
  'unlimitedHolo',
  '1stNormal',
  'unlimitedNormal',
  'reverse',
  'pokeball',
  'masterball',
] as const;

export const PRICE_VARIANT_LABELS: Record<string, string> = {
  normal: 'Normal',
  holo: 'Holo',
  reverse: 'Reverse',
  pokeball: 'Poké Ball',
  masterball: 'Master Ball',
  '1stHolo': '1st Ed Holo',
  '1stNormal': '1st Ed',
  unlimitedHolo: 'Unlimited Holo',
  unlimitedNormal: 'Unlimited',
  '1st': '1st Ed',
  unlimited: 'Unlimited',
};

let latestPromise: Promise<LatestPricesIndex | null> | null = null;
const setPriceCache = new Map<string, Promise<SetPriceSidecar | null>>();

export async function getLatestPrices(): Promise<LatestPricesIndex | null> {
  if (!latestPromise) {
    latestPromise = fetchStaticJson<LatestPricesIndex>('/data/prices/en/latest.json', {
      optional: true,
    }).catch(() => {
      latestPromise = null;
      return null;
    });
  }
  return latestPromise;
}

export async function getSetPrices(setId: string): Promise<SetPriceSidecar | null> {
  const existing = setPriceCache.get(setId);
  if (existing) return existing;

  const task = fetchStaticJson<SetPriceSidecar>(`/data/prices/en/${setId}.json`, {
    optional: true,
  }).catch(() => {
    setPriceCache.delete(setId);
    return null;
  });

  setPriceCache.set(setId, task);
  return task;
}

/** Pick the headline market price (in cents) for grid badges, sorting, and portfolio totals */
export function getPrimaryPriceCents(
  priceMap: Record<string, number> | CardVariantPriceMap | undefined
): number | null {
  if (!priceMap) return null;
  for (const key of PRIMARY_VARIANT_PRIORITY) {
    const entry = priceMap[key];
    if (entry == null) continue;
    const cents = typeof entry === 'number' ? entry : entry.m;
    if (cents > 0) return cents;
  }
  let best: number | null = null;
  for (const entry of Object.values(priceMap)) {
    const cents = typeof entry === 'number' ? entry : entry.m;
    if (cents > 0 && (best === null || cents > best)) best = cents;
  }
  return best;
}

/** Match an asset variant code (std / ph / sph / mph) to the best matching price finish key */
export function resolvePriceKeyForVariant(
  priceMap: CardVariantPriceMap | undefined,
  assetVariant?: string | null
): string | null {
  if (!priceMap) return null;
  const keys = Object.keys(priceMap);
  if (keys.length === 0) return null;

  const v = (assetVariant ?? 'std').toLowerCase();
  if (v === 'mph' && priceMap.masterball) return 'masterball';
  if (v === 'sph' && priceMap.pokeball) return 'pokeball';
  if (v === 'ph' && priceMap.reverse) return 'reverse';

  for (const pref of PRIMARY_VARIANT_PRIORITY) {
    if (priceMap[pref]) return pref;
  }
  return keys[0] ?? null;
}

export function formatPrice(cents: number | null | undefined, compact = false): string {
  if (cents == null || !Number.isFinite(cents) || cents <= 0) return '';
  const dollars = cents / 100;
  if (compact) {
    if (dollars >= 1000) {
      return `$${(dollars / 1000).toFixed(dollars >= 10000 ? 0 : 1)}k`;
    }
    if (dollars >= 100) {
      return `$${Math.round(dollars)}`;
    }
    return `$${dollars.toFixed(2)}`;
  }
  return `$${dollars.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export interface ChartPoint {
  day: number;
  cents: number;
  label: string;
}

export interface PriceSeriesSummary {
  points: ChartPoint[];
  latestCents: number;
  startCents: number;
  minCents: number;
  maxCents: number;
  deltaCents: number;
  deltaPct: number;
}

function dayOffsetToLabel(epochMs: number, dayOffset: number): string {
  const d = new Date(epochMs + dayOffset * 86_400_000);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[d.getUTCMonth()]} ${d.getUTCDate()}, '${String(d.getUTCFullYear()).slice(-2)}`;
}

const RANGE_DAYS: Record<PriceRangeKey, number | null> = {
  '1M': 30,
  '3M': 90,
  '1Y': 365,
  ALL: null,
};

export function buildPriceChartData(
  series: VariantPriceSeries,
  epochIso: string,
  updatedIso: string,
  range: PriceRangeKey
): PriceSeriesSummary {
  const epochMs = Date.parse(`${epochIso}T00:00:00Z`);
  const updatedMs = Date.parse(`${updatedIso}T00:00:00Z`);
  const endDay = Math.max(0, Math.round((updatedMs - epochMs) / 86_400_000));

  const raw = series.h;
  const windowDays = RANGE_DAYS[range];
  const startDay = windowDays == null ? (raw[0]?.[0] ?? endDay) : Math.max(raw[0]?.[0] ?? 0, endDay - windowDays);

  // Carry the last known price at or before startDay so the curve always spans the selected window cleanly
  let carryCents = raw[0]?.[1] ?? series.m;
  const points: ChartPoint[] = [];

  for (const [d, c] of raw) {
    if (d < startDay) {
      carryCents = c;
      continue;
    }
    if (points.length === 0 && d > startDay) {
      points.push({ day: startDay, cents: carryCents, label: dayOffsetToLabel(epochMs, startDay) });
    }
    points.push({ day: d, cents: c, label: dayOffsetToLabel(epochMs, d) });
  }

  if (points.length === 0) {
    points.push({ day: startDay, cents: carryCents, label: dayOffsetToLabel(epochMs, startDay) });
  }

  const last = points[points.length - 1]!;
  if (last.day < endDay) {
    points.push({ day: endDay, cents: series.m, label: dayOffsetToLabel(epochMs, endDay) });
  }

  let minCents = points[0]!.cents;
  let maxCents = points[0]!.cents;
  for (const p of points) {
    if (p.cents < minCents) minCents = p.cents;
    if (p.cents > maxCents) maxCents = p.cents;
  }

  const startCents = points[0]!.cents;
  const latestCents = points[points.length - 1]!.cents;
  const deltaCents = latestCents - startCents;
  const deltaPct = startCents > 0 ? (deltaCents / startCents) * 100 : 0;

  return {
    points,
    latestCents,
    startCents,
    minCents,
    maxCents,
    deltaCents,
    deltaPct,
  };
}
