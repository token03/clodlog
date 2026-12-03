import { create } from 'zustand';

export type CollectionBucket = 'owned' | 'wishlist';

export interface SavedCardItem {
  id: string;
  name: string;
  number: string;
  setId: string;
  rarity?: string;
  imageUri: string;
  bucket: CollectionBucket;
  quantity: number;
  addedAt: number;
}

interface CollectionState {
  items: Record<string, SavedCardItem>;
  toggleCard: (item: Omit<SavedCardItem, 'quantity' | 'addedAt'>) => void;
}

export const useCollectionStore = create<CollectionState>((set) => ({
  items: {},
  toggleCard: (item) =>
    set((state) => {
      const existing = state.items[item.id];
      if (existing && existing.bucket === item.bucket) {
        const next = { ...state.items };
        delete next[item.id];
        return { items: next };
      }
      return {
        items: {
          ...state.items,
          [item.id]: {
            ...item,
            quantity: existing?.quantity ?? 1,
            addedAt: existing?.addedAt ?? Date.now(),
          },
        },
      };
    }),
}));
