import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
} from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  FadeInDown,
  useAnimatedKeyboard,
  useAnimatedStyle,
} from 'react-native-reanimated';
import type { CardSummary } from '../types/catalog';
import { CardGrid } from '../components/card/CardGrid';
import {
  CardSelectionProvider,
  useSelection,
  useSelectionActions,
} from '../components/selection/CardSelection';
import { useSaveActions } from '../components/collection/useSaveActions';
import { FilterSheet } from '../components/search/FilterSheet';
import { SEARCH_HUD_HEIGHT, SearchHud } from '../components/search/SearchHud';
import { saveableCard } from '../stores/collectionStore';
import { DEFAULT_CARD_SORT, usePreferences } from '../stores/preferencesStore';
import {
  activeFilterCount,
  matchesFilters,
  NO_FILTERS,
  type CardFacets,
  type CardFilters,
} from '../services/cardFilters';
import {
  cardThumbUri,
  filterSectionsQuery,
  setCardFacetsQuery,
  setCardsQuery,
} from '../services/cards';
import { sortCards } from '../services/cardSort';
import { latestPricesQuery, setPricesQuery } from '../services/prices';
import { fuzzyFilterCards } from '../services/search';
import { setsCatalogQuery } from '../services/sets';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { EdgeFeathers } from '../ui/EdgeFeathers';
import { GlassBackground, GlassScope } from '../ui/LiquidGlass';
import { tabBarInset, tabBarTravel } from '../ui/TabBarVisibilityContext';
import { useKeyboardOffset } from '../ui/useKeyboardOffset';
import { useScrollBarVisibility } from '../ui/useScrollBarVisibility';
import { colors, fonts, radii } from '../ui/theme';

function narrowByFilters(
  cards: readonly CardSummary[],
  filters: CardFilters,
  facetsById: ReadonlyMap<string, CardFacets> | undefined
): readonly CardSummary[] {
  if (activeFilterCount(filters) === 0 || !facetsById) return cards;
  return cards.filter((card) => {
    const facets = facetsById.get(card.id);
    return facets !== undefined && matchesFilters(facets, filters);
  });
}

function narrowCards(
  cards: readonly CardSummary[],
  query: string,
  filters: CardFilters,
  facetsById: ReadonlyMap<string, CardFacets> | undefined
): readonly CardSummary[] {
  const narrowed = narrowByFilters(cards, filters, facetsById);
  const q = query.trim();
  return q ? fuzzyFilterCards(narrowed, q) : narrowed;
}

export function CardSearchScreen() {
  return (
    <CardSelectionProvider>
      <SetCards />
    </CardSelectionProvider>
  );
}

