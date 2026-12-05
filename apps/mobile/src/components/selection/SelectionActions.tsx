import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors } from '../../ui/theme';
import { useSelection } from './CardSelection';

/** Selection count and the focused screen's actions, laid out to fill a HUD capsule */
export function SelectionActions({ style }: { style?: StyleProp<ViewStyle> }) {
  const ids = useSelection((s) => s.ids);
  const actions = useSelection((s) => s.actions);
  const empty = ids.size === 0;

  return (
    <View style={[styles.row, style]}>
      <Text style={styles.count}>{ids.size}</Text>
      <View style={styles.divider} />
      {actions.map(({ key, label, Icon, tint = colors.text, active, onPress }) => (
        <Pressable
          key={key}
          disabled={empty}
          onPress={() => onPress([...ids])}
          accessibilityLabel={label}
          style={({ pressed }) => [styles.action, empty && styles.disabled, pressed && styles.pressed]}
        >
          <Icon color={active ? tint : colors.textSecondary} size={19} filled={active} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    paddingRight: 4,
  },
  count: {
    minWidth: 22,
    fontSize: 15,
    fontWeight: '700',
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
