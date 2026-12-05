import { useCallback, type ReactElement } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { ListRenderItem } from '@shopify/flash-list';
import { getPrimaryPriceCents } from '../../services/prices';
import { AnimatedFlashList } from '../../ui/AnimatedFlashList';
import type { ScrollBarHandlers } from '../../ui/useScrollBarVisibility';
import { CardThumbnail } from './CardThumbnail';
import { useOpenCard } from './useOpenCard';

const NUM_COLUMNS = 3;
const CELL_GAP = 8;

interface CardGridProps<T extends { id: string }> {
  cards: T[];
  getThumbUri: (card: T) => string;
  pricesByCard?: Record<string, Record<string, number>>;
  contentContainerStyle?: StyleProp<ViewStyle>;
  scrollHandlers?: ScrollBarHandlers;
  header?: ReactElement;
  /** Marks cards already owned or wishlisted */
  showSaved?: boolean;
}

const keyExtractor = (card: { id: string }) => card.id;

export function CardGrid<T extends { id: string }>({
  cards,
  getThumbUri,
  pricesByCard,
  contentContainerStyle,
  scrollHandlers,
  header,
  showSaved = true,
}: CardGridProps<T>): ReactElement {
  const openCard = useOpenCard();

  const renderItem = useCallback<ListRenderItem<T>>(
    ({ item }) => (
      <View style={styles.cell}>
        <CardThumbnail
          cardId={item.id}
          uri={getThumbUri(item)}
          priceCents={getPrimaryPriceCents(pricesByCard?.[item.id])}
          showSaved={showSaved}
          onPressCard={openCard}
        />
      </View>
    ),
    [getThumbUri, openCard, pricesByCard, showSaved]
  );

  return (
    <AnimatedFlashList
      data={cards}
      renderItem={renderItem}
      keyExtractor={keyExtractor}
      numColumns={NUM_COLUMNS}
      ListHeaderComponent={header}
      contentContainerStyle={contentContainerStyle}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      {...scrollHandlers}
    />
  );
}

const styles = StyleSheet.create({
  cell: {
    flex: 1,
    paddingHorizontal: CELL_GAP / 2,
    marginBottom: CELL_GAP,
  },
});
