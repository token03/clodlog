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
import { Easing, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { createStore, useStore, type StoreApi } from 'zustand';
import { hapticSelect, hapticTap } from '../../ui/haptics';

export interface SelectionAction {
  key: string;
  label: string;
  Icon: ComponentType<{ color?: string; size?: number; filled?: boolean }>;
  tint?: string;
  /** Whether the action already applies to the whole selection; drawn filled */
  isActive?: (ids: ReadonlySet<string>) => boolean;
  onPress: (ids: ReadonlySet<string>) => void;
}

interface SelectionState {
  active: boolean;
  ids: ReadonlySet<string>;
  /** What the focused screen offers for its selection; rendered by whichever HUD it sits under */
  actions: readonly SelectionAction[];
  /** Cards the focused screen shows, for selecting them all at once */
  selectable: readonly string[];
  begin: (cardId: string) => void;
  toggle: (cardId: string) => void;
  /** Selects every shown card, or none once they all are */
  toggleAll: () => void;
  clear: () => void;
}

type SelectionStore = StoreApi<SelectionState>;

export function allSelected(ids: ReadonlySet<string>, selectable: readonly string[]): boolean {
  return selectable.length > 0 && selectable.every((id) => ids.has(id));
}

const EMPTY: ReadonlySet<string> = new Set();

function createSelectionStore(): SelectionStore {
  return createStore<SelectionState>()((set) => ({
    active: false,
    ids: EMPTY,
    actions: [],
    selectable: [],
    begin: (cardId) => set({ active: true, ids: new Set([cardId]) }),
    toggle: (cardId) =>
      set(({ ids }) => {
        const next = new Set(ids);
        if (!next.delete(cardId)) next.add(cardId);
        return { ids: next };
      }),
    toggleAll: () =>
      set(({ ids, selectable }) => ({
        ids: allSelected(ids, selectable) ? EMPTY : new Set(selectable),
      })),
    clear: () => set({ active: false, ids: EMPTY }),
  }));
}

const SelectionContext = createContext<SelectionStore | null>(null);
const SelectingProgressContext = createContext<SharedValue<number> | null>(null);

const PROGRESS_TIMING = { duration: 160, easing: Easing.out(Easing.quad) };

/** Scopes a multi-select session; long-press a card to begin */
export function CardSelectionProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createSelectionStore);
  const active = useStore(store, (s) => s.active);
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(active ? 1 : 0, PROGRESS_TIMING);
  }, [active, progress]);

  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      store.getState().clear();
      return true;
    });
    return () => sub.remove();
  }, [active, store]);

  return (
    <SelectionContext.Provider value={store}>
      <SelectingProgressContext.Provider value={progress}>
        {children}
      </SelectingProgressContext.Provider>
    </SelectionContext.Provider>
  );
}

function useSelectionStore(): SelectionStore {
  const store = useContext(SelectionContext);
  if (!store) throw new Error('Card selection hooks must be used inside CardSelectionProvider');
  return store;
}

export function useSelection<T>(selector: (state: SelectionState) => T): T {
  return useStore(useSelectionStore(), selector);
}

/** Eases from 0 to 1 as selection begins; drives per-card dimming on the UI thread without re-rendering cards */
export function useSelectingProgress(): SharedValue<number> {
  const progress = useContext(SelectingProgressContext);
  if (!progress) throw new Error('Card selection hooks must be used inside CardSelectionProvider');
  return progress;
}

/** Publishes the focused screen's selection actions and shown cards to the HUD */
export function useSelectionActions(
  actions: readonly SelectionAction[],
  selectable: readonly string[]
): void {
  const store = useSelectionStore();
  useFocusEffect(
    useCallback(() => store.setState({ actions, selectable }), [actions, selectable, store])
  );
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
