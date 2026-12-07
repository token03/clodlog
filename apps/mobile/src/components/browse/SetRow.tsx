import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import Animated from 'react-native-reanimated';
import type { CardSet } from '@clodlog/shared';
import { colors, fonts } from '../../ui/theme';
import { useSetPress } from './useSetPress';

export const SetRow = memo(function SetRow({ set }: { set: CardSet }) {
  const { style, ...handlers } = useSetPress(set, 0.975);

  return (
    <Pressable {...handlers} accessibilityRole="button" accessibilityLabel={set.name}>
      <Animated.View style={[styles.row, style]}>
        <Image
          style={styles.logo}
          source={{ uri: set.images.logo }}
          contentFit="contain"
          cachePolicy="memory-disk"
          recyclingKey={set.id}
        />
        <View style={styles.meta}>
          <Text numberOfLines={1} style={styles.name}>
            {set.name}
          </Text>
          <Text style={styles.sub}>
            {set.total} · {set.releaseDate.slice(0, 4)}
          </Text>
        </View>
      </Animated.View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    gap: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
  },
  logo: {
    width: 72,
    height: 34,
  },
  meta: {
    flex: 1,
  },
  name: {
    fontSize: 15,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  sub: {
    fontFamily: fonts.regular,
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
  },
});
