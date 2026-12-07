import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type AccessibilityState } from 'react-native';
import { Pressable } from 'react-native-gesture-handler';
import { groupThousands } from '../../services/text';
import type { Collection } from '../../stores/collectionStore';
import { CheckIcon, PlusIcon } from '../../ui/Icons';
import { colors, fonts, radii } from '../../ui/theme';
import { CollectionIcon, DEFAULT_ICON_COLORS, hexToRgba } from './CollectionIcon';

export const COLLECTION_ROW_HEIGHT = 54;

/** One collection as a flat row on the sheet's glass: tinted icon, name, card count, then `trailing` */
export function CollectionRow({
  collection,
  current = false,
  accessibilityState,
  onPress,
  trailing,
}: {
  collection: Collection;
  current?: boolean;
  accessibilityState?: AccessibilityState;
  onPress: () => void;
  trailing?: ReactNode;
}) {
  const accent = collection.color ?? DEFAULT_ICON_COLORS[collection.icon];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={collection.name}
      accessibilityState={accessibilityState ?? { selected: current }}
      style={({ pressed }) => [styles.row, current && styles.current, pressed && styles.pressed]}
    >
      <View style={[styles.badge, { backgroundColor: hexToRgba(accent, 0.16) }]}>
        <CollectionIcon name={collection.icon} color={collection.color} size={17} />
      </View>
      <Text numberOfLines={1} style={[styles.name, current && styles.nameCurrent]}>
        {collection.name}
      </Text>
      <Text style={styles.count}>{groupThousands(String(collection.cardIds.length))}</Text>
      {trailing}
    </Pressable>
  );
}

export function NewCollectionRow({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={[styles.badge, styles.newBadge]}>
        <PlusIcon color={colors.textSecondary} size={17} />
      </View>
      <Text style={styles.newLabel}>New list</Text>
    </Pressable>
  );
}

/** Whether a collection holds all, some or none of the cards being saved */
export function CollectionCheck({ state }: { state: 'none' | 'some' | 'all' }) {
  return (
    <View
      style={[
        styles.check,
        state === 'all' && styles.checkOn,
        state === 'some' && styles.checkSome,
      ]}
    >
      {state === 'all' ? <CheckIcon color={colors.bg} size={12} /> : null}
      {state === 'some' ? <View style={styles.partialDot} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    height: COLLECTION_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 8,
    paddingRight: 4,
    borderRadius: radii.md,
  },
  current: {
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
  },
  pressed: {
    opacity: 0.6,
  },
  badge: {
    width: 34,
    height: 34,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newBadge: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.glassBorder,
  },
  name: {
    flex: 1,
    fontSize: 15,
    fontFamily: fonts.semibold,
    color: colors.textSecondary,
  },
  nameCurrent: {
    fontFamily: fonts.bold,
    color: colors.text,
  },
  count: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  newLabel: {
    flex: 1,
    fontSize: 15,
    fontFamily: fonts.semibold,
    color: colors.textSecondary,
  },
  check: {
    width: 22,
    height: 22,
    marginHorizontal: 8,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.26)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: {
    backgroundColor: colors.text,
    borderColor: colors.text,
  },
  checkSome: {
    borderColor: colors.textSecondary,
  },
  partialDot: {
    width: 7,
    height: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.textSecondary,
  },
});
