import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';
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
  type CollectionKind,
} from '../../stores/collectionStore';
import { GlassSheet } from '../../ui/GlassSheet';
import { hapticSelect, hapticTap } from '../../ui/haptics';
import { formatPrice } from '../../services/prices';
import { GripIcon, PencilIcon, TrashIcon } from '../../ui/Icons';
import { colors, radii } from '../../ui/theme';
import { CollectionIcon, IconPicker } from './CollectionIcon';
import { NewCollectionField } from './NewCollectionField';

const ROW_HEIGHT = 52;

export interface CollectionTotals {
  valueCents: number;
  count: number;
}
const DISARM_MS = 2400;
const ROW_SPRING = { damping: 22, stiffness: 320, mass: 0.6 };

/** Jump to any collection; the pencil switches to renaming, reordering and deleting */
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
  const createCollection = useCollectionStore((s) => s.createCollection);
  const reorderCollections = useCollectionStore((s) => s.reorderCollections);
  const setCollectionIcon = useCollectionStore((s) => s.setCollectionIcon);
  const [editing, setEditing] = useState(false);
  const [iconTargetId, setIconTargetId] = useState<string | null>(null);
  const iconTarget = editing ? collections.find((collection) => collection.id === iconTargetId) : undefined;
  const order = useSharedValue(collections.map((collection) => collection.id));

  useEffect(() => {
    order.value = collections.map((collection) => collection.id);
  }, [collections, order]);

  const create = (name: string, kind: CollectionKind, icon: CollectionIconName) => {
    hapticSelect();
    onCreated(createCollection(name, kind, icon));
  };

  const pickIconFor = (collectionId: string) => {
    hapticSelect();
    setIconTargetId((current) => (current === collectionId ? null : collectionId));
  };

  const toggleEditing = () => {
    hapticSelect();
    setEditing((current) => !current);
  };

  const editToggle = (
    <Pressable
      onPress={toggleEditing}
      hitSlop={8}
      accessibilityLabel={editing ? 'Done editing' : 'Edit collections'}
      style={[styles.editToggle, editing && styles.editToggleOn]}
    >
      <PencilIcon color={editing ? colors.bg : colors.textSecondary} size={15} />
    </Pressable>
  );

  return (
    <GlassSheet visible onClose={onClose} accessory={editToggle}>
      <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
        {editing ? (
          <View style={{ height: collections.length * ROW_HEIGHT }}>
            {collections.map((collection, index) => (
              <ManagedRow
                key={collection.id}
                collection={collection}
                initialIndex={index}
                rowCount={collections.length}
                order={order}
                onDrop={reorderCollections}
                pickingIcon={collection.id === iconTarget?.id}
                onPickIcon={
                  isDefaultCollection(collection.id) ? undefined : () => pickIconFor(collection.id)
                }
              />
            ))}
          </View>
        ) : (
          collections.map((collection) => (
            <JumpRow
              key={collection.id}
              collection={collection}
              totals={totals[collection.id]}
              current={collection.id === currentId}
              onPress={() => onSelect(collection.id)}
            />
          ))
        )}
        {iconTarget ? (
          <IconPicker
            value={iconTarget.icon}
            onChange={(icon) => setCollectionIcon(iconTarget.id, icon)}
          />
        ) : null}
        <NewCollectionField onCreate={create} />
      </ScrollView>
    </GlassSheet>
  );
}

function JumpRow({
  collection,
  totals,
  current,
  onPress,
}: {
  collection: Collection;
  totals?: CollectionTotals;
  current: boolean;
  onPress: () => void;
}) {
  const valueCents = totals?.valueCents ?? 0;
  return (
    <Pressable
      onPress={onPress}
      accessibilityState={{ selected: current }}
      style={({ pressed }) => [styles.jumpRow, current && styles.jumpRowCurrent, pressed && styles.pressed]}
    >
      <CollectionIcon name={collection.icon} size={15} />
      <Text numberOfLines={1} style={[styles.jumpName, current && styles.jumpNameCurrent]}>
        {collection.name}
      </Text>
      {valueCents > 0 ? <Text style={styles.jumpValue}>{formatPrice(valueCents)}</Text> : null}
      <Text style={styles.jumpCount}>{totals?.count ?? 0}</Text>
    </Pressable>
  );
}

interface ManagedRowProps {
  collection: Collection;
  initialIndex: number;
  rowCount: number;
  order: SharedValue<string[]>;
  onDrop: (orderedIds: string[]) => void;
  pickingIcon: boolean;
  /** Absent for the default collections, whose icons are fixed */
  onPickIcon?: () => void;
}

