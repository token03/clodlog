import { createContext, useContext } from 'react';
import { useSharedValue, SharedValue } from 'react-native-reanimated';

type TabBarContextType = {
  tabBarOffset: SharedValue<number>;
};

const TabBarContext = createContext<TabBarContextType | null>(null);

export function TabBarProvider({ children }: { children: React.ReactNode }) {
  const tabBarOffset = useSharedValue(0);

  return (
    <TabBarContext.Provider value={{ tabBarOffset }}>
      {children}
    </TabBarContext.Provider>
  );
}

export function useTabBar() {
  const context = useContext(TabBarContext);
  if (!context) {
    throw new Error('useTabBar must be used within a TabBarProvider');
  }
  return context;
}