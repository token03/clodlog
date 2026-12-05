import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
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
import { BinderView } from '../components/binder/BinderView';
import { CardGrid } from '../components/card/CardGrid';
import {
  CollectionHeader,
  HEADER_HEIGHT,
  type CollectionTotals,
} from '../components/collection/CollectionHeader';
import { CollectionsSheet } from '../components/collection/CollectionsSheet';
import { KindIcon } from '../components/collection/KindIcon';
import { NewCollectionField } from '../components/collection/NewCollectionField';
import { useSaveActions } from '../components/collection/useSaveActions';
import { useSelection, useSelectionActions } from '../components/selection/CardSelection';
import { getPrimaryPriceCents, latestPricesQuery } from '../services/prices';
import {
  useCollectionStore,
  type Collection,
  type CollectionKind,
  type SaveableCard,
} from '../stores/collectionStore';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { EdgeFeathers } from '../ui/EdgeFeathers';
import { GlassSheet } from '../ui/GlassSheet';
import { hapticSelect } from '../ui/haptics';
import { usePresentSheet } from '../ui/SheetHost';
import { tabBarInset, useTabBarVisibility } from '../ui/TabBarVisibilityContext';
import type { ScrollBarHandlers } from '../ui/useScrollBarVisibility';
import { colors } from '../ui/theme';

const SHEET_SETTLE_MS = 280;

const thumbUri = (card: SaveableCard) => card.imageUri;
const collectionKey = (collection: Collection) => collection.id;

/** Every collection side by side: swipe between them, titles and totals float above */
export function CollectionsScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { hideProgress, scrollY, isHidden, scrollHandlers, show, pin } = useTabBarVisibility();
  const { data: latestPrices } = useQuery(latestPricesQuery);
  const collections = useCollectionStore((s) => s.collections);
  const cardsById = useCollectionStore((s) => s.cards);
  const setCollectionView = useCollectionStore((s) => s.setCollectionView);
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

  const create = () =>
    presentSheet((close) => (
      <NewCollectionSheet
        onCreated={(id) => {
          close();
          setFocusId(id);
        }}
        onClose={close}
      />
    ));

  const toggleView = () => {
    hapticSelect();
    setCollectionView(current.id, current.view === 'grid' ? 'binder' : 'grid');
  };

  const barTop = insets.top + 4;
  const contentTop = barTop + HEADER_HEIGHT + 12;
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
        pricesByCard={latestPrices?.cards}
        scrollHandlers={scrollHandlers}
        width={width}
        height={pageHeight}
        contentTop={contentTop}
        bottomPadding={bottomPadding}
      />
    ),
    [bottomPadding, cardsById, contentTop, latestPrices?.cards, pageHeight, scrollHandlers, width]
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
        snapToInterval={width}
        decelerationRate="fast"
        disableIntervalMomentum
        scrollEnabled={!selecting && (current.view === 'grid' || current.cardIds.length === 0)}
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
          totals={totals}
          position={position}
          currentIndex={currentIndex}
          onSelect={goTo}
          onOpenList={openList}
          onCreate={create}
          onToggleView={toggleView}
        />
      </Animated.View>
    </View>
  );
}

interface CollectionPageProps {
  collection: Collection;
  cardsById: Record<string, SaveableCard>;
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
  pricesByCard,
  scrollHandlers,
  width,
  height,
  contentTop,
  bottomPadding,
}: CollectionPageProps) {
  const cards = useMemo(
    () => collection.cardIds.flatMap((id) => cardsById[id] ?? []),
    [cardsById, collection.cardIds]
  );
  const newestFirst = useMemo(() => [...cards].reverse(), [cards]);

  if (cards.length === 0) {
    return (
      <View style={[styles.empty, { width, height }]}>
        <KindIcon kind={collection.kind} size={30} tinted={false} color="rgba(255, 255, 255, 0.14)" />
      </View>
    );
  }

  if (collection.view === 'binder') {
    return (
      <View style={{ width, height, paddingTop: contentTop, paddingBottom: bottomPadding }}>
        <BinderView cards={cards} />
      </View>
    );
  }

  return (
    <View style={{ width, height }}>
      <CardGrid
        cards={newestFirst}
        getThumbUri={thumbUri}
        pricesByCard={pricesByCard}
        scrollHandlers={scrollHandlers}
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

function NewCollectionSheet({
  onCreated,
  onClose,
}: {
  onCreated: (collectionId: string) => void;
  onClose: () => void;
}) {
  const createCollection = useCollectionStore((s) => s.createCollection);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.focus(), SHEET_SETTLE_MS);
    return () => clearTimeout(timer);
  }, []);

  const create = (name: string, kind: CollectionKind) => {
    hapticSelect();
    onCreated(createCollection(name, kind));
  };

  return (
    <GlassSheet visible onClose={onClose}>
      <NewCollectionField ref={inputRef} onCreate={create} />
    </GlassSheet>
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
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 60,
  },
});
