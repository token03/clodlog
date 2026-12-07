import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Gesture, GestureDetector, Pressable } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import {
  isDefaultCollection,
  useCollectionStore,
  type Collection,
  type CollectionIconName,
} from '../../stores/collectionStore';
import { GlassSheet, useSheetDismissGesture, useSheetScroll } from '../../ui/GlassSheet';
import { hapticSelect, hapticTap } from '../../ui/haptics';
import { CloseIcon, GripIcon, PencilIcon, SearchIcon } from '../../ui/Icons';
import { colors, fonts, radii } from '../../ui/theme';
import { CollectionForm } from './CollectionForm';
import { COLLECTION_ROW_HEIGHT, CollectionRow, NewCollectionRow } from './CollectionRow';

const ROW_SPRING = { damping: 22, stiffness: 320, mass: 0.6 };
const SEARCH_THRESHOLD = 6;

/** Every collection as a reorderable list: tap to open, pencil to edit, drag the grip to reorder */
export function CollectionsSheet({
  currentId,
  onSelect,
  onCreated,
  onClose,
}: {
  currentId: string;
  onSelect: (collectionId: string) => void;
  onCreated: (collectionId: string) => void;
  onClose: () => void;
}) {
  const collections = useCollectionStore((s) => s.collections);
  const createCollection = useCollectionStore((s) => s.createCollection);
  const renameCollection = useCollectionStore((s) => s.renameCollection);
  const setCollectionIcon = useCollectionStore((s) => s.setCollectionIcon);
  const deleteCollection = useCollectionStore((s) => s.deleteCollection);
  const reorderCollections = useCollectionStore((s) => s.reorderCollections);

  const [mode, setMode] = useState<'list' | 'create' | 'edit'>('list');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [dragging, setDragging] = useState(false);

  const order = useSharedValue(collections.map((c) => c.id));
  const { scrollOffset, scrollProps } = useSheetScroll();

  useEffect(() => {
    order.value = collections.map((c) => c.id);
  }, [collections, order]);

  const editingTarget =
    mode === 'edit' && editingId
      ? collections.find((collection) => collection.id === editingId)
      : undefined;

  const normalizedQuery = query.trim().toLowerCase();
  const searching = normalizedQuery.length > 0;

  const matches = useMemo(
    () => collections.filter((c) => c.name.toLowerCase().includes(normalizedQuery)),
    [collections, normalizedQuery]
  );

  const title = mode === 'create' ? 'New list' : editingTarget ? 'Edit list' : undefined;

  const handleCreate = ({
    name,
    icon,
    color,
  }: {
    name: string;
    icon: CollectionIconName;
    color: string;
  }) => {
    setMode('list');
    setQuery('');
    onCreated(createCollection(name, icon, color));
  };

  const handleSaveEdit = ({
    name,
    icon,
    color,
  }: {
    name: string;
    icon: CollectionIconName;
    color: string;
  }) => {
    if (!editingTarget) return;
    if (name !== editingTarget.name) renameCollection(editingTarget.id, name);
    if (icon !== editingTarget.icon || color !== editingTarget.color) {
      setCollectionIcon(editingTarget.id, icon, color);
    }
    setEditingId(null);
    setMode('list');
  };

  const startEditing = useCallback((collectionId: string) => {
    hapticSelect();
    setEditingId(collectionId);
    setMode('edit');
  }, []);

  const handleDeleteEdit = () => {
    if (!editingTarget) return;
    deleteCollection(editingTarget.id);
    setEditingId(null);
    setMode('list');
  };

  const editButton = (collection: Collection) =>
    isDefaultCollection(collection.id) ? (
      <View style={styles.iconBtn} />
    ) : (
      <Pressable
        onPress={() => startEditing(collection.id)}
        hitSlop={6}
        accessibilityLabel={`Edit ${collection.name}`}
        style={styles.iconBtn}
      >
        <PencilIcon color={colors.textMuted} size={16} />
      </Pressable>
    );

  return (
    <GlassSheet
      visible
      title={title}
      maxHeightRatio={0.58}
      scrollOffset={scrollOffset}
      onClose={onClose}
    >
      {mode === 'create' ? (
        <CollectionForm
          autoFocus
          submitLabel="Create"
          onSubmit={handleCreate}
          onCancel={() => setMode('list')}
        />
      ) : editingTarget ? (
        <CollectionForm
          initialName={editingTarget.name}
          initialIcon={editingTarget.icon}
          initialColor={editingTarget.color}
          submitLabel="Save"
          onSubmit={handleSaveEdit}
          onDelete={handleDeleteEdit}
        />
      ) : (
        <>
          {collections.length > SEARCH_THRESHOLD ? (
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

          <Animated.ScrollView
            {...scrollProps}
            style={styles.list}
            scrollEnabled={!dragging}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {searching ? (
              <>
                {matches.map((collection) => (
                  <CollectionRow
                    key={collection.id}
                    collection={collection}
                    current={collection.id === currentId}
                    onPress={() => onSelect(collection.id)}
                    trailing={editButton(collection)}
                  />
                ))}
                {matches.length === 0 ? (
                  <Text style={styles.noMatches}>No matching collections</Text>
                ) : null}
              </>
            ) : (
              <>
                <View style={{ height: collections.length * COLLECTION_ROW_HEIGHT }}>
                  {collections.map((collection, index) => (
                    <DraggableRow
                      key={collection.id}
                      collection={collection}
                      current={collection.id === currentId}
                      editButton={editButton(collection)}
                      initialIndex={index}
                      count={collections.length}
                      order={order}
                      onSelect={onSelect}
                      onDragStateChange={setDragging}
                      onDrop={reorderCollections}
                    />
                  ))}
                </View>
                <NewCollectionRow
                  onPress={() => {
                    hapticSelect();
                    setMode('create');
                  }}
                />
              </>
            )}
          </Animated.ScrollView>
        </>
      )}
    </GlassSheet>
  );
}

interface DraggableRowProps {
  collection: Collection;
  current: boolean;
  editButton: ReactNode;
  initialIndex: number;
  count: number;
  order: SharedValue<string[]>;
  onSelect: (collectionId: string) => void;
  onDragStateChange: (dragging: boolean) => void;
  onDrop: (orderedIds: string[]) => void;
}

function DraggableRow({
  collection,
  current,
  editButton,
  initialIndex,
  count,
  order,
  onSelect,
  onDragStateChange,
  onDrop,
}: DraggableRowProps) {
  const id = collection.id;
  const ty = useSharedValue(initialIndex * COLLECTION_ROW_HEIGHT);
  const lift = useSharedValue(0);
  const dragging = useSharedValue(false);
  const startY = useSharedValue(0);
  const dismissGesture = useSheetDismissGesture();

  useAnimatedReaction(
    () => order.value.indexOf(id),
    (index, prev) => {
      if (index < 0 || dragging.value || index === prev) return;
      ty.value = withSpring(index * COLLECTION_ROW_HEIGHT, ROW_SPRING);
    }
  );

  const drag = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(1)
        .blocksExternalGesture(dismissGesture)
        .onStart(() => {
          dragging.value = true;
          startY.value = ty.value;
          lift.value = withSpring(1, ROW_SPRING);
          runOnJS(onDragStateChange)(true);
          runOnJS(hapticTap)();
        })
        .onUpdate((e) => {
          const maxY = (count - 1) * COLLECTION_ROW_HEIGHT;
          const nextY = Math.min(Math.max(startY.value + e.translationY, 0), maxY);
          ty.value = nextY;
          const target = Math.round(nextY / COLLECTION_ROW_HEIGHT);
          const from = order.value.indexOf(id);
          if (from >= 0 && target !== from) {
            const nextOrder = order.value.filter((other) => other !== id);
            nextOrder.splice(target, 0, id);
            order.value = nextOrder;
            runOnJS(hapticSelect)();
          }
        })
        .onFinalize(() => {
          if (!dragging.value) return;
          dragging.value = false;
          ty.value = withSpring(order.value.indexOf(id) * COLLECTION_ROW_HEIGHT, ROW_SPRING);
          lift.value = withSpring(0, ROW_SPRING);
          runOnJS(onDragStateChange)(false);
          runOnJS(onDrop)(order.value);
        }),
    [count, dismissGesture, dragging, id, lift, onDragStateChange, onDrop, order, startY, ty]
  );

  const style = useAnimatedStyle(() => ({
    zIndex: dragging.value ? 20 : 1,
    backgroundColor: `rgba(255, 255, 255, ${lift.value * 0.09})`,
    transform: [{ translateY: ty.value }, { scale: 1 + lift.value * 0.015 }],
  }));

  return (
    <Animated.View style={[styles.absRow, style]}>
      <CollectionRow
        collection={collection}
        current={current}
        onPress={() => onSelect(id)}
        trailing={
          <>
            {editButton}
            <GestureDetector gesture={drag}>
              <View accessibilityLabel={`Reorder ${collection.name}`} style={styles.iconBtn}>
                <GripIcon color={colors.textMuted} size={18} />
              </View>
            </GestureDetector>
          </>
        }
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 12,
    marginBottom: 8,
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
  list: {
    flexGrow: 0,
    flexShrink: 1,
    marginHorizontal: -8,
  },
  absRow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    borderRadius: radii.md,
  },
  iconBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noMatches: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.textMuted,
    textAlign: 'center',
    paddingVertical: 18,
  },
});
