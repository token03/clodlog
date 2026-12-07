import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { useAnimatedKeyboard, useAnimatedStyle } from 'react-native-reanimated';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SetRail } from '../components/browse/SetRail';
import { CardGrid } from '../components/card/CardGrid';
import {
  CardSelectionProvider,
  useSelection,
  useSelectionActions,
} from '../components/selection/CardSelection';
import { useSaveActions } from '../components/collection/useSaveActions';
import { saveableCard } from '../stores/collectionStore';
import { FilterChip, FilterSheet } from '../components/search/FilterSheet';
import { SEARCH_HUD_HEIGHT, SearchHud } from '../components/search/SearchHud';
import {
  activeFilterCount,
  findFilterOption,
  NO_FILTERS,
  toggleFilter,
  withoutHiddenFilters,
  type CardFilters,
  type FacetKey,
} from '../services/cardFilters';
import {
  cardSearchQuery,
  cardThumbUri,
  filterSectionsQuery,
  searchIndexQuery,
} from '../services/cards';
import { sortCards } from '../services/cardSort';
import { countIndexedCards, fuzzyFilterSets } from '../services/search';
import type { CardSort } from '../stores/preferencesStore';
import { latestPricesQuery } from '../services/prices';
import { setsCatalogQuery } from '../services/sets';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { EdgeFeathers } from '../ui/EdgeFeathers';
import { ScanFrameIcon, SearchIcon } from '../ui/Icons';
import { GlassBackground, GlassScope } from '../ui/LiquidGlass';
import { tabBarInset } from '../ui/TabBarVisibilityContext';
import { colors } from '../ui/theme';

const MIN_QUERY_LENGTH = 2;
const DEBOUNCE_MS = 60;

export function SearchScreen() {
  return (
    <CardSelectionProvider>
      <Search />
    </CardSelectionProvider>
  );
}

