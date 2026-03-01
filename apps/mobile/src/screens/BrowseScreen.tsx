import { useQuery } from '@tanstack/react-query';
import { YStack, Text, Spinner, ScrollView } from 'tamagui';
import { getSetsBySeries } from '../services/sets';

export function BrowseScreen() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['sets'],
    queryFn: () => getSetsBySeries()
  });

  if (isLoading) {
    return (
      <YStack f={1} ai="center" jc="center">
        <Spinner size="large" color="$orange10" />
      </YStack>
    );
  }

  if (error) {
    return (
      <YStack f={1} ai="center" jc="center" p="$4">
        <Text color="$red10">Error: {(error as Error).message}</Text>
      </YStack>
    );
  }

  return (
    <YStack f={1} bc="$background" p="$2">
      <ScrollView>
        <Text fontSize="$6" fontWeight="bold" mb="$2">Raw API Output:</Text>
        <Text fontSize="$2">
          {JSON.stringify(data, null, 2)}
        </Text>
      </ScrollView>
    </YStack>
  );
}