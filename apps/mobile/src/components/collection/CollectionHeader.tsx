import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';
import { formatPrice } from '../../services/prices';
import type { Collection } from '../../stores/collectionStore';
import { BinderIcon, GridIcon, ListIcon, PlusIcon } from '../../ui/Icons';
import { LiquidGlass } from '../../ui/LiquidGlass';
import { colors, radii } from '../../ui/theme';
import { KindIcon } from './KindIcon';

const RAIL_HEIGHT = 28;
const CONTROL_SIZE = 44;
const ROW_GAP = 4;
export const HEADER_HEIGHT = RAIL_HEIGHT + ROW_GAP + CONTROL_SIZE;
/** Distance between neighbouring titles as a share of the rail, leaving both neighbours in view */
const STEP_RATIO = 0.4;
const TITLE_GAP = 14;
const TOTAL_DRIFT = 36;

export interface CollectionTotals {
  valueCents: number;
  count: number;
}

interface CollectionHeaderProps {
  collections: Collection[];
  totals: Record<string, CollectionTotals>;
  /** Fractional index of the visible collection, tracking the pager */
  position: SharedValue<number>;
  currentIndex: number;
  onSelect: (index: number) => void;
  onOpenList: () => void;
  onCreate: () => void;
  onToggleView: () => void;
}

/**
 * A rail of collection titles that slides with the pager, previous and next in view on
 * either side, above the current collection's total. The list button opens every
 * collection at once; the other flips grid and binder.
 */
export function CollectionHeader({
  collections,
  totals,
  position,
  currentIndex,
  onSelect,
  onOpenList,
  onCreate,
  onToggleView,
}: CollectionHeaderProps) {
  const [railWidth, setRailWidth] = useState(0);
  const step = railWidth * STEP_RATIO;
  const titleWidth = step - TITLE_GAP;
  const current = collections[currentIndex]!;

  const trackStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -position.value * step }],
  }));

  return (
    <View style={styles.header}>
      <View style={styles.rail} onLayout={(e) => setRailWidth(e.nativeEvent.layout.width)}>
        {railWidth > 0 ? (
          <Animated.View style={[StyleSheet.absoluteFill, trackStyle]}>
            {collections.map((collection, index) => (
              <RailItem
                key={collection.id}
                index={index}
                left={railWidth / 2 - titleWidth / 2 + index * step}
                width={titleWidth}
                position={position}
              >
                <Pressable
                  onPress={() => (index === currentIndex ? onOpenList() : onSelect(index))}
                  hitSlop={10}
                  accessibilityLabel={collection.name}
                  style={styles.title}
                >
                  <KindIcon kind={collection.kind} size={12} />
                  <Text numberOfLines={1} style={styles.name}>
                    {collection.name}
                  </Text>
                </Pressable>
              </RailItem>
            ))}
            <RailItem
              index={collections.length}
              left={railWidth / 2 - titleWidth / 2 + collections.length * step}
              width={titleWidth}
              position={position}
            >
              <Pressable onPress={onCreate} hitSlop={10} accessibilityLabel="New collection">
                <PlusIcon color={colors.textSecondary} size={18} />
              </Pressable>
            </RailItem>
          </Animated.View>
        ) : null}
      </View>

      <View style={styles.controls}>
        <Pressable onPress={onOpenList} hitSlop={6} accessibilityLabel="All collections">
          <LiquidGlass interactive radius={radii.pill} contentStyle={styles.control}>
            <ListIcon color={colors.text} size={18} />
          </LiquidGlass>
        </Pressable>

        <View pointerEvents="none" style={styles.totals}>
          {collections.map((collection, index) => (
            <TotalItem
              key={collection.id}
              index={index}
              totals={totals[collection.id]}
              position={position}
            />
          ))}
        </View>

        <Pressable
          onPress={onToggleView}
          hitSlop={6}
          accessibilityLabel={current.view === 'grid' ? 'Binder view' : 'Grid view'}
        >
          <LiquidGlass interactive radius={radii.pill} contentStyle={styles.control}>
            {current.view === 'grid' ? (
              <BinderIcon color={colors.text} size={18} />
            ) : (
              <GridIcon color={colors.text} size={18} />
            )}
          </LiquidGlass>
        </Pressable>
      </View>
    </View>
  );
}

function RailItem({
  index,
  left,
  width,
  position,
  children,
}: {
  index: number;
  left: number;
  width: number;
  position: SharedValue<number>;
  children: ReactNode;
}) {
  const style = useAnimatedStyle(() => {
    const distance = Math.abs(index - position.value);
    return {
      opacity: interpolate(distance, [0, 1, 1.8], [1, 0.4, 0], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(distance, [0, 1], [1, 0.88], Extrapolation.CLAMP) }],
    };
  });

  return (
    <Animated.View style={[styles.railItem, { left, width }, style]} pointerEvents="box-none">
      {children}
    </Animated.View>
  );
}

function TotalItem({
  index,
  totals,
  position,
}: {
  index: number;
  totals?: CollectionTotals;
  position: SharedValue<number>;
}) {
  const valueCents = totals?.valueCents ?? 0;
  const count = totals?.count ?? 0;

  const style = useAnimatedStyle(() => {
    const offset = index - position.value;
    return {
      opacity: interpolate(Math.abs(offset), [0, 0.5], [1, 0], Extrapolation.CLAMP),
      transform: [{ translateX: offset * TOTAL_DRIFT }],
    };
  });

  return (
    <Animated.View style={[styles.total, style]}>
      <View style={styles.totalRow}>
        <Text numberOfLines={1} style={styles.value}>
          {valueCents > 0 ? formatPrice(valueCents) : count}
        </Text>
        {valueCents > 0 ? <Text style={styles.count}>{count}</Text> : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  header: {
    height: HEADER_HEIGHT,
    gap: ROW_GAP,
  },
  rail: {
    height: RAIL_HEIGHT,
    overflow: 'hidden',
  },
  railItem: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  name: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  controls: {
    height: CONTROL_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
  },
  control: {
    width: CONTROL_SIZE,
    height: CONTROL_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  totals: {
    flex: 1,
    alignSelf: 'stretch',
  },
  total: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  value: {
    flexShrink: 1,
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.text,
    textShadowColor: 'rgba(0, 0, 0, 0.35)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 8,
  },
  count: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textMuted,
  },
});
