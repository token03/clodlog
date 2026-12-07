import { memo } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { Image } from 'expo-image';
import Animated from 'react-native-reanimated';
import type { CardSet } from '@clodlog/shared';
import { colors, fonts, radii } from '../../ui/theme';
import { useSetPress } from './useSetPress';

export const SET_TILE_WIDTH = 118;

export const SetTile = memo(function SetTile({ set }: { set: CardSet }) {
  const { style, ...handlers } = useSetPress(set, 0.96);

  return (
    <Pressable {...handlers} accessibilityRole="button" accessibilityLabel={set.name}>
      <Animated.View style={[styles.chip, style]}>
        <Image
          source={{ uri: set.images.logo }}
          style={styles.logo}
          contentFit="contain"
          cachePolicy="memory-disk"
          recyclingKey={set.id}
        />
        <Text numberOfLines={1} style={styles.name}>
          {set.name}
        </Text>
      </Animated.View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  chip: {
    width: SET_TILE_WIDTH,
    padding: 10,
    borderRadius: radii.md,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
    alignItems: 'center',
    gap: 6,
  },
  logo: {
    width: 84,
    height: 30,
  },
  name: {
    fontSize: 12,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
});
