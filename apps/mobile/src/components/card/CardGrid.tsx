import { useCallback, useMemo } from 'react';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { CardSummary } from '../../types/catalog';
import { resolveAssetUrl } from '../../services/cards';
import { getPrimaryPriceCents } from '../../services/prices';
import { CardThumbnail } from './CardThumbnail';

interface CardGridProps {
  cards: CardSummary[];
  pricesByCard?: Record<string, Record<string, number>>;
  numColumns?: number;
  columnSpacing?: number;
  rowSpacing?: number;
  contentContainerStyle?: StyleProp<ViewStyle>;
}

const DEFAULT_NUM_COLUMNS = 3;

export function CardGrid({
  cards,
  pricesByCard,
  numColumns = DEFAULT_NUM_COLUMNS,
  columnSpacing = 8,
  rowSpacing = 8,
  contentContainerStyle,
}: CardGridProps) {
  const router = useRouter();

  const keyExtractor = useCallback((item: CardSummary) => item.id, []);

  const handlePressCard = useCallback(
    (id: string, thumb: string) => {
      router.push({
        pathname: '/card/[id]',
        params: { id, thumb },
      });
    },
    [router]
  );

  const cellStyle = useMemo(
    () => [
      styles.cell,
      {
        paddingHorizontal: columnSpacing / 2,
        marginBottom: rowSpacing,
      },
    ],
    [columnSpacing, rowSpacing]
  );

  const renderItem = useCallback<ListRenderItem<CardSummary>>(
    ({ item }) => {
      const uri = resolveAssetUrl(item.variants?.[0]?.thumb) ?? item.images.small;
      const priceCents = getPrimaryPriceCents(pricesByCard?.[item.id]);
      return (
        <View style={cellStyle}>
          <CardThumbnail
            cardId={item.id}
            uri={uri}
            priceCents={priceCents}
            onPressCard={handlePressCard}
          />
        </View>
      );
    },
    [cellStyle, handlePressCard, pricesByCard]
  );

  return (
    <FlashList
      data={cards}
      renderItem={renderItem}
      keyExtractor={keyExtractor}
      numColumns={numColumns}
      contentContainerStyle={contentContainerStyle}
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
