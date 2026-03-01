import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { YStack, Spinner, Text } from 'tamagui';
import { useSafeAreaInsets } from 'react-native-safe-area-context'; 
import Animated from 'react-native-reanimated';
import { useScrollToHideTabBar } from '../hooks/useScrollToHideTabBar';
import { CardGrid } from '../components/card/CardGrid';
import { getCardsBySetId } from '../services/cards'; 

export function CardSearchScreen() {
  const insets = useSafeAreaInsets();
  
  const { setId } = useLocalSearchParams<{ setId: string }>();

  const { data, isLoading, error } = useQuery({
    queryKey: ['cards', { setId }], 
    queryFn: () => getCardsBySetId(setId),
    enabled: !!setId, 
  });

  if (isLoading) {
    return (
      <YStack f={1} bc="$background" jc="center" ai="center">
        <Spinner size="large" color="$color" />
      </YStack>
    );
  }

  if (error) {
    return (
      <YStack f={1} bc="$background" jc="center" ai="center">
        <Text color="$red10">Failed to load cards for this set.</Text>
      </YStack>
    );
  }

  const cards = data?.data ?? [];

  return (
    <YStack 
      f={1} 
      bc="$background" 
    >
      <Animated.ScrollView
        scrollEventThrottle={16}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: insets.bottom}}
      >
        <CardGrid 
          cards={cards} 
          numColumns={2} 
          rowSpacing={3} 
          columnSpacing={3} 
        />
      </Animated.ScrollView>
    </YStack>
  );
}