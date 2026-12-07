import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { hapticSelect } from '../../ui/haptics';
import { CheckCircleIcon } from '../../ui/Icons';
import { colors, fonts } from '../../ui/theme';
import { allSelected, useSelection } from './CardSelection';

/** Select-all toggle with the count, then the focused screen's actions, laid out to fill a HUD capsule */
export function SelectionActions({ style }: { style?: StyleProp<ViewStyle> }) {
  const ids = useSelection((s) => s.ids);
  const actions = useSelection((s) => s.actions);
  const all = useSelection((s) => allSelected(s.ids, s.selectable));
  const toggleAll = useSelection((s) => s.toggleAll);
  const empty = ids.size === 0;

  return (
    <View style={[styles.row, style]}>
      <Pressable
        onPress={() => {
          hapticSelect();
          toggleAll();
        }}
        hitSlop={{ top: 8, bottom: 8, left: 12 }}
        accessibilityRole="button"
        accessibilityLabel={
          all ? `Deselect all, ${ids.size} selected` : `Select all, ${ids.size} selected`
        }
        style={({ pressed }) => [styles.selectAll, pressed && styles.pressed]}
      >
        <CheckCircleIcon color={all ? colors.text : colors.textSecondary} size={19} filled={all} />
        <Text style={styles.count}>{ids.size}</Text>
      </Pressable>
      <View style={styles.divider} />
      {actions.map(({ key, label, Icon, tint = colors.text, isActive, onPress }) => {
        const active = !empty && Boolean(isActive?.(ids));
        return (
          <Pressable
            key={key}
            disabled={empty}
            onPress={() => onPress(ids)}
            accessibilityLabel={label}
            style={({ pressed }) => [
              styles.action,
              empty && styles.disabled,
              pressed && styles.pressed,
            ]}
          >
            <Icon color={active ? tint : colors.textSecondary} size={19} filled={active} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 4,
  },
  selectAll: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'stretch',
    gap: 5,
  },
  count: {
    minWidth: 22,
    fontSize: 15,
    fontFamily: fonts.bold,
    color: colors.text,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    height: 16,
    marginLeft: 10,
    marginRight: 2,
    backgroundColor: colors.glassBorder,
  },
  action: {
    flex: 1,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.35,
  },
  pressed: {
    opacity: 0.6,
  },
});
