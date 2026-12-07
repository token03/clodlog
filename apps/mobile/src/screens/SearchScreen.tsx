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
import { SelectionActions } from '../components/selection/SelectionActions';
import { saveableCard } from '../stores/collectionStore';
import {
  SEARCH_PILL_HEIGHT,
  SEARCH_PLACEHOLDER,
  SearchPill,
  searchPillText,
} from '../components/search/SearchPill';
import { FilterChip, FilterSheet } from '../components/search/FilterSheet';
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
import { compareCards } from '../services/cardSort';
import { countIndexedCards } from '../services/search';
import type { CardSort } from '../stores/preferencesStore';
import { latestPricesQuery } from '../services/prices';
import { fuzzyFilterSets } from '../services/search';
import { setsCatalogQuery } from '../services/sets';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { EdgeFeathers } from '../ui/EdgeFeathers';
import { HudLayer, useHudSquish } from '../ui/HudMorph';
import { CloseIcon, FilterIcon, ScanFrameIcon, SearchIcon } from '../ui/Icons';
import { GlassBackground, GlassScope, LiquidGlass } from '../ui/LiquidGlass';
import { colors, radii } from '../ui/theme';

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

  const trimmed = query.trim();
  const hasCardQuery = trimmed.length >= MIN_QUERY_LENGTH;
  const filterCount = activeFilterCount(filters);
  const refined = filterCount > 0 || sort !== null;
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

  const cards = useMemo(() => {
    const results = showCards ? (cardResults?.data ?? []) : [];
    if (!sort) return results;
    return [...results].sort((a, b) => compareCards(a, b, sort, latestPrices?.cards));
  }, [cardResults?.data, latestPrices?.cards, showCards, sort]);

  const removeFilter = useCallback(
    (key: FacetKey, value: string) =>
      setFilters((current) =>
        withoutHiddenFilters(toggleFilter(current, key, value), filterSections)
      ),
    [filterSections]
  );

  const openFilters = useCallback(() => {
    Keyboard.dismiss();
    setFiltersOpen(true);
  }, []);

  const resolveSelected = useCallback(
    (ids: ReadonlySet<string>) => cards.filter((card) => ids.has(card.id)).map(saveableCard),
    [cards]
  );
  const cardIds = useMemo(() => cards.map((card) => card.id), [cards]);
  useSelectionActions(useSaveActions(resolveSelected), cardIds);

  const selecting = useSelection((s) => s.active);
  const clearSelection = useSelection((s) => s.clear);
  const pillSquish = useHudSquish(selecting);
  const filterSquish = useHudSquish(selecting);

  useEffect(() => {
    if (selecting) Keyboard.dismiss();
  }, [selecting]);

  const clear = useCallback(() => {
    setQuery('');
    inputRef.current?.focus();
  }, []);

  const openScanner = useCallback(() => {
    Keyboard.dismiss();
    router.replace('/card/scan');
  }, [router]);

  const barBottom = insets.bottom + 10;
  const contentTop = insets.top + 12;
  const contentBottom = barBottom + SEARCH_PILL_HEIGHT + 24;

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

      <Animated.View style={[styles.bar, { bottom: barBottom }, barStyle]}>
        <Animated.View style={[styles.fill, pillSquish]}>
          <Pressable onPress={() => inputRef.current?.focus()} disabled={selecting}>
            <SearchPill swapped={selecting} swap={<SelectionActions style={styles.fill} />}>
              <TextInput
                ref={inputRef}
                autoFocus
                value={query}
                onChangeText={setQuery}
                placeholder={SEARCH_PLACEHOLDER}
                placeholderTextColor={colors.textMuted}
                returnKeyType="search"
                autoCorrect={false}
                style={searchPillText.input}
              />
              {query.length > 0 ? (
                <Pressable onPress={clear} hitSlop={10} accessibilityLabel="Clear search">
                  <CloseIcon color={colors.textSecondary} size={15} />
                </Pressable>
              ) : (
                <Pressable
                  onPress={openScanner}
                  hitSlop={10}
                  accessibilityLabel="Scan card with camera"
                >
                  <ScanFrameIcon color={colors.textSecondary} size={18} />
                </Pressable>
              )}
            </SearchPill>
          </Pressable>
        </Animated.View>

        <Animated.View style={filterSquish}>
          <Pressable
            onPress={selecting ? clearSelection : openFilters}
            hitSlop={8}
            accessibilityLabel={
              selecting
                ? 'Cancel selection'
                : filterCount > 0
                  ? `Filters and sort, ${filterCount} on`
                  : 'Filters and sort'
            }
          >
            <LiquidGlass
              interactive
              active={refined && !selecting}
              radius={radii.pill}
              contentStyle={styles.circle}
            >
              <HudLayer shown={!selecting}>
                <FilterIcon color={refined ? colors.text : colors.textSecondary} size={18} />
              </HudLayer>
              <HudLayer shown={selecting} style={styles.circleOverlay}>
                <CloseIcon color={colors.text} size={17} />
              </HudLayer>
            </LiquidGlass>
          </Pressable>
        </Animated.View>
      </Animated.View>
      <FilterSheet
        visible={filtersOpen}
        sections={filterSections}
        filters={filters}
        countFor={countFor}
        sort={sort}
        bestMatch
        onApply={(nextFilters, nextSort) => {
          setFilters(nextFilters);
          setSort(nextSort);
        }}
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
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  circle: {
    width: SEARCH_PILL_HEIGHT,
    height: SEARCH_PILL_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
