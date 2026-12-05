import { queryOptions } from '@tanstack/react-query';
import type { CardAssetVariant } from '@clodlog/shared';
import type { CardRecord, CardSummary } from '../types/catalog';
import { DATA_URL, fetchStaticJson } from './api';
import { getPrimaryPriceCents } from './prices';
import {
  buildIndexedCards,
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

export function resolveCardTextures(
  card: Pick<CardSummary, 'images'>,
  variant: CardAssetVariant | undefined
): CardTextureUris {
  return {
    front: resolveAssetUrl(variant?.front) ?? card.images.large,
    foil: resolveAssetUrl(variant?.foil),
    etch: resolveAssetUrl(variant?.etch),
  };
}

export function assetUrl(assetPath: string): string {
  return /^https?:\/\//.test(assetPath) ? assetPath : `${DATA_URL}${assetPath}`;
}

export function resolveAssetUrl(assetPath: string | null | undefined): string | null {
  return assetPath ? assetUrl(assetPath) : null;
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

export function cardThumbUri(card: Pick<CardSummary, 'variants' | 'images'>): string {
  return resolveAssetUrl(card.variants?.[0]?.thumb) ?? card.images.small;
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

export function preloadSearchIndex(): Promise<ReturnType<typeof buildIndexedCards>> {
  if (!indexedCardsPromise) {
    indexedCardsPromise = fetchStaticJson<SearchIndexRow[]>('/data/search-index.json')
      .then((rows) => buildIndexedCards(rows ?? []))
      .catch((err) => {
        indexedCardsPromise = null;
        throw err;
      });
  }
  return indexedCardsPromise;
}

async function searchCards(
  query: string,
  pricesByCard?: Record<string, Record<string, number>>
): Promise<{ data: CardSummary[] }> {
  if (!query.trim()) return { data: [] };
  const indexed = await preloadSearchIndex();
  const lookupPrice = pricesByCard
    ? (id: string) => getPrimaryPriceCents(pricesByCard[id])
    : undefined;
  return { data: searchIndexedCards(indexed, query, lookupPrice, 80) };
}

export function cardSearchQuery(
  query: string,
  pricesByCard: Record<string, Record<string, number>> | undefined
) {
  return queryOptions({
    queryKey: ['card-search', query, Boolean(pricesByCard)],
    queryFn: () => searchCards(query, pricesByCard),
    enabled: query.length > 0,
    placeholderData: (previous) => previous,
  });
}
