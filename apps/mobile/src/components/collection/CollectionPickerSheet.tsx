import { memo, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Pressable } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import {
  isDefaultCollection,
  useCollectionStore,
  type Collection,
  type CollectionIconName,
  type SaveableCard,
} from '../../stores/collectionStore';
import { GlassSheet, useSheetScroll } from '../../ui/GlassSheet';
import { hapticSelect } from '../../ui/haptics';
import { CloseIcon, PlusIcon, SearchIcon } from '../../ui/Icons';
import { colors, fonts, radii } from '../../ui/theme';
import { CollectionForm } from './CollectionForm';
import { CollectionCheck, CollectionRow, NewCollectionRow } from './CollectionRow';

/** Toggles one or many cards in custom collections, as the same rows as CollectionsSheet */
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

  const [query, setQuery] = useState('');
  const { scrollOffset, scrollProps } = useSheetScroll();
  const [creating, setCreating] = useState(false);
  const [cardIds] = useState(() => new Set(cards.map((card) => card.id)));

  const customCollections = useMemo(
    () => collections.filter((collection) => !isDefaultCollection(collection.id)),
    [collections]
  );

  const heldCounts = useMemo(
    () =>
      new Map(
        customCollections.map((collection) => [
          collection.id,
          collection.cardIds.reduce((held, id) => (cardIds.has(id) ? held + 1 : held), 0),
        ])
      ),
    [cardIds, customCollections]
  );

  /** Collections already holding the selection lead, ranked once so tiles stay put as they are toggled */
  const [leadingIds] = useState(
    () =>
      new Set([...heldCounts].flatMap(([collectionId, held]) => (held > 0 ? [collectionId] : [])))
  );

  const sortedAndFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? customCollections.filter((c) => c.name.toLowerCase().includes(q))
      : customCollections;
    const leads = (collection: Collection) => (leadingIds.has(collection.id) ? 1 : 0);
    return [...filtered].sort((a, b) => leads(b) - leads(a));
  }, [customCollections, leadingIds, query]);

  const trimmedQuery = query.trim();
  const exactMatch =
    trimmedQuery.length > 0 &&
    customCollections.some((c) => c.name.toLowerCase() === trimmedQuery.toLowerCase());

  const showCreateForm = creating || customCollections.length === 0;

  const handleCreate = ({
    name,
    icon,
    color,
  }: {
    name: string;
    icon: CollectionIconName;
    color: string;
  }) => {
    addCards(cards, createCollection(name, icon, color));
    setCreating(false);
    setQuery('');
  };

  const title = showCreateForm
    ? 'New list'
    : cards.length > 1
      ? `Collections · ${cards.length}`
      : 'Collections';

  return (
    <GlassSheet
      visible
      title={title}
      maxHeightRatio={0.58}
      scrollOffset={scrollOffset}
      onClose={onClose}
    >
      {showCreateForm ? (
        <CollectionForm
          initialName={trimmedQuery}
          autoFocus
          submitLabel={cards.length > 1 ? `Create & add ${cards.length}` : 'Create & add'}
          onSubmit={handleCreate}
          onCancel={customCollections.length > 0 ? () => setCreating(false) : undefined}
        />
      ) : (
        <>
          {customCollections.length >= 4 ? (
            <View style={styles.searchBar}>
              <SearchIcon color={colors.textMuted} size={15} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search collections…"
                placeholderTextColor={colors.textMuted}
                returnKeyType="search"
                autoCorrect={false}
                style={styles.searchInput}
              />
              {query.length > 0 ? (
                <Pressable
                  onPress={() => setQuery('')}
                  hitSlop={8}
                  accessibilityLabel="Clear search"
                >
                  <CloseIcon color={colors.textMuted} size={14} />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {trimmedQuery.length > 0 && !exactMatch ? (
            <Pressable
              onPress={() => {
                hapticSelect();
                setCreating(true);
              }}
              style={({ pressed }) => [styles.quickCreateBtn, pressed && styles.pressed]}
            >
              <PlusIcon color={colors.text} size={15} />
              <Text numberOfLines={1} style={styles.quickCreateText}>
                Create “{trimmedQuery}”
              </Text>
            </Pressable>
          ) : null}

          <Animated.ScrollView
            {...scrollProps}
            style={styles.list}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {sortedAndFiltered.map((collection) => (
              <PickerRow
                key={collection.id}
                collection={collection}
                cards={cards}
                held={heldCounts.get(collection.id) ?? 0}
              />
            ))}

            {!trimmedQuery ? (
              <NewCollectionRow
                onPress={() => {
                  hapticSelect();
                  setCreating(true);
                }}
              />
            ) : null}

            {trimmedQuery && sortedAndFiltered.length === 0 ? (
              <Text style={styles.noMatches}>No matching collections</Text>
            ) : null}
          </Animated.ScrollView>
        </>
      )}
    </GlassSheet>
  );
}

const PickerRow = memo(function PickerRow({
  collection,
  cards,
  held,
}: {
  collection: Collection;
  cards: SaveableCard[];
  /** How many of `cards` the collection already holds */
  held: number;
}) {
  const addCards = useCollectionStore((s) => s.addCards);
  const removeCards = useCollectionStore((s) => s.removeCards);
  const checkState = held === cards.length ? 'all' : held > 0 ? 'some' : 'none';

  const toggle = () => {
    hapticSelect();
    if (checkState === 'all')
      removeCards(
        cards.map((card) => card.id),
        collection.id
      );
    else addCards(cards, collection.id);
  };

  return (
    <CollectionRow
      collection={collection}
      accessibilityState={{
        checked: checkState === 'all' ? true : checkState === 'some' ? 'mixed' : false,
      }}
      onPress={toggle}
      trailing={<CollectionCheck state={checkState} />}
    />
  );
});

const styles = StyleSheet.create({
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 12,
    marginBottom: 10,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
  },
  searchInput: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.text,
    paddingVertical: 0,
  },
  quickCreateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingHorizontal: 12,
    marginBottom: 10,
    borderRadius: radii.md,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
  },
  quickCreateText: {
    flex: 1,
    fontSize: 14,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  list: {
    flexGrow: 0,
    flexShrink: 1,
    marginHorizontal: -8,
  },
  noMatches: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.textMuted,
    textAlign: 'center',
    paddingVertical: 18,
  },
  pressed: {
    opacity: 0.72,
  },
});
