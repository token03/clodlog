import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { mmkvStorage } from './mmkvStorage';

export type CardSort = 'price-desc' | 'number-desc' | 'number-asc' | 'rarity-desc' | 'name-asc';

export const DEFAULT_CARD_SORT: CardSort = 'price-desc';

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
