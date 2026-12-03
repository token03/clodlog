import { memo, useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Pressable } from 'react-native-gesture-handler';
import { useQueryClient } from '@tanstack/react-query';
import { getCardDetail } from '../../services/cards';
import { formatPrice } from '../../services/prices';
import { radii } from '../../ui/theme';

interface CardThumbnailProps {
  cardId: string;
  uri: string;
  priceCents?: number | null;
  onPressCard?: (cardId: string, uri: string) => void;
}

export const CardThumbnail = memo(function CardThumbnail({
  cardId,
  uri,
  priceCents,
  onPressCard,
}: CardThumbnailProps) {
  const queryClient = useQueryClient();

  const handlePressIn = useCallback(() => {
    void queryClient.prefetchQuery({
      queryKey: ['card', cardId],
      queryFn: () => getCardDetail(cardId),
    });
  }, [cardId, queryClient]);

  const handlePress = useCallback(() => {
    onPressCard?.(cardId, uri);
  }, [cardId, uri, onPressCard]);

  const priceLabel = formatPrice(priceCents, true);

  return (
    <Pressable
      onPressIn={handlePressIn}
      onPress={handlePress}
      hitSlop={6}
      style={({ pressed }) => [styles.pressable, pressed && styles.pressed]}
    >
      <View style={styles.wrapper}>
        <Image
          style={styles.image}
          source={uri}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={140}
          recyclingKey={cardId}
        />
        {priceLabel ? (
          <View pointerEvents="none" style={styles.priceBadge}>
            <Text style={styles.priceText}>{priceLabel}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  pressable: {
    width: '100%',
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.97 }],
  },
  wrapper: {
    width: '100%',
    aspectRatio: 733 / 1024,
    borderRadius: radii.sm,
    overflow: 'hidden',
    backgroundColor: '#111622',
  },
  image: {
    flex: 1,
    width: '100%',
  },
  priceBadge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(22, 27, 40, 0.52)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  priceText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: 'rgba(248, 250, 252, 0.96)',
    fontVariant: ['tabular-nums'],
    textShadowColor: 'rgba(6, 8, 14, 0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
});
