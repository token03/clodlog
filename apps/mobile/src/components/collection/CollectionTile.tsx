import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Pressable } from 'react-native-gesture-handler';
import { cardThumbUri } from '../../services/cards';
import { formatPrice } from '../../services/prices';
import type { Collection, SaveableCard } from '../../stores/collectionStore';
import { CheckIcon, MoreIcon, PlusIcon } from '../../ui/Icons';
import { GlassPanel } from '../../ui/LiquidGlass';
import { colors, fonts, radii } from '../../ui/theme';
import { CollectionIcon, DEFAULT_ICON_COLORS } from './CollectionIcon';

export const COLLECTION_GRID_GAP = 10;
export const COLLECTION_TILE_HEIGHT = 112;

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(255, 255, 255, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export interface CollectionTileProps {
  collection: Collection;
  cardsById: Record<string, SaveableCard>;
  valueCents?: number;
  active?: boolean;
  /** Shown in pick mode instead of the vertical settings dots */
  checkState?: 'none' | 'some' | 'all';
  onPress: () => void;
  onEdit?: () => void;
}

/** Shared color-tinted glass tile used by both the Collections sheet and Lists picker */
export function CollectionTile({
  collection,
  cardsById,
  valueCents = 0,
  active = false,
  checkState,
  onPress,
  onEdit,
}: CollectionTileProps) {
  const count = collection.cardIds.length;
  const accent = collection.color ?? DEFAULT_ICON_COLORS[collection.icon];

  const previewUris = useMemo(() => {
    const uris: string[] = [];
    for (let i = collection.cardIds.length - 1; i >= 0 && uris.length < 3; i -= 1) {
      const card = cardsById[collection.cardIds[i]!];
      if (card) uris.push(cardThumbUri(card));
    }
    return uris;
  }, [cardsById, collection.cardIds]);

  const highlighted = active || checkState === 'all';

  return (
    <Pressable
      onPress={onPress}
      accessibilityState={
        checkState
          ? { checked: checkState === 'all' ? true : checkState === 'some' ? 'mixed' : false }
          : { selected: active }
      }
      style={({ pressed }) => [styles.fill, pressed && styles.pressed]}
    >
      <GlassPanel
        radius={radii.lg}
        active={highlighted}
        style={styles.fill}
        contentStyle={[
          styles.tile,
          { backgroundColor: hexToRgba(accent, highlighted ? 0.18 : 0.08) },
        ]}
      >
        <View style={styles.top}>
          <CollectionIcon name={collection.icon} color={collection.color} size={19} />
          {previewUris.length > 0 ? <MiniCardFan uris={previewUris} /> : null}
        </View>

        <Text numberOfLines={1} style={[styles.name, highlighted && styles.nameActive]}>
          {collection.name}
        </Text>

        <View style={styles.footer}>
          <View style={styles.meta}>
            <Text style={styles.count}>{count}</Text>
            {valueCents > 0 ? (
              <Text numberOfLines={1} style={styles.value}>
                · {formatPrice(valueCents)}
              </Text>
            ) : null}
          </View>

          {checkState ? (
            <View
              style={[
                styles.checkPill,
                checkState === 'all' && styles.checkPillOn,
                checkState === 'some' && styles.checkPillSome,
              ]}
            >
              {checkState === 'all' ? <CheckIcon color={colors.bg} size={11} /> : null}
              {checkState === 'some' ? <View style={styles.partialDot} /> : null}
            </View>
          ) : onEdit ? (
            <Pressable
              onPress={onEdit}
              hitSlop={10}
              accessibilityLabel={`Edit ${collection.name}`}
              style={styles.moreBtn}
            >
              <MoreIcon color={colors.textSecondary} size={15} />
            </Pressable>
          ) : null}
        </View>
      </GlassPanel>
    </Pressable>
  );
}

export function NewCollectionTile({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.fill, pressed && styles.pressed]}>
      <GlassPanel radius={radii.lg} style={styles.fill} contentStyle={[styles.tile, styles.newTile]}>
        <PlusIcon color={colors.textSecondary} size={19} />
        <Text style={styles.newLabel}>New list</Text>
      </GlassPanel>
    </Pressable>
  );
}

const FAN_ROTATIONS = ['-8deg', '0deg', '8deg'] as const;

function MiniCardFan({ uris }: { uris: string[] }) {
  return (
    <View style={styles.fan}>
      {uris.map((uri, idx) => {
        const offset = uris.length === 1 ? 1 : idx;
        const rotate = FAN_ROTATIONS[offset] ?? '0deg';
        return (
          <Image
            key={`${uri}-${idx}`}
            source={uri}
            contentFit="cover"
            cachePolicy="memory-disk"
            style={[
              styles.fanCard,
              {
                marginLeft: idx === 0 ? 0 : -11,
                transform: [{ rotate }],
                zIndex: idx,
              },
            ]}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  pressed: {
    opacity: 0.72,
  },
  tile: {
    flex: 1,
    padding: 13,
    justifyContent: 'space-between',
    gap: 6,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 32,
  },
  fan: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 2,
  },
  fanCard: {
    width: 22,
    height: 31,
    borderRadius: 3,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    backgroundColor: '#111622',
  },
  name: {
    fontSize: 14.5,
    fontFamily: fonts.semibold,
    color: colors.textSecondary,
  },
  nameActive: {
    color: colors.text,
    fontFamily: fonts.bold,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  meta: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  count: {
    fontFamily: fonts.regular,
    fontSize: 12,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  value: {
    flex: 1,
    fontSize: 12,
    fontFamily: fonts.semibold,
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  moreBtn: {
    width: 22,
    height: 22,
    marginRight: -4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkPill: {
    width: 18,
    height: 18,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.26)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkPillOn: {
    backgroundColor: colors.text,
    borderColor: colors.text,
  },
  checkPillSome: {
    borderColor: colors.textSecondary,
  },
  partialDot: {
    width: 6,
    height: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.textSecondary,
  },
  newTile: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  newLabel: {
    fontSize: 13.5,
    fontFamily: fonts.semibold,
    color: colors.textSecondary,
  },
});
