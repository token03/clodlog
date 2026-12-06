import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';
import { useCollectionStore } from '../../stores/collectionStore';
import { PlusIcon } from '../../ui/Icons';
import { colors, radii } from '../../ui/theme';
import { CollectionIcon } from './CollectionIcon';

/** The collections holding a card, as chips; tapping opens the picker */
export function CollectionChips({ cardId, onEdit }: { cardId: string; onEdit: () => void }) {
  const holding = useCollectionStore(
    useShallow((s) => s.collections.filter((collection) => collection.cardIds.includes(cardId)))
  );
  if (holding.length === 0) return null;

  return (
    <Pressable
      onPress={onEdit}
      accessibilityLabel="Collections"
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {holding.map(({ id, name, icon }) => (
        <View key={id} style={styles.chip}>
          <CollectionIcon name={icon} size={13} />
          <Text numberOfLines={1} style={styles.name}>
            {name}
          </Text>
        </View>
      ))}
      <View style={styles.chip}>
        <PlusIcon color={colors.textMuted} size={13} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingVertical: 12,
  },
  pressed: {
    opacity: 0.7,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 30,
    paddingHorizontal: 11,
    borderRadius: radii.pill,
    backgroundColor: colors.chipBg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
  },
  name: {
    maxWidth: 150,
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
});
