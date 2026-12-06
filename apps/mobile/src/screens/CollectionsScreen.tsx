import { memo, useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  runOnJS,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { CardGrid } from '../components/card/CardGrid';
import { cardThumbUri } from '../services/cards';
import { CollectionHeader, HEADER_HEIGHT } from '../components/collection/CollectionHeader';
import { CollectionsSheet, type CollectionTotals } from '../components/collection/CollectionsSheet';
import { CollectionIcon } from '../components/collection/CollectionIcon';
import { useSaveActions } from '../components/collection/useSaveActions';
import { useSelection, useSelectionActions } from '../components/selection/CardSelection';
import { formatPrice, getPrimaryPriceCents, latestPricesQuery } from '../services/prices';
import { useCollectionStore, type Collection, type SaveableCard } from '../stores/collectionStore';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { EdgeFeathers } from '../ui/EdgeFeathers';
import { hapticSelect } from '../ui/haptics';
import { usePresentSheet } from '../ui/SheetHost';
import { tabBarInset, useTabBarVisibility } from '../ui/TabBarVisibilityContext';
import type { ScrollBarHandlers } from '../ui/useScrollBarVisibility';
import { colors } from '../ui/theme';

const collectionKey = (collection: Collection) => collection.id;

/** Every collection side by side: swipe between them under a slim title rail */
export function CollectionsScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { hideProgress, scrollY, isHidden, scrollHandlers, show, pin } = useTabBarVisibility();
  const { data: latestPrices } = useQuery(latestPricesQuery);
  const collections = useCollectionStore((s) => s.collections);
  const cardsById = useCollectionStore((s) => s.cards);
  const presentSheet = usePresentSheet();
  const selecting = useSelection((s) => s.active);
  const clearSelection = useSelection((s) => s.clear);

  const pagerRef = useAnimatedRef<Animated.FlatList<Collection>>();
  const position = useSharedValue(0);
  const [index, setIndex] = useState(0);
  const [pageHeight, setPageHeight] = useState(0);
  const [focusId, setFocusId] = useState<string | null>(null);
  const currentIndex = Math.min(index, collections.length - 1);
  const current = collections[currentIndex]!;

  const totals = useMemo(() => {
    const prices = latestPrices?.cards;
    return Object.fromEntries(
      collections.map((collection): [string, CollectionTotals] => [
        collection.id,
        {
          count: collection.cardIds.length,
          valueCents: prices
            ? collection.cardIds.reduce(
                (sum, id) => sum + (getPrimaryPriceCents(prices[id]) ?? 0),
                0
              )
            : 0,
        },
      ])
    );
  }, [collections, latestPrices?.cards]);

  const settle = useCallback(
    (target: number) => {
      if (target === index) return;
      hapticSelect();
      clearSelection();
      setIndex(target);
      show();
    },
    [clearSelection, index, show]
  );

  const goTo = useCallback(
    (target: number) => {
      pagerRef.current?.scrollToOffset({ offset: target * width, animated: true });
      settle(target);
    },
    [pagerRef, settle, width]
  );

  useEffect(() => {
    if (!focusId) return;
    const target = collections.findIndex((collection) => collection.id === focusId);
    if (target < 0) return;
    const frame = requestAnimationFrame(() => {
      setFocusId(null);
      goTo(target);
    });
    return () => cancelAnimationFrame(frame);
  }, [collections, focusId, goTo]);

  useEffect(() => {
    if (index > collections.length - 1) goTo(collections.length - 1);
  }, [collections.length, goTo, index]);

  useFocusEffect(useCallback(() => clearSelection, [clearSelection]));

  useEffect(() => {
    pin(selecting ? 'visible' : null);
  }, [pin, selecting]);

  const onPagerScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      position.value = e.contentOffset.x / width;
    },
    onMomentumEnd: (e) => {
      runOnJS(settle)(Math.round(e.contentOffset.x / width));
    },
  });

  const resolveSelected = useCallback(
    (ids: ReadonlySet<string>) => [...ids].flatMap((id) => cardsById[id] ?? []),
    [cardsById]
  );
  useSelectionActions(useSaveActions(resolveSelected));

  const openList = () =>
    presentSheet((close) => (
      <CollectionsSheet
        currentId={current.id}
        totals={totals}
        onSelect={(id) => {
          close();
          setFocusId(id);
        }}
        onCreated={setFocusId}
        onClose={close}
      />
    ));

  const barTop = insets.top + 8;
  const contentTop = barTop + HEADER_HEIGHT + 14;
  const dockInset = tabBarInset(insets.bottom);
  const bottomPadding = dockInset + 74;

  const barStyle = useAnimatedStyle(() => ({
    opacity: 1 - hideProgress.value,
    transform: [{ translateY: -hideProgress.value * contentTop }],
  }));

  const renderPage = useCallback(
    ({ item }: { item: Collection }) => (
      <CollectionPage
        collection={item}
        cardsById={cardsById}
        totals={totals[item.id]!}
        pricesByCard={latestPrices?.cards}
        scrollHandlers={scrollHandlers}
        width={width}
        height={pageHeight}
        contentTop={contentTop}
        bottomPadding={bottomPadding}
      />
    ),
    [bottomPadding, cardsById, contentTop, latestPrices?.cards, pageHeight, scrollHandlers, totals, width]
  );

  return (
    <View style={styles.root}>
      <AmbientBackdrop scrollY={scrollY} />

      <Animated.FlatList
        ref={pagerRef}
        data={collections}
        keyExtractor={collectionKey}
        renderItem={renderPage}
        horizontal
        pagingEnabled
        removeClippedSubviews={false}
        scrollEnabled={!selecting}
        showsHorizontalScrollIndicator={false}
        overScrollMode="never"
        onLayout={(e) => setPageHeight(e.nativeEvent.layout.height)}
        onScroll={onPagerScroll}
        scrollEventThrottle={16}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        initialNumToRender={1}
        maxToRenderPerBatch={2}
        windowSize={5}
      />

      <EdgeFeathers
        topHeight={contentTop}
        bottomHeight={bottomPadding}
        hideProgress={hideProgress}
      />

      <Animated.View
        pointerEvents={isHidden ? 'none' : 'box-none'}
        style={[styles.bar, { top: barTop }, barStyle]}
      >
        <CollectionHeader
          collections={collections}
          position={position}
          currentIndex={currentIndex}
          onSelect={goTo}
          onOpenList={openList}
        />
      </Animated.View>
    </View>
  );
}

