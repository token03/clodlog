import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CardSummary } from '../types/catalog';
import { mmkvStorage } from './mmkvStorage';

export type CollectionKind = 'owned' | 'wishlist';
export type CollectionIconName =
  | 'check'
  | 'heart'
  | 'star'
  | 'sparkle'
  | 'bolt'
  | 'flame'
  | 'drop'
  | 'leaf'
  | 'moon'
  | 'crown'
  | 'gem';

export interface SaveableCard {
  id: string;
  name: string;
  number: string;
  setId: string;
  rarity?: string;
  /** Asset path, resolved against whichever CDN the app points at */
  thumb: string;
}

export interface Collection {
  id: string;
  name: string;
  kind: CollectionKind;
  icon: CollectionIconName;
  /** Order cards were added in */
  cardIds: string[];
}

/** The two collections everyone has; ✓ and ♥ add to these, and neither can be deleted */
export const DEFAULT_COLLECTION_IDS: Record<CollectionKind, string> = {
  owned: 'owned',
  wishlist: 'wishlist',
};

const DEFAULT_ICONS: Record<CollectionKind, CollectionIconName> = { owned: 'check', wishlist: 'heart' };
const CUSTOM_ICON: CollectionIconName = 'star';

const DEFAULT_COLLECTIONS: Collection[] = [
  {
    id: DEFAULT_COLLECTION_IDS.owned,
    name: 'Owned',
    kind: 'owned',
    icon: DEFAULT_ICONS.owned,
    cardIds: [],
  },
  {
    id: DEFAULT_COLLECTION_IDS.wishlist,
    name: 'Wishlist',
    kind: 'wishlist',
    icon: DEFAULT_ICONS.wishlist,
    cardIds: [],
  },
];

interface CollectionState {
  /** Details of every card held by at least one collection */
  cards: Record<string, SaveableCard>;
  collections: Collection[];
  /** Adding to an owned collection also takes the cards off every wishlist */
  addCards: (cards: SaveableCard[], collectionId: string) => void;
  removeCards: (cardIds: string[], collectionId: string) => void;
  /** Own or want the cards via the default collection of that kind; unmarking clears every collection of the kind */
  markCards: (cards: SaveableCard[], kind: CollectionKind, marked: boolean) => void;
  createCollection: (name: string, kind: CollectionKind, icon: CollectionIconName) => string;
  renameCollection: (collectionId: string, name: string) => void;
  setCollectionIcon: (collectionId: string, icon: CollectionIconName) => void;
  deleteCollection: (collectionId: string) => void;
  reorderCollections: (orderedIds: string[]) => void;
}

export function saveableCard(
  card: Pick<CardSummary, 'id' | 'name' | 'number' | 'setId' | 'rarity' | 'thumb'>
): SaveableCard {
  return {
    id: card.id,
    name: card.name,
    number: card.number,
    setId: card.setId,
    rarity: card.rarity,
    thumb: card.thumb,
  };
}

export function isDefaultCollection(collectionId: string): boolean {
  return Object.values(DEFAULT_COLLECTION_IDS).includes(collectionId);
}

function withCards(collection: Collection, cardIds: string[]): Collection {
  const present = new Set(collection.cardIds);
  const added = cardIds.filter((id) => !present.has(id));
  return added.length ? { ...collection, cardIds: [...collection.cardIds, ...added] } : collection;
}

function withoutCards(collection: Collection, cardIds: ReadonlySet<string>): Collection {
  return collection.cardIds.some((id) => cardIds.has(id))
    ? { ...collection, cardIds: collection.cardIds.filter((id) => !cardIds.has(id)) }
    : collection;
}

function addTo(state: CollectionState, cards: SaveableCard[], collectionId: string) {
  const target = state.collections.find((collection) => collection.id === collectionId);
  if (!target) throw new Error(`Unknown collection ${collectionId}`);
  const ids = cards.map((card) => card.id);
  const idSet = new Set(ids);
  const collections = state.collections.map((collection) => {
    if (collection.id === collectionId) return withCards(collection, ids);
    if (target.kind === 'owned' && collection.kind === 'wishlist') return withoutCards(collection, idSet);
    return collection;
  });
  const next = { ...state.cards };
  for (const card of cards) next[card.id] = card;
  return { cards: next, collections };
}

/** Drops details of cards no collection holds any more */
function pruned(cards: Record<string, SaveableCard>, collections: Collection[]) {
  const held = new Set(collections.flatMap((collection) => collection.cardIds));
  return Object.fromEntries(Object.entries(cards).filter(([id]) => held.has(id)));
}

function updateCollection(
  collections: Collection[],
  collectionId: string,
  update: (collection: Collection) => Collection
) {
  return collections.map((collection) => (collection.id === collectionId ? update(collection) : collection));
}

