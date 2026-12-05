import { createContext, useContext, type ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useScrollBarVisibility, type ScrollBarVisibility } from './useScrollBarVisibility';

const TabBarVisibilityContext = createContext<ScrollBarVisibility | null>(null);

export function TabBarVisibilityProvider({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const controller = useScrollBarVisibility({ travelPx: tabBarTravel(insets.bottom) });
  return (
    <TabBarVisibilityContext.Provider value={controller}>
      {children}
    </TabBarVisibilityContext.Provider>
  );
}

export function useTabBarVisibility(): ScrollBarVisibility {
  const controller = useContext(TabBarVisibilityContext);
  if (!controller) {
    throw new Error('useTabBarVisibility must be used inside TabBarVisibilityProvider');
  }
  return controller;
}

export function tabBarInset(safeBottom: number): number {
  return Math.max(safeBottom + 10, 18);
}

export function tabBarTravel(safeBottom: number): number {
  return tabBarInset(safeBottom) + 64;
}
