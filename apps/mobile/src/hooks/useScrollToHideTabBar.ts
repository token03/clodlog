import { useAnimatedScrollHandler, withTiming, useSharedValue } from 'react-native-reanimated';
import { useTabBar } from '../contexts/TabBarContext';

export function useScrollToHideTabBar() {
  const { tabBarOffset } = useTabBar();
  const lastScrollY = useSharedValue(0);
  
  const TAB_BAR_HEIGHT = 100; 

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      const currentY = event.contentOffset.y;
      const diff = currentY - lastScrollY.value;

      if (currentY < 0) return;

      if (diff > 5) {
        tabBarOffset.value = withTiming(TAB_BAR_HEIGHT, { duration: 250 });
      } else if (diff < -5) {
        tabBarOffset.value = withTiming(0, { duration: 250 });
      }

      lastScrollY.value = currentY;
    },
  });

  return scrollHandler;
}