import { queryOptions } from '@tanstack/react-query';
import type { CardSet } from '@clodlog/shared';
import { DATA_URL, fetchStaticJson } from './api';

type SetAssetManifest = Record<string, { logo?: string; symbol?: string }>;

export interface SetSeries {
  title: string;
  sets: CardSet[];
}

export interface SetsCatalog {
  /** Every set, newest release first */
  all: CardSet[];
  /** Series in order of their newest release, each holding its sets newest first */
  series: SetSeries[];
  byId: ReadonlyMap<string, CardSet>;
}

function resolveSetAsset(rel: string | undefined, fallback: string): string {
  return rel ? `${DATA_URL}/assets/${rel}` : fallback;
}

function withLocalAssets(set: CardSet, manifest: SetAssetManifest | null): CardSet {
  const local = manifest?.[set.id];
  if (!local) return set;
  return {
    ...set,
    images: {
      symbol: resolveSetAsset(local.symbol, set.images.symbol),
      logo: resolveSetAsset(local.logo, set.images.logo),
    },
  };
}

async function getSetsCatalog(): Promise<SetsCatalog> {
  const [sets, manifest] = await Promise.all([
    fetchStaticJson<CardSet[]>('/data/sets/en.json'),
    fetchStaticJson<SetAssetManifest>('/assets/_sets/manifest.json', { optional: true }),
  ]);

  const all = (sets ?? [])
    .map((set) => withLocalAssets(set, manifest))
    .sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));

  const seriesByTitle = new Map<string, CardSet[]>();
  for (const set of all) {
    const group = seriesByTitle.get(set.series);
    if (group) group.push(set);
    else seriesByTitle.set(set.series, [set]);
  }

  return {
    all,
    series: Array.from(seriesByTitle, ([title, grouped]) => ({ title, sets: grouped })),
    byId: new Map(all.map((set) => [set.id, set])),
  };
}

export const setsCatalogQuery = queryOptions({
  queryKey: ['sets'],
  queryFn: getSetsCatalog,
  staleTime: Infinity,
});
