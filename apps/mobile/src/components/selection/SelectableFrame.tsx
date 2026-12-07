import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { radii } from '../../ui/theme';
import { useSelectingProgress, useSelection } from './CardSelection';
import { SelectionMark } from './SelectionMark';

const SELECTED_SCALE = 0.93;
const UNSELECTED_OPACITY = 0.58;
const PICK_TIMING = { duration: 160, easing: Easing.out(Easing.quad) };

/**
 * Dims unselected cards and frames selected ones in a frosted glass sleeve. Dimming follows the
 * shared selecting progress, so entering or leaving selection re-renders no cards.
 */
export function SelectableFrame({
  cardId,
  style,
  children,
}: {
  cardId: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const selecting = useSelectingProgress();
  const selected = useSelection((s) => s.ids.has(cardId));
  const picked = useSharedValue(selected ? 1 : 0);

  useEffect(() => {
    picked.value = withTiming(selected ? 1 : 0, PICK_TIMING);
  }, [picked, selected]);

  const frameStyle = useAnimatedStyle(() => ({
    opacity: 1 - selecting.value * (1 - picked.value) * (1 - UNSELECTED_OPACITY),
    transform: [{ scale: 1 - picked.value * (1 - SELECTED_SCALE) }],
  }));

  return (
    <Animated.View style={[style, frameStyle]}>
      {children}
      {selected ? (
        <>
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.selectedRim]} />
          <SelectionMark />
        </>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  selectedRim: {
    borderRadius: radii.sm,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.72)',
  },
});
