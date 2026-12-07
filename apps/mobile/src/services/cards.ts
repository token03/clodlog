import { queryOptions } from '@tanstack/react-query';
import type { CardAssetVariant, CardSet } from '@clodlog/shared';
import type { CardRecord, CardSummary } from '../types/catalog';
import { DATA_URL, fetchStaticJson, readCachedJson } from './api';
import { getPrimaryPriceCents } from './prices';
import {
  activeFilterCount,
  buildFilterSections,
  ENERGY_TYPES,
  HAS_BITS,
  LEGAL_BITS,
  numberingOf,
  type CardFacets,
  type CardFilters,
} from './cardFilters';
import {
  buildIndexedCards,
  SEARCH_INDEX_COLUMNS,
  searchIndexedCards,
  type SearchIndexRow,
} from './search';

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

const VARIANT_ORDER: Record<string, number> = {
  std: 0,
  ph: 1,
  sph: 2,
  mph: 3,
};

const setRecordsCache = new Map<string, Promise<CardRecord[]>>();
let indexedCardsPromise: Promise<ReturnType<typeof buildIndexedCards>> | null = null;

export interface CardTextureUris {
  front: string;
  foil: string | null;
  etch: string | null;
}

export function resolveCardTextures(variant: CardAssetVariant): CardTextureUris {
  return {
    front: assetUrl(variant.front),
    foil: resolveAssetUrl(variant.foil),
    etch: resolveAssetUrl(variant.etch),
  };
}

export function assetUrl(assetPath: string): string {
  return `${DATA_URL}${assetPath}`;
}

export function resolveAssetUrl(assetPath: string | null | undefined): string | null {
  return assetPath ? assetUrl(assetPath) : null;
}

