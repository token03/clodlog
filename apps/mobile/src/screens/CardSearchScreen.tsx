import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
} from 'react';
import {
  ActivityIndicator,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  FadeIn,
  FadeInDown,
  useAnimatedKeyboard,
  useAnimatedStyle,
} from 'react-native-reanimated';
import type { CardSet } from '@clodlog/shared';
import type { CardSummary } from '../types/catalog';
import { CardGrid } from '../components/card/CardGrid';
import {
  CardSelectionProvider,
  useSelection,
  useSelectionActions,
} from '../components/selection/CardSelection';
import { useSaveActions } from '../components/collection/useSaveActions';
import { FilterSheet } from '../components/search/FilterSheet';
import { SortBar } from '../components/search/SortBar';
import { SelectionActions } from '../components/selection/SelectionActions';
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
import { compareCards } from '../services/cardSort';
import { latestPricesQuery, setPricesQuery } from '../services/prices';
import { fuzzyFilterCards, fuzzyFilterSets } from '../services/search';
import { setsCatalogQuery } from '../services/sets';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { EdgeFeathers } from '../ui/EdgeFeathers';
import { GlassSheet } from '../ui/GlassSheet';
import { HUD_DOCK_WIDTH, HUD_GAP, HUD_SLOT, HudLayer, useHudSquish } from '../ui/HudMorph';
import { ChevronIcon, CloseIcon, FilterIcon, SearchIcon, SortIcon } from '../ui/Icons';
import { GlassBackground, GlassScope, LiquidGlass } from '../ui/LiquidGlass';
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

export function CardSearchScreen() {
  return (
    <CardSelectionProvider>
      <SetCards />
    </CardSelectionProvider>
  );
}

