import { createContext, useCallback, useContext, useRef, type ReactNode, type RefObject } from 'react';
import { useFocusEffect } from 'expo-router';

type TabAction = () => void;

const TabActionContext = createContext<RefObject<TabAction | null> | null>(null);

/** Lets the focused tab hand the tab bar what its own button does */
export function TabActionProvider({ children }: { children: ReactNode }) {
  const action = useRef<TabAction | null>(null);
  return <TabActionContext.Provider value={action}>{children}</TabActionContext.Provider>;
}

function useTabActionRef(): RefObject<TabAction | null> {
  const ref = useContext(TabActionContext);
  if (!ref) throw new Error('Tab action hooks must be used inside TabActionProvider');
  return ref;
}

/** Runs `action` when the tab bar's tab button is pressed while this screen is focused */
export function useTabAction(action: TabAction): void {
  const ref = useTabActionRef();
  useFocusEffect(
    useCallback(() => {
      ref.current = action;
      return () => {
        if (ref.current === action) ref.current = null;
      };
    }, [action, ref])
  );
}

export function useRunTabAction(): () => void {
  const ref = useTabActionRef();
  return useCallback(() => {
    if (!ref.current) throw new Error('The focused tab has no tab action');
    ref.current();
  }, [ref]);
}
