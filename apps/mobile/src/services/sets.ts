import { queryOptions } from '@tanstack/react-query';
import type { CardSet } from '@clodlog/shared';
import { DATA_URL, fetchStaticJson, readCachedJson } from './api';

type SetAssetManifest = Record<string, { logo: string; symbol: string }>;

const SETS_PATH = '/data/sets/en.json';
const SET_MANIFEST_PATH = '/assets/_sets/manifest.json';
const SETS_STALE_MS = 1000 * 60 * 60 * 12;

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

function withLocalAssets(set: CardSet, manifest: SetAssetManifest | null): CardSet {
  const local = manifest?.[set.id];
  if (!local) throw new Error(`No logo for set ${set.id} in the set manifest`);
  return {
    ...set,
    images: {
      symbol: `${DATA_URL}/assets/${local.symbol}`,
      logo: `${DATA_URL}/assets/${local.logo}`,
    },
  };
}

async function fetchSetsCatalog(): Promise<SetsCatalog> {
  const [sets, manifest] = await Promise.all([
    fetchStaticJson<CardSet[]>(SETS_PATH, { cache: true }),
    fetchStaticJson<SetAssetManifest>(SET_MANIFEST_PATH, { cache: true }),
  ]);
  return buildCatalog(sets ?? [], manifest);
}

function readCachedCatalog() {
  const sets = readCachedJson<CardSet[]>(SETS_PATH);
  const manifest = readCachedJson<SetAssetManifest>(SET_MANIFEST_PATH);
  if (!sets || !manifest) return undefined;
  return {
    catalog: buildCatalog(sets.data, manifest.data),
    fetchedAt: Math.min(sets.fetchedAt, manifest.fetchedAt),
  };
}

function buildCatalog(sets: CardSet[], manifest: SetAssetManifest | null): SetsCatalog {
  const all = sets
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

const cachedCatalog = readCachedCatalog();

/** Starts from the catalog cached on the last launch and refreshes it in the background when stale */
export const setsCatalogQuery = queryOptions({
  queryKey: ['sets'],
  queryFn: fetchSetsCatalog,
  initialData: cachedCatalog?.catalog,
  initialDataUpdatedAt: cachedCatalog?.fetchedAt,
  staleTime: SETS_STALE_MS,
});
