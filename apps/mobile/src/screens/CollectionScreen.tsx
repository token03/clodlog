import { useCallback, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CardThumbnail } from '../components/card/CardThumbnail';
import { formatPrice, getLatestPrices, getPrimaryPriceCents } from '../services/prices';
import {
  useCollectionStore,
  type CollectionBucket,
  type SavedCardItem,
} from '../stores/collectionStore';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { colors } from '../ui/theme';

interface CollectionScreenProps {
  bucket: CollectionBucket;
}

export function CollectionScreen({ bucket }: CollectionScreenProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const itemsMap = useCollectionStore((s) => s.items);

  const { data: latestPrices } = useQuery({
    queryKey: ['prices-latest'],
    queryFn: () => getLatestPrices(),
    staleTime: 1000 * 60 * 30,
  });

  const items = useMemo(
    () =>
      Object.values(itemsMap)
        .filter((item) => item.bucket === bucket)
        .sort((a, b) => b.addedAt - a.addedAt),
    [itemsMap, bucket]
  );

  const totalValueCents = useMemo(() => {
    const map = latestPrices?.cards;
    if (!map) return 0;
    let sum = 0;
    for (const item of items) {
      const c = getPrimaryPriceCents(map[item.id]);
      if (c) sum += c;
    }
    return sum;
  }, [items, latestPrices?.cards]);

  const keyExtractor = useCallback((item: SavedCardItem) => item.id, []);

  const handlePressCard = useCallback(
    (id: string, thumb: string) => {
      router.push({
        pathname: '/card/[id]',
        params: { id, thumb },
      });
    },
    [router]
  );

  const renderItem = useCallback<ListRenderItem<SavedCardItem>>(
    ({ item }) => (
      <View style={styles.cell}>
        <CardThumbnail
          cardId={item.id}
          uri={item.imageUri}
          priceCents={getPrimaryPriceCents(latestPrices?.cards[item.id])}
          onPressCard={handlePressCard}
        />
      </View>
    ),
    [handlePressCard, latestPrices?.cards]
  );

  const title = bucket === 'owned' ? 'Owned' : 'Wishlist';
  const bottomPadding = Math.max(insets.bottom + 10, 18) + 74;

  return (
    <View style={styles.root}>
      <AmbientBackdrop />

      <View style={[styles.header, { paddingTop: insets.top + 14 }]}>
        <View style={styles.titleRow}>
          <Text style={styles.title}>{title}</Text>
          {items.length > 0 ? <Text style={styles.count}>{items.length}</Text> : null}
        </View>
        {totalValueCents > 0 ? (
          <Text style={styles.portfolioValue}>{formatPrice(totalValueCents)}</Text>
        ) : null}
      </View>

      {items.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>
            {bucket === 'owned' ? 'No owned cards yet' : 'Your wishlist is empty'}
          </Text>
        </View>
      ) : (
        <FlashList<SavedCardItem>
          data={items}
          numColumns={3}
          keyExtractor={keyExtractor}
          contentContainerStyle={{
            paddingHorizontal: 12,
            paddingTop: 10,
            paddingBottom: bottomPadding,
          }}
          showsVerticalScrollIndicator={false}
          renderItem={renderItem}
        />
      )}

      <LinearGradient
        pointerEvents="none"
        colors={['rgba(6, 7, 11, 0)', 'rgba(6, 7, 11, 0.78)']}
        style={[styles.bottomScrim, { height: bottomPadding }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.text,
  },
  count: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  portfolioValue: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.owned,
    fontVariant: ['tabular-nums'],
  },
  bottomScrim: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 14,
    color: colors.textMuted,
  },
  cell: {
    flex: 1,
    paddingHorizontal: 4,
    marginBottom: 8,
  },
});
