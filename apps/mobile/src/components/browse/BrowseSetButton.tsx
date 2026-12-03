import { memo, useCallback } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import type { CardSet } from '@clodlog/shared';
import { getCardsBySetId } from '../../services/cards';
import { colors } from '../../ui/theme';

interface BrowseSetButtonProps {
  set: CardSet;
}

export const BrowseSetButton = memo(function BrowseSetButton({ set }: BrowseSetButtonProps) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const handlePressIn = useCallback(() => {
    void queryClient.prefetchQuery({
      queryKey: ['cards', { setId: set.id }],
      queryFn: () => getCardsBySetId(set.id),
    });
  }, [queryClient, set.id]);

  const handlePress = useCallback(() => {
    router.push({
      pathname: '/card/search',
      params: { setId: set.id, setName: set.name },
    });
  }, [router, set.id, set.name]);

  return (
    <Pressable
      onPressIn={handlePressIn}
      onPress={handlePress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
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
  pressed: {
    opacity: 0.65,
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
    fontWeight: '600',
    color: colors.text,
  },
  sub: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
});
