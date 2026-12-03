import type { CardAssetVariant } from '@clodlog/shared';
import type { CardRecord, CardSummary } from '../types/catalog';
import { DATA_URL, fetchStaticJson } from './api';

interface ManifestVariantEntry {
  variant: string;
  foilType: string | null;
  foilMask: string | null;
  front: string;
  thumb: string;
  foil: string | null;
  etch: string | null;
}

interface SetManifest {
  setId: string;
  cards: Record<string, ManifestVariantEntry[]>;
}

type SearchIndexRow = [
  id: string,
  name: string,
  number: string,
  setId: string,
  rarity: string,
  smallImg: string,
];

const VARIANT_ORDER: Record<string, number> = {
  std: 0,
  ph: 1,
  sph: 2,
  mph: 3,
};

const setRecordsCache = new Map<string, Promise<CardRecord[]>>();
let searchIndexPromise: Promise<SearchIndexRow[]> | null = null;

export function resolveAssetUrl(assetPath: string | null | undefined): string | null {
  if (!assetPath) return null;
  if (assetPath.startsWith('http://') || assetPath.startsWith('https://')) {
    return assetPath;
  }
  return `${DATA_URL}${assetPath}`;
}

function normalizeVariants(entries?: ManifestVariantEntry[]): CardAssetVariant[] | undefined {
  if (!entries || entries.length === 0) return undefined;
  return [...entries]
    .sort((a, b) => (VARIANT_ORDER[a.variant] ?? 99) - (VARIANT_ORDER[b.variant] ?? 99))
    .map((entry) => ({
      variant: entry.variant,
      foilType: entry.foilType,
      foilMask: entry.foilMask,
      front: `/assets/${entry.front}`,
      thumb: `/assets/${entry.thumb}`,
      foil: entry.foil ? `/assets/${entry.foil}` : null,
      etch: entry.etch ? `/assets/${entry.etch}` : null,
    }));
}

async function loadSetRecords(setId: string): Promise<CardRecord[]> {
  const existing = setRecordsCache.get(setId);
  if (existing) return existing;

  const task = Promise.all([
    fetchStaticJson<Omit<CardRecord, 'setId' | 'variants'>[]>(`/data/cards/en/${setId}.json`),
    fetchStaticJson<SetManifest>(`/assets/${setId}/manifest.json`, { optional: true }),
  ])
    .then(([rawCards, manifest]) => {
      const manifestCards = manifest?.cards ?? {};
      return (rawCards ?? []).map((card) => ({
        ...card,
        subtypes: card.subtypes ?? [],
        types: card.types ?? [],
        setId,
        variants: normalizeVariants(manifestCards[card.id]),
      }));
    })
    .catch((err) => {
      setRecordsCache.delete(setId);
      throw err;
    });

  setRecordsCache.set(setId, task);
  return task;
}

function toSummary(card: CardRecord): CardSummary {
  return {
    id: card.id,
    name: card.name,
    supertype: card.supertype,
    subtypes: card.subtypes ?? [],
    hp: card.hp,
    types: card.types ?? [],
    number: card.number,
    rarity: card.rarity,
    setId: card.setId,
    images: card.images,
    variants: card.variants,
  };
}

export async function getCardsBySetId(setId: string): Promise<{ data: CardSummary[] }> {
  const records = await loadSetRecords(setId);
  return { data: records.map(toSummary) };
}

export async function getCardDetail(id: string): Promise<{ data: CardRecord }> {
  const dashIdx = id.indexOf('-');
  const setId = dashIdx > 0 ? id.slice(0, dashIdx) : id;
  const records = await loadSetRecords(setId);
  const hit = records.find((c) => c.id === id);
  if (!hit) {
    throw new Error(`Card not found: ${id}`);
  }
  return { data: hit };
}

async function loadSearchIndex(): Promise<SearchIndexRow[]> {
  if (!searchIndexPromise) {
    searchIndexPromise = fetchStaticJson<SearchIndexRow[]>('/data/search-index.json')
      .then((rows) => rows ?? [])
      .catch((err) => {
        searchIndexPromise = null;
        throw err;
      });
  }
  return searchIndexPromise;
}

export async function searchCards(query: string): Promise<{ data: CardSummary[] }> {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { data: [] };

  const rows = await loadSearchIndex();
  const matches: CardSummary[] = [];

  for (const row of rows) {
    const [id, name, number, setId, rarity, smallImg] = row;
    const hay = `${name} ${number} ${setId} ${rarity}`.toLowerCase();
    let ok = true;
    for (const token of tokens) {
      if (!hay.includes(token)) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;

    matches.push({
      id,
      name,
      supertype: 'Pokémon',
      subtypes: [],
      types: [],
      number,
      rarity: rarity || undefined,
      setId,
      images: {
        small: smallImg,
        large: smallImg.replace('.png', '_hires.png'),
      },
    });
    if (matches.length >= 60) break;
  }

  return { data: matches };
}
