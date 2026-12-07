import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

/** Bottom HUD geometry shared by every screen, so moving between screens swaps contents in place */
export const HUD_DOCK_WIDTH = 196;
export const HUD_SLOT = 48;
export const HUD_GAP = 10;

/**
 * One state of a HUD segment. Stack several inside the same glass and show one at a time:
 * the glass stays put while its contents dissolve into the next state. Contents mount the first
 * time they're shown, so states nobody opens cost nothing.
 */
export function HudLayer({
  shown,
  style,
  children,
}: {
  shown: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const [everShown, setEverShown] = useState(shown);
  if (shown && !everShown) setEverShown(true);

  return (
    <Animated.View
      pointerEvents={shown ? 'box-none' : 'none'}
      style={[
        style,
        {
          opacity: shown ? 1 : 0,
          transform: [{ scale: shown ? 1 : 0.82 }],
          transitionProperty: ['opacity', 'transform'],
          transitionDuration: shown ? 260 : 130,
          transitionDelay: shown ? 70 : 0,
          transitionTimingFunction: 'ease-out',
        },
      ]}
    >
      {everShown ? children : null}
    </Animated.View>
  );
}

/** Liquid wobble played on a HUD segment whenever `state` changes */
export function useHudSquish(state: unknown) {
  const squish = useSharedValue(0);
  const previous = useRef(state);

  useEffect(() => {
    if (previous.current === state) return;
    previous.current = state;
    squish.value = withSequence(
      withTiming(1, { duration: 110 }),
      withSpring(0, { damping: 8, stiffness: 240, mass: 0.6 })
    );
  }, [squish, state]);

  return useAnimatedStyle(() => ({
    transform: [{ scaleX: 1 + 0.05 * squish.value }, { scaleY: 1 - 0.1 * squish.value }],
  }));
}