function SetCards() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const searchInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const { setId, setName } = useLocalSearchParams<{ setId: string; setName?: string }>();

  const [searchFocused, setSearchFocused] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [setFilterQuery, setSetFilterQuery] = useState('');
  const sortBy = usePreferences((s) => s.cardSort);
  const setSortBy = usePreferences((s) => s.setCardSort);
  const [setSheetOpen, setSetSheetOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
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

  const setSections = useMemo(() => {
    if (!catalog) return [];
    const q = setFilterQuery.trim();
    return catalog.series
      .map(({ title, sets }) => ({
        title,
        data: q ? fuzzyFilterSets(sets, q, sets.length) : sets,
      }))
      .filter((section) => section.data.length > 0);
  }, [catalog, setFilterQuery]);

  const hasCustomSort = sortBy !== DEFAULT_CARD_SORT;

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
    const narrowed = narrowByFilters(cards, deferredFilters, facetsById);
    const q = deferredSearch.trim();
    if (q) return fuzzyFilterCards(narrowed, q);
    return [...narrowed].sort((a, b) => compareCards(a, b, sortBy, latestPrices?.cards));
  }, [cards, deferredFilters, deferredSearch, facetsById, sortBy, latestPrices?.cards]);

  const countFor = useCallback(
    (draft: CardFilters) => {
      if (activeFilterCount(draft) === 0 && !searchText.trim()) return undefined;
      const narrowed = narrowByFilters(cards, draft, facetsById);
      return searchText.trim()
        ? fuzzyFilterCards(narrowed, searchText.trim()).length
        : narrowed.length;
    },
    [cards, facetsById, searchText]
  );

  const handleSelectSet = useCallback(
    (nextSet: CardSet) => {
      setSetSheetOpen(false);
      setSetFilterQuery('');
      if (nextSet.id === setId) return;
      setSearchText('');
      void queryClient.prefetchQuery(setCardsQuery(nextSet.id));
      router.setParams({ setId: nextSet.id, setName: nextSet.name });
    },
    [queryClient, router, setId]
  );

  const handleKeyboardHide = useCallback(() => {
    searchInputRef.current?.blur();
  }, []);

  useKeyboardOffset(handleKeyboardHide);
  const keyboard = useAnimatedKeyboard();

  const openSearch = useCallback(() => {
    setSortOpen(false);
    setSearchOpen(true);
    searchInputRef.current?.focus();
  }, []);

  const clearSearch = useCallback(() => {
    setSearchText('');
    if (!searchInputRef.current?.isFocused()) setSearchOpen(false);
  }, []);

  const openFilters = useCallback(() => {
    searchInputRef.current?.blur();
    setFiltersOpen(true);
  }, []);

  const toggleSort = useCallback(() => {
    setSearchOpen(false);
    searchInputRef.current?.blur();
    setSortOpen((open) => !open);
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
  const clearSelection = useSelection((s) => s.clear);
  const hudMode = selecting ? 'select' : searchOpen ? 'search' : sortOpen ? 'sort' : 'idle';
  const dockSquish = useHudSquish(hudMode);
  const searchSquish = useHudSquish(hudMode === 'search');
  const sortSquish = useHudSquish(hudMode === 'sort' || hudMode === 'select');
  const resolveSelected = useCallback(
    (ids: ReadonlySet<string>) => cards.filter((card) => ids.has(card.id)).map(saveableCard),
    [cards]
  );
  const filteredIds = useMemo(() => filteredCards.map((card) => card.id), [filteredCards]);
  useSelectionActions(useSaveActions(resolveSelected), filteredIds);

  useEffect(() => {
    if (!selecting) return;
    searchInputRef.current?.blur();
    setSortOpen(false);
    setSearchOpen(false);
  }, [selecting]);

  useEffect(() => {
    const pinned = searchFocused || hudMode !== 'idle' || setSheetOpen || filtersOpen;
    pinScrollBar(pinned ? 'visible' : null);
  }, [filtersOpen, hudMode, pinScrollBar, searchFocused, setSheetOpen]);

  useEffect(() => {
    showScrollBar();
  }, [setId, showScrollBar]);

  const contentTop = insets.top + 12;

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
          contentContainerStyle={{
            paddingHorizontal: 10,
            paddingTop: contentTop,
            paddingBottom: bottomInset + 68,
          }}
        />
      </Animated.View>
    ),
    [bottomInset, contentTop, filteredCards, latestPrices?.cards, scrollHandlers, setId]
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
          bottomHeight={bottomInset + 68}
          hideProgress={hideProgress}
        />
      </GlassBackground>

      <Animated.View
        pointerEvents={isBarHidden ? 'none' : 'box-none'}
        style={[styles.hud, { bottom: bottomInset }, hudStyle]}
      >
        <Animated.View style={[styles.dock, dockSquish]}>
          <Pressable
            onPress={() => setSetSheetOpen(true)}
            disabled={hudMode !== 'idle'}
            accessibilityLabel={currentSet?.name ?? setName ?? 'Switch set'}
          >
            <LiquidGlass interactive radius={radii.pill} contentStyle={styles.dockInner}>
              <HudLayer shown={hudMode === 'idle'} style={styles.setPicker}>
                <Animated.View
                  key={setId}
                  entering={FadeIn.duration(260).delay(90)}
                  style={styles.setPickerLabel}
                >
                  {currentSet?.images.logo ? (
                    <ExpoImage
                      source={{ uri: currentSet.images.logo }}
                      style={styles.setPickerLogo}
                      contentFit="contain"
                      cachePolicy="memory-disk"
                      recyclingKey={currentSet.id}
                    />
                  ) : (
                    <Text numberOfLines={1} style={styles.setPickerTitle}>
                      {setName ?? 'Select set'}
                    </Text>
                  )}
                </Animated.View>
                <ChevronIcon direction="up" color={colors.textSecondary} size={14} />
              </HudLayer>
              <HudLayer shown={hudMode === 'search'} style={StyleSheet.absoluteFill}>
                <View style={styles.dockSearch}>
                  <TextInput
                    ref={searchInputRef}
                    value={searchText}
                    onChangeText={setSearchText}
                    onFocus={() => setSearchFocused(true)}
                    onBlur={() => {
                      setSearchFocused(false);
                      if (!searchText) setSearchOpen(false);
                    }}
                    placeholder={`Search ${currentSet?.name ?? setName ?? 'set'}`}
                    placeholderTextColor={colors.textMuted}
                    returnKeyType="search"
                    autoCorrect={false}
                    style={styles.dockSearchInput}
                  />
                  {searchText.length > 0 ? (
                    <Pressable onPress={clearSearch} hitSlop={10} accessibilityLabel="Clear search">
                      <CloseIcon color={colors.textSecondary} size={14} />
                    </Pressable>
                  ) : null}
                </View>
              </HudLayer>
              <HudLayer shown={hudMode === 'sort'} style={StyleSheet.absoluteFill}>
                <SortBar value={sortBy} onChange={setSortBy} style={styles.fill} />
              </HudLayer>
              <HudLayer shown={selecting} style={StyleSheet.absoluteFill}>
                <SelectionActions style={styles.fill} />
              </HudLayer>
            </LiquidGlass>
          </Pressable>
        </Animated.View>

        <Animated.View style={sortSquish}>
          <Pressable
            onPress={selecting ? clearSelection : toggleSort}
            hitSlop={8}
            accessibilityLabel={
              selecting ? 'Cancel selection' : sortOpen ? 'Done sorting' : 'Sort cards'
            }
          >
            <LiquidGlass
              interactive
              active={hasCustomSort && (hudMode === 'idle' || hudMode === 'search')}
              radius={radii.pill}
              contentStyle={styles.iconPill}
            >
              <HudLayer shown={hudMode === 'idle' || hudMode === 'search'}>
                <SortIcon color={hasCustomSort ? colors.text : colors.textSecondary} size={17} />
              </HudLayer>
              <HudLayer
                shown={hudMode === 'sort' || hudMode === 'select'}
                style={styles.iconOverlay}
              >
                <CloseIcon color={colors.text} size={16} />
              </HudLayer>
            </LiquidGlass>
          </Pressable>
        </Animated.View>

        <Animated.View style={searchSquish}>
          <Pressable
            onPress={hudMode === 'search' ? openFilters : openSearch}
            disabled={selecting}
            hitSlop={8}
            accessibilityLabel={
              hudMode === 'search'
                ? filterCount > 0
                  ? `Filters, ${filterCount} on`
                  : 'Filters'
                : 'Search this set'
            }
          >
            <LiquidGlass
              interactive
              active={hudMode === 'search' ? filterCount > 0 : narrowing && !selecting}
              radius={radii.pill}
              contentStyle={[styles.iconPill, selecting && styles.dimmed]}
            >
              <HudLayer shown={hudMode !== 'search'}>
                <SearchIcon color={narrowing ? colors.text : colors.textSecondary} size={18} />
              </HudLayer>
              <HudLayer shown={hudMode === 'search'} style={styles.iconOverlay}>
                <FilterIcon
                  color={filterCount > 0 ? colors.text : colors.textSecondary}
                  size={18}
                />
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
        sort={sortBy}
        onApply={(nextFilters, nextSort) => {
          setFilters(nextFilters);
          if (nextSort) setSortBy(nextSort);
        }}
        onClose={() => setFiltersOpen(false)}
      />

      <GlassSheet
        visible={setSheetOpen}
        title="Switch Set"
        maxHeightRatio={0.78}
        onClose={() => {
          setSetSheetOpen(false);
          setSetFilterQuery('');
        }}
      >
        <View style={styles.sheetSearchBar}>
          <SearchIcon color={colors.textSecondary} size={15} />
          <TextInput
            value={setFilterQuery}
            onChangeText={setSetFilterQuery}
            placeholder="Filter sets or eras"
            placeholderTextColor={colors.textMuted}
            autoCorrect={false}
            style={styles.sheetSearchInput}
          />
          {setFilterQuery.length > 0 ? (
            <Pressable onPress={() => setSetFilterQuery('')} hitSlop={8}>
              <CloseIcon color={colors.textSecondary} size={14} />
            </Pressable>
          ) : null}
        </View>

        <SectionList<CardSet>
          sections={setSections}
          keyExtractor={(item) => item.id}
          stickySectionHeadersEnabled={false}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.setListContent}
          renderSectionHeader={({ section }) => (
            <Text style={styles.setSectionTitle}>{section.title}</Text>
          )}
          renderItem={({ item }) => {
            const active = item.id === setId;
            return (
              <Pressable
                onPress={() => handleSelectSet(item)}
                style={[styles.setRow, active && styles.setRowActive]}
              >
                <ExpoImage
                  source={{ uri: item.images.logo }}
                  style={styles.setLogo}
                  contentFit="contain"
                  cachePolicy="memory-disk"
                  recyclingKey={item.id}
                />
                <View style={styles.setRowMeta}>
                  <Text
                    numberOfLines={1}
                    style={[styles.setRowName, active && styles.setRowNameActive]}
                  >
                    {item.name}
                  </Text>
                  <Text style={styles.setRowSub}>
                    {item.total} cards · {item.releaseDate.slice(0, 4)}
                  </Text>
                </View>
              </Pressable>
            );
          }}
        />
      </GlassSheet>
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
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: HUD_GAP,
  },
  dock: {
    width: HUD_DOCK_WIDTH,
  },
  dockInner: {
    height: HUD_SLOT,
  },
  setPicker: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 8,
  },
  setPickerLabel: {
    flex: 1,
    height: 28,
    justifyContent: 'center',
  },
  setPickerTitle: {
    fontSize: 15,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  setPickerLogo: {
    flex: 1,
  },
  iconOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockSearch: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 16,
  },
  dockSearchInput: {
    flex: 1,
    paddingHorizontal: 18,
    fontSize: 15,
    fontFamily: fonts.regular,
    color: colors.text,
  },
  dimmed: {
    opacity: 0.4,
  },
  iconPill: {
    width: HUD_SLOT,
    height: HUD_SLOT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 42,
    borderRadius: radii.md,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    paddingHorizontal: 12,
    gap: 8,
    marginBottom: 10,
  },
  sheetSearchInput: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 15,
    paddingVertical: 0,
  },
  setListContent: {
    paddingBottom: 12,
  },
  setSectionTitle: {
    fontSize: 13,
    fontFamily: fonts.bold,
    color: colors.textSecondary,
    paddingTop: 14,
    paddingBottom: 6,
  },
  setRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: radii.md,
    gap: 12,
  },
  setRowActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  setLogo: {
    width: 64,
    height: 30,
  },
  setRowMeta: {
    flex: 1,
  },
  setRowName: {
    fontSize: 15,
    fontFamily: fonts.medium,
    color: colors.text,
  },
  setRowNameActive: {
    fontFamily: fonts.bold,
  },
  setRowSub: {
    fontFamily: fonts.regular,
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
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
