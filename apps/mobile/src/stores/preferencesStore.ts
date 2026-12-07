import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { mmkvStorage } from './mmkvStorage';

export type SortKey = 'number' | 'price' | 'rarity' | 'name';
export type SortDirection = 'asc' | 'desc';
export type CardSort = `${SortKey}-${SortDirection}`;

export const DEFAULT_CARD_SORT: CardSort = 'price-desc';

export function parseCardSort(sort: CardSort): { key: SortKey; direction: SortDirection } {
  const [key, direction] = sort.split('-') as [SortKey, SortDirection];
  return { key, direction };
}

interface PreferencesState {
  /** How a set's cards are ordered; kept until the user picks another */
  cardSort: CardSort;
  setCardSort: (sort: CardSort) => void;
}

export const usePreferences = create<PreferencesState>()(
  persist(
    (set) => ({
      cardSort: DEFAULT_CARD_SORT,
      setCardSort: (cardSort) => set({ cardSort }),
    }),
    { name: 'preferences', storage: mmkvStorage('clodlog-preferences') }
  )
);
