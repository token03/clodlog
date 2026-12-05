import { useCallback, useMemo, useState } from 'react';
import {
  runOnJS,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';

const DEFAULT_TRAVEL_PX = 82;
const MIN_SCROLLABLE_EXCESS_PX = 80;
const NO_BASELINE = -1;

const SNAP_SPRING = {
  damping: 26,
  stiffness: 300,
  mass: 0.7,
};

export interface ScrollBarHandlers {
  onScroll: ReturnType<typeof useAnimatedScrollHandler>;
  scrollEventThrottle: number;
}

export type BarPin = 'visible' | 'hidden' | null;

export interface ScrollBarVisibility {
  hideProgress: SharedValue<number>;
  scrollY: SharedValue<number>;
  isHidden: boolean;
  scrollHandlers: ScrollBarHandlers;
  show: () => void;
  /** Holds the bar in place, ignoring scroll, until pinned to null */
  pin: (state: BarPin) => void;
}

export function useScrollBarVisibility(options?: { travelPx?: number }): ScrollBarVisibility {
  const travelPx = Math.max(1, options?.travelPx ?? DEFAULT_TRAVEL_PX);
  const hideProgress = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const lastY = useSharedValue(NO_BASELINE);
  const locked = useSharedValue(false);
  const [isHidden, setIsHidden] = useState(false);

  const show = useCallback(() => {
    lastY.value = NO_BASELINE;
    hideProgress.value = withSpring(0, SNAP_SPRING);
  }, [hideProgress, lastY]);

  const pin = useCallback(
    (state: BarPin) => {
      locked.value = state !== null;
      lastY.value = NO_BASELINE;
      if (state) hideProgress.value = withSpring(state === 'hidden' ? 1 : 0, SNAP_SPRING);
    },
    [hideProgress, lastY, locked]
  );

  useAnimatedReaction(
    () => hideProgress.value > 0.5,
    (hidden, wasHidden) => {
      if (hidden !== wasHidden) runOnJS(setIsHidden)(hidden);
    }
  );

  const snapToNearest = () => {
    'worklet';
    if (locked.value) return;
    hideProgress.value = withSpring(hideProgress.value > 0.5 ? 1 : 0, SNAP_SPRING);
  };

  const onScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
      if (locked.value) return;

      const maxY = event.contentSize.height - event.layoutMeasurement.height;
      if (maxY < MIN_SCROLLABLE_EXCESS_PX) {
        lastY.value = NO_BASELINE;
        hideProgress.value = 0;
        return;
      }

      const y = Math.min(Math.max(event.contentOffset.y, 0), maxY);
      const prevY = lastY.value;
      lastY.value = y;
      if (prevY === NO_BASELINE || y === prevY) return;

      const tracked = hideProgress.value + (y - prevY) / travelPx;
      hideProgress.value = Math.min(Math.max(tracked, 0), 1, y / travelPx);
    },
    onEndDrag: snapToNearest,
    onMomentumEnd: snapToNearest,
  });

  const scrollHandlers = useMemo<ScrollBarHandlers>(
    () => ({ onScroll, scrollEventThrottle: 16 }),
    [onScroll]
  );

  return useMemo(
    () => ({ hideProgress, scrollY, isHidden, scrollHandlers, show, pin }),
    [hideProgress, scrollY, isHidden, scrollHandlers, show, pin]
  );
}
