import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { BackHandler } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { createStore, useStore, type StoreApi } from 'zustand';
import { hapticSelect, hapticTap } from '../../ui/haptics';

export interface SelectionAction {
  key: string;
  label: string;
  Icon: ComponentType<{ color?: string; size?: number; filled?: boolean }>;
  tint?: string;
  active?: boolean;
  onPress: (ids: string[]) => void;
}

interface SelectionState {
  active: boolean;
  ids: ReadonlySet<string>;
  /** What the focused screen offers for its selection; rendered by whichever HUD it sits under */
  actions: readonly SelectionAction[];
  begin: (cardId: string) => void;
  toggle: (cardId: string) => void;
  clear: () => void;
}

type SelectionStore = StoreApi<SelectionState>;

const EMPTY: ReadonlySet<string> = new Set();

function createSelectionStore(): SelectionStore {
  return createStore<SelectionState>()((set) => ({
    active: false,
    ids: EMPTY,
    actions: [],
    begin: (cardId) => set({ active: true, ids: new Set([cardId]) }),
    toggle: (cardId) =>
      set(({ ids }) => {
        const next = new Set(ids);
        if (!next.delete(cardId)) next.add(cardId);
        return { ids: next };
      }),
    clear: () => set({ active: false, ids: EMPTY }),
  }));
}

const SelectionContext = createContext<SelectionStore | null>(null);

/** Scopes a multi-select session; long-press a card to begin */
export function CardSelectionProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createSelectionStore);
  const active = useStore(store, (s) => s.active);

  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      store.getState().clear();
      return true;
    });
    return () => sub.remove();
  }, [active, store]);

  return <SelectionContext.Provider value={store}>{children}</SelectionContext.Provider>;
}

function useSelectionStore(): SelectionStore {
  const store = useContext(SelectionContext);
  if (!store) throw new Error('Card selection hooks must be used inside CardSelectionProvider');
  return store;
}

export function useSelection<T>(selector: (state: SelectionState) => T): T {
  return useStore(useSelectionStore(), selector);
}

/** Publishes the focused screen's selection actions to the HUD */
export function useSelectionActions(actions: readonly SelectionAction[]): void {
  const store = useSelectionStore();
  useFocusEffect(useCallback(() => store.setState({ actions }), [actions, store]));
}

/** Reads whether a selection is active at call time, without re-rendering on change */
export function useIsSelecting(): () => boolean {
  const store = useSelectionStore();
  return useCallback(() => store.getState().active, [store]);
}

/** Tap opens the card, hold starts selecting; once selecting, both toggle */
export function useSelectablePress(cardId: string, open: () => void) {
  const store = useSelectionStore();

  const onPress = useCallback(() => {
    const { active, toggle } = store.getState();
    if (!active) return open();
    hapticSelect();
    toggle(cardId);
  }, [cardId, open, store]);

  const onLongPress = useCallback(() => {
    const { active, begin, toggle } = store.getState();
    hapticTap();
    if (active) toggle(cardId);
    else begin(cardId);
  }, [cardId, store]);

  return { onPress, onLongPress, delayLongPress: 280 };
}
