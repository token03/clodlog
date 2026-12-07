import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Gesture, GestureDetector, Pressable, ScrollView } from 'react-native-gesture-handler';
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
  type SaveableCard,
} from '../../stores/collectionStore';
import { GlassSheet } from '../../ui/GlassSheet';
import { hapticSelect, hapticTap } from '../../ui/haptics';
import { CloseIcon, SearchIcon } from '../../ui/Icons';
import { colors, fonts, radii } from '../../ui/theme';
import { CollectionForm } from './CollectionForm';
import {
  COLLECTION_GRID_GAP,
  COLLECTION_TILE_HEIGHT,
  CollectionTile,
  NewCollectionTile,
} from './CollectionTile';

const TILE_SPRING = { damping: 20, stiffness: 280, mass: 0.6 };

export interface CollectionTotals {
  valueCents: number;
  count: number;
}

function slotX(index: number, tileWidth: number): number {
  'worklet';
  return (index % 2) * (tileWidth + COLLECTION_GRID_GAP);
}

function slotY(index: number): number {
  'worklet';
  return Math.floor(index / 2) * (COLLECTION_TILE_HEIGHT + COLLECTION_GRID_GAP);
}

/** Unified 2-column tinted-glass binder vault with smooth 2D drag-and-drop reordering */
export function CollectionsSheet({
  currentId,
  totals,
  onSelect,
  onCreated,
  onClose,
}: {
  currentId: string;
  totals: Record<string, CollectionTotals>;
  onSelect: (collectionId: string) => void;
  onCreated: (collectionId: string) => void;
  onClose: () => void;
}) {
  const collections = useCollectionStore((s) => s.collections);
  const cardsById = useCollectionStore((s) => s.cards);
  const createCollection = useCollectionStore((s) => s.createCollection);
  const renameCollection = useCollectionStore((s) => s.renameCollection);
  const setCollectionIcon = useCollectionStore((s) => s.setCollectionIcon);
  const deleteCollection = useCollectionStore((s) => s.deleteCollection);
  const reorderCollections = useCollectionStore((s) => s.reorderCollections);

  const [mode, setMode] = useState<'grid' | 'create' | 'edit'>('grid');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [gridWidth, setGridWidth] = useState(0);
  const [draggingAny, setDraggingAny] = useState(false);

  const order = useSharedValue(collections.map((c) => c.id));
  const tileWidthSv = useSharedValue(0);

  useEffect(() => {
    order.value = collections.map((c) => c.id);
  }, [collections, order]);

  const editingTarget =
    mode === 'edit' && editingId ? collections.find((collection) => collection.id === editingId) : undefined;

  const normalizedQuery = query.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;

  const filteredCollections = useMemo(() => {
    if (!isSearching) return collections;
    return collections.filter((c) => c.name.toLowerCase().includes(normalizedQuery));
  }, [collections, isSearching, normalizedQuery]);

  const tileWidth = gridWidth > 0 ? (gridWidth - COLLECTION_GRID_GAP) / 2 : 0;
  const totalSlots = collections.length + 1;
  const rows = Math.ceil(totalSlots / 2);
  const gridHeight = rows * COLLECTION_TILE_HEIGHT + Math.max(0, rows - 1) * COLLECTION_GRID_GAP;

  const title = mode === 'create' ? 'New list' : editingTarget ? 'Edit list' : 'Collections';

  const handleCreate = ({ name, icon, color }: { name: string; icon: CollectionIconName; color: string }) => {
    setMode('grid');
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
    setMode('grid');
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
    setMode('grid');
  };

  const showSearch = mode === 'grid' && collections.length > 6;

  return (
    <GlassSheet visible title={title} maxHeightRatio={0.58} onClose={onClose}>
      {mode === 'create' ? (
        <CollectionForm
          autoFocus
          submitLabel="Create"
          onSubmit={handleCreate}
          onCancel={() => setMode('grid')}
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
          {showSearch ? (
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
                <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Clear search">
                  <CloseIcon color={colors.textMuted} size={14} />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          <ScrollView
            style={styles.list}
            scrollEnabled={!draggingAny}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View
              onLayout={(e) => {
                const w = e.nativeEvent.layout.width;
                if (w > 0 && w !== gridWidth) {
                  setGridWidth(w);
                  tileWidthSv.value = (w - COLLECTION_GRID_GAP) / 2;
                }
              }}
              style={styles.gridMeasure}
            >
              {isSearching ? (
                <View style={styles.staticGrid}>
                  {filteredCollections.map((collection) => (
                    <View
                      key={collection.id}
                      style={[styles.staticTileWrap, tileWidth > 0 && { width: tileWidth }]}
                    >
                      <CollectionTile
                        collection={collection}
                        cardsById={cardsById}
                        valueCents={totals[collection.id]?.valueCents}
                        active={collection.id === currentId}
                        onPress={() => onSelect(collection.id)}
                        onEdit={
                          isDefaultCollection(collection.id) ? undefined : () => startEditing(collection.id)
                        }
                      />
                    </View>
                  ))}
                  {filteredCollections.length === 0 ? (
                    <Text style={styles.noMatches}>No matching collections</Text>
                  ) : null}
                </View>
              ) : (
                <View style={{ height: gridHeight }}>
                  {tileWidth > 0 ? (
                    <>
                      {collections.map((collection, index) => (
                        <DraggableTile
                          key={collection.id}
                          collection={collection}
                          initialIndex={index}
                          count={collections.length}
                          tileWidth={tileWidth}
                          tileWidthSv={tileWidthSv}
                          order={order}
                          cardsById={cardsById}
                          valueCents={totals[collection.id]?.valueCents}
                          current={collection.id === currentId}
                          onDragStateChange={setDraggingAny}
                          onDrop={reorderCollections}
                          onSelect={onSelect}
                          onEdit={isDefaultCollection(collection.id) ? undefined : startEditing}
                        />
                      ))}

                      <View
                        style={[
                          styles.absTile,
                          {
                            width: tileWidth,
                            height: COLLECTION_TILE_HEIGHT,
                            transform: [
                              {
                                translateX: slotX(collections.length, tileWidth),
                              },
                              { translateY: slotY(collections.length) },
                            ],
                          },
                        ]}
                      >
                        <NewCollectionTile
                          onPress={() => {
                            hapticSelect();
                            setMode('create');
                          }}
                        />
                      </View>
                    </>
                  ) : null}
                </View>
              )}
            </View>
          </ScrollView>
        </>
      )}
    </GlassSheet>
  );
}

interface DraggableTileProps {
  collection: Collection;
  initialIndex: number;
  count: number;
  tileWidth: number;
  tileWidthSv: SharedValue<number>;
  order: SharedValue<string[]>;
  cardsById: Record<string, SaveableCard>;
  valueCents?: number;
  current: boolean;
  onDragStateChange: (dragging: boolean) => void;
  onDrop: (orderedIds: string[]) => void;
  onSelect: (collectionId: string) => void;
  onEdit?: (collectionId: string) => void;
}

const DraggableTile = memo(function DraggableTile({
  collection,
  initialIndex,
  count,
  tileWidth,
  tileWidthSv,
  order,
  cardsById,
  valueCents,
  current,
  onDragStateChange,
  onDrop,
  onSelect,
  onEdit,
}: DraggableTileProps) {
  const id = collection.id;
  const tx = useSharedValue(slotX(initialIndex, tileWidth));
  const ty = useSharedValue(slotY(initialIndex));
  const scale = useSharedValue(1);
  const dragging = useSharedValue(false);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);

  useAnimatedReaction(
    () => ({ index: order.value.indexOf(id), w: tileWidthSv.value }),
    ({ index, w }, prev) => {
      if (index < 0 || w <= 0 || dragging.value) return;
      if (!prev || prev.index !== index || prev.w !== w) {
        tx.value = withSpring(slotX(index, w), TILE_SPRING);
        ty.value = withSpring(slotY(index), TILE_SPRING);
      }
    }
  );

  const drag = useMemo(
    () =>
      Gesture.Pan()
        .activateAfterLongPress(220)
        .onStart(() => {
          dragging.value = true;
          startX.value = tx.value;
          startY.value = ty.value;
          scale.value = withSpring(1.05, TILE_SPRING);
          runOnJS(onDragStateChange)(true);
          runOnJS(hapticTap)();
        })
        .onUpdate((e) => {
          const w = tileWidthSv.value;
          if (w <= 0) return;
          const nextX = startX.value + e.translationX;
          const nextY = startY.value + e.translationY;
          tx.value = nextX;
          ty.value = nextY;

          const centerX = nextX + w / 2;
          const centerY = nextY + COLLECTION_TILE_HEIGHT / 2;
          const col = centerX >= w + COLLECTION_GRID_GAP / 2 ? 1 : 0;
          const row = Math.max(0, Math.floor(centerY / (COLLECTION_TILE_HEIGHT + COLLECTION_GRID_GAP)));
          const target = Math.max(0, Math.min(count - 1, row * 2 + col));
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
          const finalIndex = order.value.indexOf(id);
          if (finalIndex >= 0 && tileWidthSv.value > 0) {
            tx.value = withSpring(slotX(finalIndex, tileWidthSv.value), TILE_SPRING);
            ty.value = withSpring(slotY(finalIndex), TILE_SPRING);
          }
          scale.value = withSpring(1, TILE_SPRING);
          runOnJS(onDragStateChange)(false);
          runOnJS(onDrop)(order.value);
        }),
    [count, dragging, id, onDragStateChange, onDrop, order, scale, startX, startY, tileWidthSv, tx, ty]
  );

  const animatedStyle = useAnimatedStyle(() => ({
    zIndex: dragging.value ? 20 : 1,
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
    shadowOpacity: dragging.value ? 0.35 : 0,
  }));

  return (
    <GestureDetector gesture={drag}>
      <Animated.View
        style={[
          styles.absTile,
          styles.dragShadow,
          { width: tileWidth, height: COLLECTION_TILE_HEIGHT },
          animatedStyle,
        ]}
      >
        <CollectionTile
          collection={collection}
          cardsById={cardsById}
          valueCents={valueCents}
          active={current}
          onPress={() => onSelect(id)}
          onEdit={onEdit && (() => onEdit(id))}
        />
      </Animated.View>
    </GestureDetector>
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
  list: {
    flexGrow: 0,
    flexShrink: 1,
  },
  gridMeasure: {
    width: '100%',
    paddingBottom: 6,
  },
  staticGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: COLLECTION_GRID_GAP,
  },
  staticTileWrap: {
    height: COLLECTION_TILE_HEIGHT,
  },
  absTile: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  dragShadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 18,
  },
  noMatches: {
    width: '100%',
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.textMuted,
    textAlign: 'center',
    paddingVertical: 18,
  },
});
