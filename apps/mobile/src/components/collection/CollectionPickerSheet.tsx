import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import {
  useCollectionStore,
  type Collection,
  type CollectionIconName,
  type CollectionKind,
  type SaveableCard,
} from '../../stores/collectionStore';
import { GlassSheet } from '../../ui/GlassSheet';
import { hapticSelect } from '../../ui/haptics';
import { CheckCircleIcon } from '../../ui/Icons';
import { colors, radii } from '../../ui/theme';
import { CollectionIcon } from './CollectionIcon';
import { NewCollectionField } from './NewCollectionField';

/** Toggles one or many cards in every collection; a filled check means all of them are in */
export function CollectionPickerSheet({
  cards,
  onClose,
}: {
  cards: SaveableCard[];
  onClose: () => void;
}) {
  const collections = useCollectionStore((s) => s.collections);
  const createCollection = useCollectionStore((s) => s.createCollection);
  const addCards = useCollectionStore((s) => s.addCards);

  const createWithCards = (name: string, kind: CollectionKind, icon: CollectionIconName) => {
    hapticSelect();
    addCards(cards, createCollection(name, kind, icon));
  };

  return (
    <GlassSheet visible onClose={onClose}>
      <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
        {collections.map((collection) => (
          <PickerRow key={collection.id} collection={collection} cards={cards} />
        ))}
        <Animated.View layout={LinearTransition.duration(180)}>
          <NewCollectionField onCreate={createWithCards} />
        </Animated.View>
      </ScrollView>
    </GlassSheet>
  );
}

function PickerRow({ collection, cards }: { collection: Collection; cards: SaveableCard[] }) {
  const addCards = useCollectionStore((s) => s.addCards);
  const removeCards = useCollectionStore((s) => s.removeCards);
  const held = cards.filter((card) => collection.cardIds.includes(card.id)).length;
  const all = held === cards.length;
  const some = held > 0 && !all;

  const toggle = () => {
    hapticSelect();
    if (all) removeCards(cards.map((card) => card.id), collection.id);
    else addCards(cards, collection.id);
  };

  return (
    <Animated.View entering={FadeIn.duration(160)} layout={LinearTransition.duration(180)}>
      <Pressable
        onPress={toggle}
        accessibilityState={{ checked: all ? true : some ? 'mixed' : false }}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <CollectionIcon name={collection.icon} size={16} color={all ? colors.text : colors.textMuted} />
        <Text numberOfLines={1} style={[styles.name, all && styles.nameIn]}>
          {collection.name}
        </Text>
        {all || some ? (
          <CheckCircleIcon color={all ? colors.text : colors.textMuted} size={20} filled={all} />
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  list: {
    flexGrow: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    height: 50,
    paddingHorizontal: 14,
    borderRadius: radii.md,
  },
  pressed: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  name: {
    flex: 1,
    fontSize: 15,
    color: colors.textSecondary,
  },
  nameIn: {
    color: colors.text,
    fontWeight: '600',
  },
});
