import { memo, useCallback, useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Image } from 'expo-image';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { radii } from '../../ui/theme';
import { usePressSpring } from '../../ui/usePressScale';
import {
  useIsSelecting,
  useSelectablePress,
  useSelectingProgress,
  useSelection,
} from '../selection/CardSelection';
import { SelectionMark } from '../selection/SelectionMark';
import { CardBadge } from './CardBadge';
import { useWarmCard } from './useWarmCard';

const TAP_SLOP = 10;
const HIT_SLOP = 6;
const SELECTED_SCALE = 0.93;
const UNSELECTED_OPACITY = 0.58;
const PICK_TIMING = { duration: 160, easing: Easing.out(Easing.quad) };

interface CardThumbnailProps {
  cardId: string;
  uri: string;
  priceCents?: number | null;
  showSaved: boolean;
  onPressCard: (cardId: string, uri: string) => void;
}

/**
 * One animated view carries the press scale and the selection look: unselected cards dim while
 * selecting, selected ones shrink into a rim and a check. Selecting progress is shared, so
 * entering or leaving selection re-renders no cards.
 */
export const CardThumbnail = memo(function CardThumbnail({
  cardId,
  uri,
  priceCents,
  showSaved,
  onPressCard,
}: CardThumbnailProps) {
  const { onPressIn, onPressOut, scale } = usePressSpring(0.955);
  const warmCard = useWarmCard(cardId);
  const isSelecting = useIsSelecting();
  const selecting = useSelectingProgress();
  const selected = useSelection((s) => s.ids.has(cardId));
  const picked = useSharedValue(selected ? 1 : 0);

  useEffect(() => {
    picked.value = withTiming(selected ? 1 : 0, PICK_TIMING);
  }, [picked, selected]);

  const warmUnlessSelecting = useCallback(() => {
    if (!isSelecting()) warmCard();
  }, [isSelecting, warmCard]);

  const open = useCallback(() => onPressCard(cardId, uri), [cardId, uri, onPressCard]);
  const { onPress, onLongPress, delayLongPress } = useSelectablePress(cardId, open);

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

  const cardStyle = useAnimatedStyle(() => ({
    opacity: 1 - selecting.value * (1 - picked.value) * (1 - UNSELECTED_OPACITY),
    transform: [{ scale: scale.value * (1 - picked.value * (1 - SELECTED_SCALE)) }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        accessible
        accessibilityRole="button"
        onAccessibilityTap={onPress}
        style={[styles.card, cardStyle]}
      >
        <Image
          style={styles.image}
          source={uri}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={140}
          recyclingKey={cardId}
        />
        <CardBadge cardId={cardId} priceCents={priceCents} showSaved={showSaved} />
        {selected ? (
          <>
            <View pointerEvents="none" style={styles.selectedRim} />
            <SelectionMark />
          </>
        ) : null}
      </Animated.View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  card: {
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
  selectedRim: {
    ...StyleSheet.absoluteFill,
    borderRadius: radii.sm,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.72)',
  },
});