function SetCards() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const searchInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const { setId, setName } = useLocalSearchParams<{ setId: string; setName?: string }>();

  const [searchFocused, setSearchFocused] = useState(false);
  const [searchText, setSearchText] = useState('');
  const sortBy = usePreferences((s) => s.cardSort);
  const setSortBy = usePreferences((s) => s.setCardSort);
  const [sorting, setSorting] = useState(false);
  const [filters, setFilters] = useState<CardFilters>(NO_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const { data, isLoading, error } = useQuery(setCardsQuery(setId));
  const { data: catalog } = useQuery(setsCatalogQuery);
  const { data: latestPrices } = useQuery(latestPricesQuery);

  useEffect(() => {
    void queryClient.prefetchQuery(setPricesQuery(setId));
  }, [queryClient, setId]);

  const cards = data?.data ?? [];
  const currentSet = catalog?.byId.get(setId);

  const { data: facetsById } = useQuery(setCardFacetsQuery(currentSet));
  const { data: allFilterSections = [] } = useQuery(filterSectionsQuery);
  const filterSections = useMemo(
    () => allFilterSections.filter((section) => section.key !== 'series' && section.key !== 'set'),
    [allFilterSections]
  );
  const filterCount = activeFilterCount(filters);
  const narrowing = searchText.length > 0 || filterCount > 0;

  const deferredSearch = useDeferredValue(searchText);
  const deferredFilters = useDeferredValue(filters);

  const filteredCards = useMemo(() => {
    const narrowed = narrowCards(cards, deferredSearch, deferredFilters, facetsById);
    if (deferredSearch.trim()) return narrowed as CardSummary[];
    return sortCards(narrowed, sortBy, latestPrices?.cards);
  }, [cards, deferredFilters, deferredSearch, facetsById, sortBy, latestPrices?.cards]);

  const countFor = useCallback(
    (draft: CardFilters) =>
      activeFilterCount(draft) === 0 && !searchText.trim()
        ? undefined
        : narrowCards(cards, searchText, draft, facetsById).length,
    [cards, facetsById, searchText]
  );

  const handleKeyboardHide = useCallback(() => {
    searchInputRef.current?.blur();
  }, []);

  useKeyboardOffset(handleKeyboardHide);
  const keyboard = useAnimatedKeyboard();

  const openFilters = useCallback(() => {
    searchInputRef.current?.blur();
    setSorting(false);
    setFiltersOpen(true);
  }, []);

  const toggleSort = useCallback(() => {
    searchInputRef.current?.blur();
    setSorting((open) => !open);
  }, []);

  const bottomInset = tabBarInset(insets.bottom);
  const hideOffset = tabBarTravel(insets.bottom);
  const {
    hideProgress,
    scrollY,
    isHidden: isBarHidden,
    scrollHandlers,
    show: showScrollBar,
    pin: pinScrollBar,
  } = useScrollBarVisibility({ travelPx: hideOffset });

  const selecting = useSelection((s) => s.active);
  const resolveSelected = useCallback(
    (ids: ReadonlySet<string>) => cards.filter((card) => ids.has(card.id)).map(saveableCard),
    [cards]
  );
  const filteredIds = useMemo(() => filteredCards.map((card) => card.id), [filteredCards]);
  useSelectionActions(useSaveActions(resolveSelected), filteredIds);

  useEffect(() => {
    if (!selecting) return;
    searchInputRef.current?.blur();
    setSorting(false);
  }, [selecting]);

  useEffect(() => {
    const pinned = searchFocused || sorting || selecting || filtersOpen;
    pinScrollBar(pinned ? 'visible' : null);
  }, [filtersOpen, pinScrollBar, searchFocused, selecting, sorting]);

  useEffect(() => {
    showScrollBar();
  }, [setId, showScrollBar]);

  const contentTop = insets.top + 12;
  const contentBottom = bottomInset + SEARCH_HUD_HEIGHT + 20;

  const header = useMemo(
    () =>
      currentSet ? (
        <View style={styles.setHeader}>
          <ExpoImage
            source={{ uri: currentSet.images.logo }}
            style={styles.setLogo}
            contentFit="contain"
            cachePolicy="memory-disk"
            recyclingKey={currentSet.id}
          />
          <Text style={styles.setMeta} numberOfLines={1}>
            {currentSet.series} · {currentSet.releaseDate.slice(0, 4)} · {currentSet.total} cards
          </Text>
        </View>
      ) : undefined,
    [currentSet]
  );

  const grid = useMemo(
    () => (
      <Animated.View
        key={setId}
        entering={FadeInDown.duration(220).withInitialValues({ transform: [{ translateY: 10 }] })}
        style={styles.fill}
      >
        <CardGrid
          cards={filteredCards}
          getThumbUri={cardThumbUri}
          pricesByCard={latestPrices?.cards}
          scrollHandlers={scrollHandlers}
          header={header}
          contentContainerStyle={{
            paddingHorizontal: 10,
            paddingTop: contentTop,
            paddingBottom: contentBottom,
          }}
        />
      </Animated.View>
    ),
    [contentBottom, contentTop, filteredCards, header, latestPrices?.cards, scrollHandlers, setId]
  );

  const hudStyle = useAnimatedStyle(() => {
    const h = hideProgress.value;
    return {
      opacity: 1 - h,
      transform: [
        { translateY: h * hideOffset - Math.max(0, keyboard.height.value + 10 - bottomInset) },
        { scale: 1 - h * 0.08 },
      ],
    };
  });

  return (
    <GlassScope style={styles.root}>
      <GlassBackground style={styles.fill}>
        <AmbientBackdrop scrollY={scrollY} />

        {isLoading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="small" color={colors.textSecondary} />
          </View>
        ) : error ? (
          <View style={styles.centered}>
            <Text style={styles.errorText}>Failed to load set</Text>
          </View>
        ) : filteredCards.length === 0 ? (
          <View style={styles.centered}>
            <Text style={styles.emptyText}>No matching cards</Text>
            {narrowing ? (
              <Pressable
                onPress={() => {
                  setSearchText('');
                  setFilters(NO_FILTERS);
                }}
                style={styles.emptyResetBtn}
              >
                <Text style={styles.resetPillText}>
                  {filterCount > 0 ? 'Clear search and filters' : 'Clear search'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          grid
        )}

        <EdgeFeathers
          topHeight={contentTop}
          bottomHeight={contentBottom}
          hideProgress={hideProgress}
        />
      </GlassBackground>

      <Animated.View
        pointerEvents={isBarHidden ? 'none' : 'box-none'}
        style={[styles.hud, { bottom: bottomInset }, hudStyle]}
      >
        <SearchHud
          inputRef={searchInputRef}
          query={searchText}
          onChangeQuery={setSearchText}
          placeholder={`Search ${currentSet?.name ?? setName ?? 'set'}`}
          onFocusChange={setSearchFocused}
          filterCount={filterCount}
          onOpenFilters={openFilters}
          sort={{ value: sortBy, onChange: setSortBy }}
          sortCustomized={sortBy !== DEFAULT_CARD_SORT}
          sorting={sorting}
          onToggleSort={toggleSort}
        />
      </Animated.View>

      <FilterSheet
        visible={filtersOpen}
        sections={filterSections}
        filters={filters}
        countFor={countFor}
        onApply={setFilters}
        onClose={() => setFiltersOpen(false)}
      />
    </GlassScope>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  fill: {
    flex: 1,
  },
  hud: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
  setHeader: {
    alignItems: 'center',
    gap: 8,
    paddingTop: 6,
    paddingBottom: 18,
  },
  setLogo: {
    width: 180,
    height: 64,
  },
  setMeta: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  errorText: {
    color: colors.danger,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  emptyText: {
    color: colors.textSecondary,
    fontFamily: fonts.regular,
    fontSize: 15,
  },
  emptyResetBtn: {
    marginTop: 4,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radii.pill,
    backgroundColor: colors.chipBg,
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  resetPillText: {
    fontSize: 14,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
});
