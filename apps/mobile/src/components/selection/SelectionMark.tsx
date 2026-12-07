import { StyleSheet } from 'react-native';
import { CheckIcon } from '../../ui/Icons';
import { GlassPanel } from '../../ui/LiquidGlass';
import { colors, radii } from '../../ui/theme';

/** Smoked-glass check pill shown on selected cards */
export function SelectionMark() {
  return (
    <GlassPanel
      active
      radius={radii.pill}
      style={styles.mark}
      contentStyle={styles.fill}
    >
      <CheckIcon color={colors.text} size={13} />
    </GlassPanel>
  );
}

const styles = StyleSheet.create({
  mark: {
    position: 'absolute',
    top: 6,
    right: 6,
    pointerEvents: 'none',
  },
  fill: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8, 10, 16, 0.80)',
  },
});