interface CollectionPageProps {
  collection: Collection;
  cardsById: Record<string, SaveableCard>;
  totals: CollectionTotals;
  pricesByCard?: Record<string, Record<string, number>>;
  scrollHandlers: ScrollBarHandlers;
  width: number;
  height: number;
  contentTop: number;
  bottomPadding: number;
}

const CollectionPage = memo(function CollectionPage({
  collection,
  cardsById,
  totals,
  pricesByCard,
  scrollHandlers,
  width,
  height,
  contentTop,
  bottomPadding,
}: CollectionPageProps) {
  const newestFirst = useMemo(
    () => collection.cardIds.flatMap((id) => cardsById[id] ?? []).reverse(),
    [cardsById, collection.cardIds]
  );

  if (newestFirst.length === 0) {
    return (
      <View style={[styles.empty, { width, height }]}>
        <CollectionIcon name={collection.icon} size={30} color="rgba(255, 255, 255, 0.14)" />
      </View>
    );
  }

  return (
    <View style={{ width, height }}>
      <CardGrid
        cards={newestFirst}
        getThumbUri={cardThumbUri}
        pricesByCard={pricesByCard}
        scrollHandlers={scrollHandlers}
        header={<Summary totals={totals} />}
        showSaved={false}
        contentContainerStyle={{
          paddingHorizontal: 12,
          paddingTop: contentTop,
          paddingBottom: bottomPadding,
        }}
      />
    </View>
  );
});

function Summary({ totals }: { totals: CollectionTotals }): ReactElement {
  return (
    <View style={styles.summary}>
      <Text style={styles.value}>
        {totals.valueCents > 0 ? formatPrice(totals.valueCents) : totals.count}
      </Text>
      {totals.valueCents > 0 ? <Text style={styles.count}>{totals.count}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  bar: {
    position: 'absolute',
    left: 14,
    right: 14,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    paddingHorizontal: 6,
    paddingBottom: 14,
  },
  value: {
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: -0.5,
    color: colors.text,
  },
  count: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textMuted,
  },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 60,
  },
});
