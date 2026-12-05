import { StyleSheet, View } from 'react-native';
import { CheckCircleIcon } from '../../ui/Icons';
import { colors, radii } from '../../ui/theme';

/** Corner check while selecting: an empty ring, filled once selected */
export function SelectionMark({ selected }: { selected: boolean }) {
  return (
    <View pointerEvents="none" style={styles.mark}>
      {selected ? (
        <CheckCircleIcon color={colors.text} size={22} filled />
      ) : (
        <View style={styles.ring} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  mark: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    width: 18,
    height: 18,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.9)',
    backgroundColor: 'rgba(6, 7, 11, 0.3)',
  },
});