function Search() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [filters, setFilters] = useState<CardFilters>(NO_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sort, setSort] = useState<CardSort | null>(null);
  const [sorting, setSorting] = useState(false);

  const trimmed = query.trim();
  const hasCardQuery = trimmed.length >= MIN_QUERY_LENGTH;
  const filterCount = activeFilterCount(filters);
  const showCards = hasCardQuery || filterCount > 0;

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(hasCardQuery ? trimmed : ''), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [hasCardQuery, trimmed]);

  const { data: catalog } = useQuery(setsCatalogQuery);
  const { data: latestPrices } = useQuery(latestPricesQuery);
  const { data: filterSections = [] } = useQuery(filterSectionsQuery);
  const { data: indexed } = useQuery(searchIndexQuery);
  const { data: cardResults, isFetching: cardsLoading } = useQuery(
    cardSearchQuery(debouncedQuery, filters, latestPrices?.cards)
  );

  const matchingSets = useMemo(() => {
    if (!catalog) return [];
    return trimmed ? fuzzyFilterSets(catalog.all, trimmed, 12) : catalog.all.slice(0, 8);
  }, [catalog, trimmed]);

  const setRank = useMemo(() => {
    const ranks = new Map(catalog?.all.map((set, index) => [set.id, index]));
    return (setId: string) => ranks.get(setId) ?? ranks.size;
  }, [catalog]);

  const cards = useMemo(() => {
    const results = showCards ? (cardResults?.data ?? []) : [];
    if (!sort) return results;
    return sortCards(results, sort, latestPrices?.cards, setRank);
  }, [cardResults?.data, latestPrices?.cards, setRank, showCards, sort]);

  const removeFilter = useCallback(
    (key: FacetKey, value: string) =>
      setFilters((current) =>
        withoutHiddenFilters(toggleFilter(current, key, value), filterSections)
      ),
    [filterSections]
  );

  const openFilters = useCallback(() => {
    Keyboard.dismiss();
    setSorting(false);
    setFiltersOpen(true);
  }, []);

  const toggleSort = useCallback(() => {
    Keyboard.dismiss();
    setSorting((open) => !open);
  }, []);

  const resolveSelected = useCallback(
    (ids: ReadonlySet<string>) => cards.filter((card) => ids.has(card.id)).map(saveableCard),
    [cards]
  );
  const cardIds = useMemo(() => cards.map((card) => card.id), [cards]);
  useSelectionActions(useSaveActions(resolveSelected), cardIds);

  const selecting = useSelection((s) => s.active);

  useEffect(() => {
    if (!selecting) return;
    Keyboard.dismiss();
    setSorting(false);
  }, [selecting]);

  const openScanner = useCallback(() => {
    Keyboard.dismiss();
    router.replace('/card/scan');
  }, [router]);

  const barBottom = tabBarInset(insets.bottom);
  const contentTop = insets.top + 12;
  const contentBottom = barBottom + SEARCH_HUD_HEIGHT + 20;

  const keyboard = useAnimatedKeyboard();
  const barStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.max(0, keyboard.height.value + 10 - barBottom) }],
  }));

  const lead = useMemo(
    () =>
      filterCount > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.activeFilters}
          contentContainerStyle={styles.activeFilterRow}
        >
          {(Object.keys(filters) as FacetKey[]).flatMap((key) =>
            filters[key]!.map((value) => {
              const option = findFilterOption(filterSections, key, value);
              return option ? (
                <FilterChip
                  key={`${key}:${value}`}
                  facet={key}
                  option={option}
                  selected
                  removable
                  onToggle={removeFilter}
                />
              ) : null;
            })
          )}
        </ScrollView>
      ) : matchingSets.length > 0 ? (
        <View style={styles.sets}>
          <SetRail sets={matchingSets} />
        </View>
      ) : null,
    [filterCount, filterSections, filters, matchingSets, removeFilter]
  );

  const grid = useMemo(
    () =>
      cards.length > 0 ? (
        <CardGrid
          cards={cards}
          getThumbUri={cardThumbUri}
          pricesByCard={latestPrices?.cards}
          header={<View style={styles.gridHeader}>{lead}</View>}
          contentContainerStyle={[
            styles.grid,
            { paddingTop: contentTop, paddingBottom: contentBottom },
          ]}
        />
      ) : null,
    [cards, contentBottom, contentTop, latestPrices?.cards, lead]
  );

  const countFor = useCallback(
    (draft: CardFilters) =>
      indexed && (debouncedQuery || activeFilterCount(draft) > 0)
        ? countIndexedCards(indexed, debouncedQuery, draft)
        : undefined,
    [debouncedQuery, indexed]
  );

  return (
    <GlassScope style={styles.root}>
      <GlassBackground style={styles.fill}>
        <AmbientBackdrop />

        {showCards && grid ? (
          grid
        ) : (
          <View style={[styles.body, { paddingTop: contentTop }]}>
            {lead}
            {!showCards ? null : cardsLoading ? (
              <View style={styles.centered}>
                <ActivityIndicator size="small" color={colors.textSecondary} />
              </View>
            ) : (
              <View style={styles.centered}>
                <SearchIcon color="rgba(255, 255, 255, 0.14)" size={28} />
              </View>
            )}
          </View>
        )}

        <EdgeFeathers topHeight={contentTop} bottomHeight={contentBottom} />
      </GlassBackground>

      <Animated.View pointerEvents="box-none" style={[styles.bar, { bottom: barBottom }, barStyle]}>
        <SearchHud
          inputRef={inputRef}
          autoFocus
          query={query}
          onChangeQuery={setQuery}
          placeholder="Cards, sets, numbers, artists"
          emptyAccessory={
            <Pressable
              onPress={openScanner}
              hitSlop={10}
              accessibilityLabel="Scan card with camera"
            >
              <ScanFrameIcon color={colors.textSecondary} size={18} />
            </Pressable>
          }
          filterCount={filterCount}
          onOpenFilters={openFilters}
          sort={{ clearable: true, value: sort, onChange: setSort }}
          sortCustomized={sort !== null}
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
  body: {
    flex: 1,
  },
  grid: {
    paddingHorizontal: 12,
  },
  gridHeader: {
    marginHorizontal: -12,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 90,
  },
  sets: {
    paddingBottom: 16,
  },
  activeFilters: {
    flexGrow: 0,
    marginBottom: 12,
  },
  activeFilterRow: {
    paddingHorizontal: 14,
    gap: 7,
  },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
});