function ManagedRow({
  collection,
  initialIndex,
  rowCount,
  order,
  onDrop,
  pickingIcon,
  onPickIcon,
}: ManagedRowProps) {
  const renameCollection = useCollectionStore((s) => s.renameCollection);
  const deleteCollection = useCollectionStore((s) => s.deleteCollection);
  const [name, setName] = useState(collection.name);
  const [armed, setArmed] = useState(false);
  const top = useSharedValue(initialIndex * ROW_HEIGHT);
  const dragStart = useSharedValue(0);
  const dragging = useSharedValue(false);
  const id = collection.id;

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), DISARM_MS);
    return () => clearTimeout(timer);
  }, [armed]);

  useAnimatedReaction(
    () => order.value.indexOf(id),
    (index, previous) => {
      if (index !== previous && index >= 0 && !dragging.value) {
        top.value = withSpring(index * ROW_HEIGHT, ROW_SPRING);
      }
    }
  );

  const drag = Gesture.Pan()
    .activateAfterLongPress(120)
    .onStart(() => {
      dragging.value = true;
      dragStart.value = top.value;
      runOnJS(hapticTap)();
    })
    .onUpdate((e) => {
      const y = Math.min(Math.max(dragStart.value + e.translationY, 0), (rowCount - 1) * ROW_HEIGHT);
      top.value = y;
      const from = order.value.indexOf(id);
      const to = Math.round(y / ROW_HEIGHT);
      if (from === to) return;
      const next = order.value.filter((other) => other !== id);
      next.splice(to, 0, id);
      order.value = next;
      runOnJS(hapticSelect)();
    })
    .onFinalize(() => {
      if (!dragging.value) return;
      dragging.value = false;
      top.value = withSpring(order.value.indexOf(id) * ROW_HEIGHT, ROW_SPRING);
      runOnJS(onDrop)(order.value);
    });

  const rowStyle = useAnimatedStyle(() => ({
    zIndex: dragging.value ? 2 : 0,
    transform: [{ translateY: top.value }, { scale: withSpring(dragging.value ? 1.03 : 1) }],
    backgroundColor: dragging.value ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0)',
  }));

  const commitName = () => {
    const trimmed = name.trim();
    if (!trimmed) setName(collection.name);
    else if (trimmed !== collection.name) renameCollection(id, trimmed);
  };

  const pressDelete = () => {
    hapticTap();
    if (armed) deleteCollection(id);
    else setArmed(true);
  };

  return (
    <Animated.View style={[styles.row, rowStyle]}>
      <GestureDetector gesture={drag}>
        <View style={styles.grip} accessibilityLabel="Reorder">
          <GripIcon color={colors.textMuted} size={18} />
        </View>
      </GestureDetector>
      <Pressable
        onPress={onPickIcon}
        disabled={!onPickIcon}
        hitSlop={6}
        accessibilityLabel="Change icon"
        style={[styles.rowIcon, pickingIcon && styles.rowIconPicking]}
      >
        <CollectionIcon name={collection.icon} size={15} />
      </Pressable>
      <TextInput
        value={name}
        onChangeText={setName}
        onEndEditing={commitName}
        returnKeyType="done"
        autoCorrect={false}
        style={styles.name}
      />
      {isDefaultCollection(id) ? (
        <View style={styles.delete} />
      ) : (
        <Pressable
          onPress={pressDelete}
          hitSlop={6}
          accessibilityLabel={armed ? 'Confirm delete' : 'Delete collection'}
          style={[styles.delete, armed && styles.deleteArmed]}
        >
          <TrashIcon color={armed ? colors.text : colors.textMuted} size={17} />
        </Pressable>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  list: {
    flexGrow: 0,
  },
  editToggle: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  editToggleOn: {
    backgroundColor: colors.text,
  },
  jumpRow: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    borderRadius: radii.md,
  },
  jumpRowCurrent: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  pressed: {
    opacity: 0.7,
  },
  jumpName: {
    flex: 1,
    fontSize: 15,
    color: colors.textSecondary,
  },
  jumpNameCurrent: {
    color: colors.text,
    fontWeight: '600',
  },
  jumpValue: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  jumpCount: {
    minWidth: 22,
    textAlign: 'right',
    fontSize: 13,
    color: colors.textMuted,
  },
  row: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: radii.md,
  },
  rowIcon: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
  },
  rowIconPicking: {
    backgroundColor: colors.surfaceActive,
  },
  grip: {
    width: 40,
    height: ROW_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
    paddingVertical: 0,
  },
  delete: {
    width: 38,
    height: 34,
    marginRight: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
  },
  deleteArmed: {
    backgroundColor: colors.danger,
  },
});
