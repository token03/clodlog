import { useQuery } from '@tanstack/react-query';
import { YStack } from 'tamagui';
import { useSafeAreaInsets } from 'react-native-safe-area-context'; 
import { getSetsBySeries } from '../services/sets';
import { ExpansionAccordion } from '../components/browse/ExpansionAccordion';
import Animated from 'react-native-reanimated';
import { useScrollToHideTabBar } from '../hooks/useScrollToHideTabBar';

export function BrowseScreen() {
  const insets = useSafeAreaInsets();
  const scrollHandler = useScrollToHideTabBar();

  const { data, isLoading, error } = useQuery({
    queryKey: ['sets'],
    queryFn: () => getSetsBySeries()
  });

  return (
    <YStack 
      f={1} 
      bc="$background" 
      pt={insets.top} 
    >
      <Animated.ScrollView
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: insets.bottom + 10, width: '100%' }}
      >
        <ExpansionAccordion setsBySeries={data ?? {}} />
      </Animated.ScrollView>
    </YStack>
  );
}