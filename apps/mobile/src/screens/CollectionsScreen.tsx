import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PagerView, { type PagerViewOnPageScrollEvent } from 'react-native-pager-view';
import Animated, { useAnimatedStyle, useEvent, useSharedValue } from 'react-native-reanimated';
import { CardGrid } from '../components/card/CardGrid';
import { cardThumbUri } from '../services/cards';
import { CollectionHeader, HEADER_HEIGHT } from '../components/collection/CollectionHeader';
import { CollectionsSheet } from '../components/collection/CollectionsSheet';
import { CollectionIcon } from '../components/collection/CollectionIcon';
import { useSaveActions } from '../components/collection/useSaveActions';
import { useSelection, useSelectionActions } from '../components/selection/CardSelection';
import { useTabAction } from '../components/tab/TabActions';
import { formatPrice, getPrimaryPriceCents, latestPricesQuery } from '../services/prices';
import { useCollectionStore, type Collection, type SaveableCard } from '../stores/collectionStore';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { EdgeFeathers } from '../ui/EdgeFeathers';
import { hapticSelect } from '../ui/haptics';
import { usePresentSheet } from '../ui/SheetHost';
import { tabBarInset, useTabBarVisibility } from '../ui/TabBarVisibilityContext';
import type { ScrollBarHandlers } from '../ui/useScrollBarVisibility';
import { colors, fonts } from '../ui/theme';

/** Pages this far from the one being swiped to keep their grids, reached one ring per idle frame */
const LIVE_PAGE_RADIUS = 2;

const AnimatedPagerView = Animated.createAnimatedComponent(PagerView);

interface CollectionTotals {
  valueCents: number;
  count: number;
}

/** Every collection side by side: swipe between them under a slim title rail */
export function CollectionsScreen() {
  const insets = useSafeAreaInsets();
  const { hideProgress, scrollY, isHidden, scrollHandlers, show, pin } = useTabBarVisibility();
  const { data: latestPrices } = useQuery(latestPricesQuery);
  const collections = useCollectionStore((s) => s.collections);
  const cardsById = useCollectionStore((s) => s.cards);
  const presentSheet = usePresentSheet();
  const selecting = useSelection((s) => s.active);
  const clearSelection = useSelection((s) => s.clear);

  const pagerRef = useRef<PagerView>(null);
  const position = useSharedValue(0);
  const selectedPage = useRef(0);
  const [index, setIndex] = useState(0);
  const [liveCenter, setLiveCenter] = useState(0);
  const [liveRadius, setLiveRadius] = useState(0);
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
      selectedPage.current = target;
      setLiveCenter(target);
      pagerRef.current?.setPage(target);
      settle(target);
    },
    [settle]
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

  useEffect(() => {
    if (liveRadius >= LIVE_PAGE_RADIUS) return;
    const idle = requestIdleCallback(() => setLiveRadius((radius) => radius + 1));
    return () => cancelIdleCallback(idle);
  }, [liveRadius]);

  const onPageScroll = useEvent<PagerViewOnPageScrollEvent>(
    (e) => {
      'worklet';
      position.value = e.position + e.offset;
    },
    ['onPageScroll']
  );

  const resolveSelected = useCallback(
    (ids: ReadonlySet<string>) => [...ids].flatMap((id) => cardsById[id] ?? []),
    [cardsById]
  );
  useSelectionActions(useSaveActions(resolveSelected), current.cardIds);

  const openList = useCallback(
    () =>
      presentSheet((close) => (
        <CollectionsSheet
          currentId={current.id}
          onSelect={(id) => {
            close();
            setFocusId(id);
          }}
          onCreated={setFocusId}
          onClose={close}
        />
      )),
    [current.id, presentSheet]
  );
  useTabAction(openList);

  const barTop = insets.top + 8;
  const contentTop = barTop + HEADER_HEIGHT + 14;
  const dockInset = tabBarInset(insets.bottom);
  const bottomPadding = dockInset + 74;

  const barStyle = useAnimatedStyle(() => ({
    opacity: 1 - hideProgress.value,
    transform: [{ translateY: -hideProgress.value * contentTop }],
  }));

  return (
    <View style={styles.root}>
      <AmbientBackdrop scrollY={scrollY} />

      <AnimatedPagerView
        ref={pagerRef}
        style={styles.pager}
        scrollEnabled={!selecting}
        offscreenPageLimit={LIVE_PAGE_RADIUS}
        onPageScroll={onPageScroll}
        onPageSelected={(e) => {
          selectedPage.current = e.nativeEvent.position;
          setLiveCenter(e.nativeEvent.position);
        }}
        onPageScrollStateChanged={(e) => {
          if (e.nativeEvent.pageScrollState === 'idle') settle(selectedPage.current);
        }}
      >
        {collections.map((collection, pageIndex) => (
          <View key={collection.id} style={styles.page}>
            <CollectionPage
              collection={collection}
              live={Math.abs(pageIndex - liveCenter) <= liveRadius}
              cardsById={cardsById}
              totals={totals[collection.id]!}
              pricesByCard={latestPrices?.cards}
              scrollHandlers={scrollHandlers}
              contentTop={contentTop}
              bottomPadding={bottomPadding}
            />
          </View>
        ))}
      </AnimatedPagerView>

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
  /** Off-screen pages beyond the neighbours render an empty frame so swiping never mounts a grid */
  live: boolean;
  cardsById: Record<string, SaveableCard>;
  totals: CollectionTotals;
  pricesByCard?: Record<string, Record<string, number>>;
  scrollHandlers: ScrollBarHandlers;
  contentTop: number;
  bottomPadding: number;
}

const CollectionPage = memo(function CollectionPage({ live, ...page }: CollectionPageProps) {
  return live ? <LivePage {...page} /> : null;
});

function LivePage({
  collection,
  cardsById,
  totals,
  pricesByCard,
  scrollHandlers,
  contentTop,
  bottomPadding,
}: Omit<CollectionPageProps, 'live'>) {
  const newestFirst = useMemo(
    () => collection.cardIds.flatMap((id) => cardsById[id] ?? []).reverse(),
    [cardsById, collection.cardIds]
  );

  if (newestFirst.length === 0) {
    return (
      <View style={styles.empty}>
        <CollectionIcon name={collection.icon} size={30} color="rgba(255, 255, 255, 0.14)" />
      </View>
    );
  }

  return (
    <View style={styles.page}>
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
}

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
  pager: {
    flex: 1,
  },
  page: {
    flex: 1,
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
    fontFamily: fonts.bold,
    letterSpacing: -0.5,
    color: colors.text,
  },
  count: {
    fontSize: 14,
    fontFamily: fonts.semibold,
    color: colors.textMuted,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 60,
  },
});
