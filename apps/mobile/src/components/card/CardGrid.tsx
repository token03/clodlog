import { useCallback } from 'react';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import type { Card } from '@clodlog/shared';
import { CardThumbnail } from './CardThumbnail';

export type CardGridItem = Pick<Card, 'id'> & {
  imageUrl: Card['images']['small'];
};

interface CardGridProps {
  cards: CardGridItem[];
  numColumns?: number;
  columnSpacing?: number;
  rowSpacing?: number;
}

const DEFAULT_NUM_COLUMNS = 3;
const DEFAULT_DRAW_DISTANCE = 0;

export function CardGrid({
  cards,
  numColumns = DEFAULT_NUM_COLUMNS,
  columnSpacing = 0,
  rowSpacing = 0,
}: CardGridProps) {
  const router = useRouter();

  const keyExtractor = useCallback((item: CardGridItem) => item.id, []);

  const handlePress = useCallback(
    (id: string) => {
      router.push(`/card/${id}`);
    },
    [router]
  );

  const renderItem = useCallback<ListRenderItem<CardGridItem>>(
    ({ item }) => (
      <View
        style={[
          styles.cell,
          {
            paddingHorizontal: columnSpacing / 2,
            marginBottom: rowSpacing,
          },
        ]}
      >
        <CardThumbnail uri={item.imageUrl} onPress={() => handlePress(item.id)} />
      </View>
    ),
    [columnSpacing, handlePress, rowSpacing]
  );

  return (
    <FlashList
      data={cards}
      renderItem={renderItem}
      keyExtractor={keyExtractor}
      numColumns={numColumns}
      drawDistance={DEFAULT_DRAW_DISTANCE}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    />
  );
}

const styles = StyleSheet.create({
  cell: {
    flex: 1,
  },
});