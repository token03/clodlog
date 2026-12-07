import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import {
  parseCardSort,
  type CardSort,
  type SortDirection,
  type SortKey,
} from '../../stores/preferencesStore';
import { hapticSelect } from '../../ui/haptics';
import { ArrowIcon } from '../../ui/Icons';
import { colors, fonts, radii } from '../../ui/theme';

const SORT_KEYS: readonly { key: SortKey; glyph: string; name: string; first: SortDirection }[] = [
  { key: 'price', glyph: '$', name: 'Price', first: 'desc' },
  { key: 'rarity', glyph: '✦', name: 'Rarity', first: 'desc' },
  { key: 'number', glyph: '#', name: 'Number', first: 'asc' },
  { key: 'name', glyph: 'Aa', name: 'Name', first: 'asc' },
];

const DIRECTION_NAMES: Record<SortKey, Record<SortDirection, string>> = {
  price: { desc: 'Highest price', asc: 'Lowest price' },
  rarity: { desc: 'Rarest first', asc: 'Commonest first' },
  number: { asc: 'Set order', desc: 'Reverse set order' },
  name: { asc: 'A–Z', desc: 'Z–A' },
};

/** A sort in words, with no sort read as search relevance */
export function describeSort(sort: CardSort | null): string {
  if (!sort) return 'Best match';
  const { key, direction } = parseCardSort(sort);
  return DIRECTION_NAMES[key][direction];
}

type SortBarProps = { style?: StyleProp<ViewStyle> } & (
  | { clearable?: false; value: CardSort; onChange: (sort: CardSort) => void }
  | { clearable: true; value: CardSort | null; onChange: (sort: CardSort | null) => void }
);

const SLIDE_SPRING = { damping: 20, stiffness: 260, mass: 0.7 };
const INSET = 4;

/**
 * Sort attributes laid out to fill a capsule. Tapping one sorts by it; tapping it again flips its
 * arrow between ascending and descending. A clearable bar returns to no sort on a third tap.
 */
export function SortBar(props: SortBarProps) {
  const { value, style } = props;
  const { key: activeKey, direction } = value
    ? parseCardSort(value)
    : { key: null, direction: 'desc' as const };
  const activeIndex = SORT_KEYS.findIndex((option) => option.key === activeKey);
  const [segmentWidth, setSegmentWidth] = useState(0);
  const slot = useSharedValue(activeIndex);
  const flip = useSharedValue(direction === 'asc' ? 0 : 1);

  useEffect(() => {
    if (activeIndex >= 0) slot.value = withSpring(activeIndex, SLIDE_SPRING);
  }, [activeIndex, slot]);

  useEffect(() => {
    flip.value = withSpring(direction === 'asc' ? 0 : 1, SLIDE_SPRING);
  }, [direction, flip]);

  const highlightStyle = useAnimatedStyle(() => ({
    width: segmentWidth,
    transform: [{ translateX: slot.value * segmentWidth }],
  }));

  const arrowStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${flip.value * 180}deg` }],
  }));

  const pick = (key: SortKey, first: SortDirection) => {
    hapticSelect();
    if (key !== activeKey) props.onChange(`${key}-${first}`);
    else if (props.clearable && direction !== first) props.onChange(null);
    else props.onChange(`${key}-${direction === 'asc' ? 'desc' : 'asc'}`);
  };

  return (
    <View
      style={[styles.row, style]}
      onLayout={(e) => setSegmentWidth((e.nativeEvent.layout.width - INSET * 2) / SORT_KEYS.length)}
    >
      <Animated.View
        pointerEvents="none"
        style={[styles.highlight, activeIndex < 0 && styles.hidden, highlightStyle]}
      />
      {SORT_KEYS.map(({ key, glyph, name, first }) => {
        const active = key === activeKey;
        return (
          <Pressable
            key={key}
            onPress={() => pick(key, first)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={
              active
                ? `${name}, ${direction === 'asc' ? 'ascending' : 'descending'}`
                : `Sort by ${name}`
            }
            style={styles.segment}
          >
            <Text style={[styles.glyph, active && styles.glyphActive]}>{glyph}</Text>
            <Animated.View style={[styles.arrow, !active && styles.hidden, arrowStyle]}>
              <ArrowIcon color={colors.text} size={12} />
            </Animated.View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    padding: INSET,
  },
  highlight: {
    position: 'absolute',
    top: INSET,
    bottom: INSET,
    left: INSET,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  segment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  glyph: {
    fontSize: 15,
    fontFamily: fonts.semibold,
    color: colors.textMuted,
  },
  glyphActive: {
    color: colors.text,
  },
  arrow: {
    width: 12,
    height: 12,
  },
  hidden: {
    opacity: 0,
  },
});