export const useCollectionStore = create<CollectionState>()(
  persist(
    (set) => ({
      cards: {},
      collections: DEFAULT_COLLECTIONS,

      addCards: (cards, collectionId) => set((state) => addTo(state, cards, collectionId)),

      removeCards: (cardIds, collectionId) =>
        set((state) => {
          const removing = new Set(cardIds);
          const collections = updateCollection(state.collections, collectionId, (collection) =>
            withoutCards(collection, removing)
          );
          return { collections, cards: pruned(state.cards, collections) };
        }),

      markCards: (cards, kind, marked) =>
        set((state) => {
          if (marked) return addTo(state, cards, DEFAULT_COLLECTION_IDS[kind]);
          const removing = new Set(cards.map((card) => card.id));
          const collections = state.collections.map((collection) =>
            collection.kind === kind ? withoutCards(collection, removing) : collection
          );
          return { collections, cards: pruned(state.cards, collections) };
        }),

      createCollection: (name, kind, icon) => {
        const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        set((state) => ({
          collections: [...state.collections, { id, name, kind, icon, cardIds: [] }],
        }));
        return id;
      },

      setCollectionIcon: (collectionId, icon) =>
        set((state) => ({
          collections: updateCollection(state.collections, collectionId, (collection) => ({
            ...collection,
            icon,
          })),
        })),

      renameCollection: (collectionId, name) =>
        set((state) => ({
          collections: updateCollection(state.collections, collectionId, (collection) => ({
            ...collection,
            name,
          })),
        })),

      deleteCollection: (collectionId) => {
        if (isDefaultCollection(collectionId)) {
          throw new Error('Default collections cannot be deleted');
        }
        set((state) => {
          const collections = state.collections.filter((collection) => collection.id !== collectionId);
          return { collections, cards: pruned(state.cards, collections) };
        });
      },

      reorderCollections: (orderedIds) =>
        set((state) => {
          const byId = new Map(state.collections.map((collection) => [collection.id, collection]));
          return { collections: orderedIds.flatMap((id) => byId.get(id) ?? []) };
        }),
    }),
    {
      name: 'collection-v1',
      version: 4,
      storage: mmkvStorage('clodlog-collection'),
      migrate: (persisted, version) => {
        const collections = version < 2 ? fromBuckets(persisted) : persisted;
        const iconed = version < 3 ? withIcons(collections) : collections;
        return (version < 4 ? withAssetPaths(iconed) : iconed) as CollectionState;
      },
    }
  )
);

type StoredCardV3 = Omit<SaveableCard, 'thumb'> & { imageUri: string };

/**
 * Swaps stored thumbnail URLs, which baked in the CDN host, for asset paths. Cards saved
 * with a hotlinked image get the path the legacy mirror writes for them.
 */
function withAssetPaths(persisted: unknown) {
  const state = persisted as { cards: Record<string, StoredCardV3> };
  const cards = Object.fromEntries(
    Object.values(state.cards).map(({ imageUri, ...card }) => {
      const assetsAt = imageUri.indexOf('/assets/');
      const thumb =
        assetsAt >= 0 ? imageUri.slice(assetsAt) : `/assets/${card.setId}/thumb/${card.id}_std.webp`;
      return [card.id, { ...card, thumb }];
    })
  );
  return { ...state, cards };
}

/** Gives every collection an icon and renames the default "Collection" to "Owned" */
function withIcons(persisted: unknown) {
  const state = persisted as { collections: Omit<Collection, 'icon'>[] };
  return {
    ...state,
    collections: state.collections.map((collection) => {
      const isDefault = isDefaultCollection(collection.id);
      return {
        ...collection,
        name:
          collection.id === DEFAULT_COLLECTION_IDS.owned && collection.name === 'Collection'
            ? 'Owned'
            : collection.name,
        icon: isDefault ? DEFAULT_ICONS[collection.kind] : CUSTOM_ICON,
      };
    }),
  };
}

interface BucketItem extends StoredCardV3 {
  bucket: CollectionKind;
  addedAt: number;
}

interface BucketBinder {
  id: string;
  name: string;
  bucket: CollectionKind;
  cardIds: string[];
}

/** Owned and wishlisted items become the default collections; their binders become collections of the same kind */
function fromBuckets(persisted: unknown) {
  const state = persisted as { items?: Record<string, BucketItem>; binders?: unknown };
  const items = Object.values(state.items ?? {}).sort((a, b) => a.addedAt - b.addedAt);
  const binders: BucketBinder[] = Array.isArray(state.binders)
    ? state.binders
    : Object.values((state.binders ?? {}) as Record<string, BucketBinder>);

  const cards = Object.fromEntries(
    items.map(({ bucket: _bucket, addedAt: _addedAt, ...card }) => [card.id, card])
  );
  const collections: Collection[] = [
    ...DEFAULT_COLLECTIONS.map((collection) => ({
      ...collection,
      cardIds: items.filter((item) => item.bucket === collection.kind).map((item) => item.id),
    })),
    ...binders.map(({ id, name, bucket, cardIds }) => ({
      id,
      name,
      kind: bucket,
      icon: CUSTOM_ICON,
      cardIds: cardIds.filter((cardId) => cardId in cards),
    })),
  ];
  return { cards, collections };
}

export interface CardMembership {
  owned: boolean;
  wanted: boolean;
  collectionIds: string[];
}

const membershipCache = new WeakMap<Collection[], Map<string, CardMembership>>();

/** Which collections hold each card; computed once per change to the collections */
export function membershipIndex(collections: Collection[]): Map<string, CardMembership> {
  const cached = membershipCache.get(collections);
  if (cached) return cached;
  const index = new Map<string, CardMembership>();
  for (const collection of collections) {
    for (const cardId of collection.cardIds) {
      const entry = index.get(cardId) ?? { owned: false, wanted: false, collectionIds: [] };
      if (collection.kind === 'owned') entry.owned = true;
      else entry.wanted = true;
      entry.collectionIds.push(collection.id);
      index.set(cardId, entry);
    }
  }
  membershipCache.set(collections, index);
  return index;
}

export function useCardMembership(cardId: string): CardMembership | undefined {
  return useCollectionStore((s) => membershipIndex(s.collections).get(cardId));
}

/** 'owned' wins over 'wanted' when a card is both */
export function useCardMark(cardId: string): CollectionKind | null {
  return useCollectionStore((s) => {
    const membership = membershipIndex(s.collections).get(cardId);
    if (!membership) return null;
    return membership.owned ? 'owned' : membership.wanted ? 'wishlist' : null;
  });
}