function normalizeVariants(
  cardId: string,
  entries: ManifestVariantEntry[] | undefined
): CardAssetVariant[] {
  if (!entries || entries.length === 0) throw new Error(`No art for ${cardId} in its set manifest`);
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
    fetchStaticJson<SetManifest>(`/assets/${setId}/manifest.json`),
  ])
    .then(([rawCards, manifest]) => {
      const manifestCards = manifest?.cards ?? {};
      return (rawCards ?? []).map((card) => ({
        ...card,
        subtypes: card.subtypes ?? [],
        types: card.types ?? [],
        setId,
        variants: normalizeVariants(card.id, manifestCards[card.id]),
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
    thumb: card.variants[0]!.thumb,
    variants: card.variants,
  };
}

async function getCardsBySetId(setId: string): Promise<{ data: CardSummary[] }> {
  const records = await loadSetRecords(setId);
  return { data: records.map(toSummary) };
}

async function getCardDetail(id: string): Promise<{ data: CardRecord }> {
  const dashIdx = id.indexOf('-');
  const setId = dashIdx > 0 ? id.slice(0, dashIdx) : id;
  const records = await loadSetRecords(setId);
  const hit = records.find((c) => c.id === id);
  if (!hit) {
    throw new Error(`Card not found: ${id}`);
  }
  return { data: hit };
}

export function cardThumbUri(card: Pick<CardSummary, 'thumb'>): string {
  return assetUrl(card.thumb);
}

export function setCardsQuery(setId: string) {
  return queryOptions({
    queryKey: ['cards', { setId }],
    queryFn: () => getCardsBySetId(setId),
  });
}

export function cardDetailQuery(cardId: string) {
  return queryOptions({
    queryKey: ['card', cardId],
    queryFn: () => getCardDetail(cardId),
  });
}

const SEARCH_INDEX_PATH = '/data/search-index.json';
const SEARCH_INDEX_STALE_MS = 1000 * 60 * 60 * 12;

async function loadSearchIndexRows(): Promise<SearchIndexRow[]> {
  const cached = readCachedJson<SearchIndexRow[]>(SEARCH_INDEX_PATH);
  const fresh = cached && Date.now() - cached.fetchedAt < SEARCH_INDEX_STALE_MS;
  if (fresh && cached.data[0]?.length === SEARCH_INDEX_COLUMNS) return cached.data;
  const rows = (await fetchStaticJson<SearchIndexRow[]>(SEARCH_INDEX_PATH, { cache: true })) ?? [];
  const columns = rows[0]?.length ?? SEARCH_INDEX_COLUMNS;
  if (columns !== SEARCH_INDEX_COLUMNS) {
    throw new Error(
      `Search index has ${columns} columns, expected ${SEARCH_INDEX_COLUMNS}: rebuild and upload it`
    );
  }
  return rows;
}

export function preloadSearchIndex(): Promise<ReturnType<typeof buildIndexedCards>> {
  if (!indexedCardsPromise) {
    indexedCardsPromise = loadSearchIndexRows()
      .then(buildIndexedCards)
      .catch((err) => {
        indexedCardsPromise = null;
        throw err;
      });
  }
  return indexedCardsPromise;
}

async function searchCards(
  query: string,
  filters: CardFilters,
  pricesByCard?: Record<string, Record<string, number>>
): Promise<{ data: CardSummary[] }> {
  const indexed = await preloadSearchIndex();
  const lookupPrice = pricesByCard
    ? (id: string) => getPrimaryPriceCents(pricesByCard[id])
    : undefined;
  return { data: searchIndexedCards(indexed, query, filters, lookupPrice) };
}

export function cardSearchQuery(
  query: string,
  filters: CardFilters,
  pricesByCard: Record<string, Record<string, number>> | undefined
) {
  return queryOptions({
    queryKey: ['card-search', query, filters, Boolean(pricesByCard)],
    queryFn: () => searchCards(query, filters, pricesByCard),
    enabled: query.length > 0 || activeFilterCount(filters) > 0,
    placeholderData: (previous) => previous,
  });
}

/** The parsed search index, for counting filter matches synchronously while picking */
export const searchIndexQuery = queryOptions({
  queryKey: ['search-index'],
  queryFn: preloadSearchIndex,
  staleTime: Infinity,
});

const SUPERTYPE_KINDS: Record<string, CardFacets['kind']> = {
  Pokémon: 'P',
  Trainer: 'T',
  Energy: 'E',
};

const TYPE_CODES = new Map(ENERGY_TYPES.map((type) => [type.label, type.value]));

function typeCodes(types: readonly string[] | undefined): string {
  return (types ?? []).map((type) => TYPE_CODES.get(type) ?? '').join('');
}

/** The same facets the search index carries, read from a full card record */
function facetsOfRecord(card: CardRecord, set: CardSet): CardFacets {
  const kind = SUPERTYPE_KINDS[card.supertype] ?? 'P';
  const legal =
    (card.legalities?.standard === 'Legal' ? LEGAL_BITS.standard! : 0) |
    (card.legalities?.expanded === 'Legal' ? LEGAL_BITS.expanded! : 0);
  const has =
    (card.abilities?.length ? HAS_BITS.ability! : 0) |
    (kind === 'P' && card.rules?.length ? HAS_BITS.ruleBox! : 0) |
    (card.ancientTrait ? HAS_BITS.ancientTrait! : 0) |
    (card.flavorText ? HAS_BITS.flavor! : 0);
  return {
    kind,
    subtypes: card.subtypes ?? [],
    types: typeCodes(card.types),
    hp: Number(card.hp ?? 0),
    weaknesses: typeCodes(card.weaknesses?.map((w) => w.type)),
    resistances: typeCodes(card.resistances?.map((r) => r.type)),
    retreat: card.convertedRetreatCost ?? (kind === 'P' ? 0 : -1),
    regulationMark: card.regulationMark ?? '',
    legal,
    has,
    rarity: card.rarity ?? '',
    series: set.series,
    setId: set.id,
    setName: set.name,
    setCode: set.ptcgoCode ?? '',
    numbering: numberingOf(card.number, set.printedTotal),
  };
}

/** Filter facets for every card in a set, keyed by card id */
export function setCardFacetsQuery(set: CardSet | undefined) {
  return queryOptions({
    queryKey: ['set-card-facets', set?.id],
    queryFn: async () => {
      const records = await loadSetRecords(set!.id);
      return new Map(records.map((card) => [card.id, facetsOfRecord(card, set!)]));
    },
    enabled: Boolean(set),
    staleTime: Infinity,
  });
}

/** Filter sections with options drawn from the search index */
export const filterSectionsQuery = queryOptions({
  queryKey: ['filter-sections'],
  queryFn: async () => buildFilterSections((await preloadSearchIndex()).map((c) => c.facets)),
  staleTime: Infinity,
});
