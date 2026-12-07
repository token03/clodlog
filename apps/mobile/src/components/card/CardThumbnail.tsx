import { memo, useCallback, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Image } from 'expo-image';
import Animated, { runOnJS } from 'react-native-reanimated';
import { radii } from '../../ui/theme';
import { usePressScale } from '../../ui/usePressScale';
import { useIsSelecting, useSelectablePress } from '../selection/CardSelection';
import { SelectableFrame } from '../selection/SelectableFrame';
import { CardBadge } from './CardBadge';
import { useWarmCard } from './useWarmCard';

const TAP_SLOP = 10;
const HIT_SLOP = 6;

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

  const warmUnlessSelecting = useCallback(() => {
    if (!isSelecting()) warmCard();
  }, [isSelecting, warmCard]);

  const open = useCallback(() => onPressCard(cardId, uri), [cardId, uri, onPressCard]);
  const { onPress, onLongPress, delayLongPress } = useSelectablePress(cardId, open);
  const { onPressIn, onPressOut } = press;

  const gesture = useMemo(() => {
    const tap = Gesture.Tap()
      .hitSlop(HIT_SLOP)
      .maxDistance(TAP_SLOP)
      .onBegin(() => {
        onPressIn();
        runOnJS(warmUnlessSelecting)();
      })
      .onEnd((_, success) => {
        if (success) runOnJS(onPress)();
      })
      .onFinalize(() => {
        onPressOut();
      });
    const hold = Gesture.LongPress()
      .hitSlop(HIT_SLOP)
      .maxDistance(TAP_SLOP)
      .minDuration(delayLongPress)
      .onStart(() => {
        runOnJS(onLongPress)();
      });
    return Gesture.Exclusive(hold, tap);
  }, [delayLongPress, onLongPress, onPress, onPressIn, onPressOut, warmUnlessSelecting]);

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        accessible
        accessibilityRole="button"
        onAccessibilityTap={onPress}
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
            <CardBadge cardId={cardId} priceCents={priceCents} showSaved={showSaved} />
          </Animated.View>
        </SelectableFrame>
      </Animated.View>
    </GestureDetector>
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
