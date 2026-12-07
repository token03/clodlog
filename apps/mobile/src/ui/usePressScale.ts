import { useCallback } from 'react';
import { useAnimatedStyle, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';

const PRESS_SPRING = {
  damping: 18,
  stiffness: 380,
  mass: 0.45,
};

const MIN_PRESSED_MS = 110;

/**
 * Press-in and press-out are worklets, so gestures can drive the scale on the UI thread. A quick
 * tap still holds the pressed scale long enough to be seen.
 */
export function usePressSpring(pressedScale: number) {
  const scale = useSharedValue(1);
  const pressedAt = useSharedValue(0);

  const onPressIn = useCallback(() => {
    'worklet';
    pressedAt.value = Date.now();
    scale.value = withSpring(pressedScale, PRESS_SPRING);
  }, [pressedAt, pressedScale, scale]);

  const onPressOut = useCallback(() => {
    'worklet';
    const heldMs = Date.now() - pressedAt.value;
    scale.value = withDelay(Math.max(0, MIN_PRESSED_MS - heldMs), withSpring(1, PRESS_SPRING));
  }, [pressedAt, scale]);

  return { onPressIn, onPressOut, scale };
}

export function usePressScale(pressedScale: number) {
  const { onPressIn, onPressOut, scale } = usePressSpring(pressedScale);
  const style = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));
  return { onPressIn, onPressOut, style };
}
