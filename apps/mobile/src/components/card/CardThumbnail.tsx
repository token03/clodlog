import { memo, useCallback } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import Animated from 'react-native-reanimated';
import { radii } from '../../ui/theme';
import { usePressScale } from '../../ui/usePressScale';
import { SavedBadge } from '../collection/SavedBadge';
import { useIsSelecting, useSelectablePress } from '../selection/CardSelection';
import { SelectableFrame } from '../selection/SelectableFrame';
import { PriceTag } from './PriceTag';
import { useWarmCard } from './useWarmCard';

interface CardThumbnailProps {
  cardId: string;
  uri: string;
  priceCents?: number | null;
  showSaved: boolean;
  onPressCard: (cardId: string, uri: string) => void;
}

export const CardThumbnail = memo(function CardThumbnail({
  cardId,
  uri,
  priceCents,
  showSaved,
  onPressCard,
}: CardThumbnailProps) {
  const press = usePressScale(0.955);
  const warmCard = useWarmCard(cardId);
  const isSelecting = useIsSelecting();
  const { onPressIn: scaleIn } = press;

  const handlePressIn = useCallback(() => {
    scaleIn();
    if (!isSelecting()) warmCard();
  }, [isSelecting, scaleIn, warmCard]);

  const open = useCallback(() => onPressCard(cardId, uri), [cardId, uri, onPressCard]);
  const selectablePress = useSelectablePress(cardId, open);

  return (
    <Pressable
      onPressIn={handlePressIn}
      onPressOut={press.onPressOut}
      {...selectablePress}
      hitSlop={6}
      style={styles.pressable}
    >
      <SelectableFrame cardId={cardId}>
        <Animated.View style={[styles.wrapper, press.style]}>
          <Image
            style={styles.image}
            source={uri}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={140}
            recyclingKey={cardId}
          />
          {showSaved ? <SavedBadge cardId={cardId} /> : null}
          <PriceTag cents={priceCents} />
        </Animated.View>
      </SelectableFrame>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  pressable: {
    width: '100%',
  },
  wrapper: {
    width: '100%',
    aspectRatio: 733 / 1024,
    borderRadius: radii.sm,
    overflow: 'hidden',
    backgroundColor: '#111622',
  },
  image: {
    flex: 1,
    width: '100%',
  },
});
