import { memo, useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import type { SetSeries } from '../../services/sets';
import { ChevronIcon } from '../../ui/Icons';
import { colors, fonts } from '../../ui/theme';
import { SetRow } from './SetRow';

const CHEVRON_SPRING = { damping: 20, stiffness: 320, mass: 0.55 };

function EraChevron({ open }: { open: boolean }) {
  const rotation = useSharedValue(open ? 90 : 0);

  useEffect(() => {
    rotation.value = withSpring(open ? 90 : 0, CHEVRON_SPRING);
  }, [open, rotation]);

  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }));

  return (
    <Animated.View style={style}>
      <ChevronIcon direction="right" color={open ? colors.text : colors.textMuted} size={16} />
    </Animated.View>
  );
}

export const EraSection = memo(function EraSection({
  series,
  open,
  onToggle,
}: {
  series: SetSeries;
  open: boolean;
  onToggle: (title: string, open: boolean) => void;
}) {
  return (
    <View style={styles.block}>
      <Pressable
        onPress={() => onToggle(series.title, !open)}
        style={({ pressed }) => [styles.header, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Text style={styles.title}>{series.title}</Text>
        <View style={styles.headerRight}>
          <Text style={styles.count}>{series.sets.length}</Text>
          <EraChevron open={open} />
        </View>
      </Pressable>

      {open ? (
        <Animated.View entering={FadeIn.duration(170)} style={styles.body}>
          {series.sets.map((set) => (
            <SetRow key={set.id} set={set} />
          ))}
        </Animated.View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  block: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 54,
    paddingVertical: 14,
  },
  pressed: {
    opacity: 0.7,
  },
  title: {
    flex: 1,
    fontSize: 16,
    fontFamily: fonts.bold,
    letterSpacing: -0.25,
    color: colors.text,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  count: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: colors.textMuted,
  },
  body: {
    paddingBottom: 6,
  },
});
