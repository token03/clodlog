import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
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
import Animated, { FadeIn, FadeInDown, useAnimatedStyle } from 'react-native-reanimated';
import type { CardSet } from '@clodlog/shared';
import type { CardSummary } from '../types/catalog';
import { CardGrid } from '../components/card/CardGrid';
import {
  CardSelectionProvider,
  useSelection,
  useSelectionActions,
} from '../components/selection/CardSelection';
import { useSaveActions } from '../components/collection/useSaveActions';
import { SearchPill, searchPillText } from '../components/search/SearchPill';
import { SelectionActions } from '../components/selection/SelectionActions';
import { saveableCard } from '../stores/collectionStore';
import { DEFAULT_CARD_SORT, usePreferences, type CardSort } from '../stores/preferencesStore';
import { cardThumbUri, setCardsQuery } from '../services/cards';
import { getPrimaryPriceCents, latestPricesQuery, setPricesQuery } from '../services/prices';
import { fuzzyFilterCards, fuzzyFilterSets } from '../services/search';
import { setsCatalogQuery } from '../services/sets';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { EdgeFeathers } from '../ui/EdgeFeathers';
import { GlassSheet } from '../ui/GlassSheet';
import { HUD_DOCK_WIDTH, HUD_GAP, HUD_SLOT, HudLayer, useHudSquish } from '../ui/HudMorph';
import { ChevronIcon, CloseIcon, SearchIcon, SortIcon } from '../ui/Icons';
import { GlassBackground, GlassScope, LiquidGlass } from '../ui/LiquidGlass';
import { tabBarInset, tabBarTravel } from '../ui/TabBarVisibilityContext';
import { useKeyboardOffset } from '../ui/useKeyboardOffset';
import { useScrollBarVisibility } from '../ui/useScrollBarVisibility';
import { colors, radii } from '../ui/theme';

type ActiveSheet = 'none' | 'sort' | 'sets';

const SORT_OPTIONS: readonly { id: CardSort; label: string }[] = [
  { id: 'price-desc', label: 'Price ↓' },
  { id: 'number-desc', label: '# ↓' },
  { id: 'number-asc', label: '# ↑' },
  { id: 'rarity-desc', label: 'Rarity' },
  { id: 'name-asc', label: 'A–Z' },
];

const RARITY_RANK: Record<string, number> = {
  'mega hyper rare': 100,
  'hyper rare': 98,
  'rare secret': 96,
  'black white rare': 95,
  'futuristic rare': 94,
  'special illustration rare': 92,
  'mega_attack_rare': 90,
  'rare rainbow': 88,
  'ace spec rare': 86,
  'rare ace': 85,
  'shiny ultra rare': 84,
  'ultra rare': 82,
  'rare ultra': 80,
  'illustration rare': 78,
  'radiant rare': 76,
  'amazing rare': 74,
  'pikachu rare': 72,
  'rare holo vmax': 70,
  'holo rare vmax': 70,
  'rare holo vstar': 68,
  'holo rare vstar': 68,
  'trainer gallery rare holo': 66,
  'rare shiny gx': 64,
  'shiny rare': 62,
  'rare shiny': 60,
  'double rare': 58,
  'rare holo v': 56,
  'holo rare v': 56,
  'rare holo gx': 54,
  'rare holo ex': 52,
  'rare break': 50,
  'rare prism star': 48,
  'rare shining': 46,
  'rare prime': 44,
  'legend': 42,
  'rare holo lv.x': 40,
  'rare holo star': 38,
  'classic collection': 36,
  'rare holo': 32,
  'promo': 28,
  'rare': 24,
  'uncommon': 14,
  'common': 6,
};

function getRarityRank(rarity?: string): number {
  if (!rarity) return 0;
  return RARITY_RANK[rarity.toLowerCase()] ?? 20;
}

function parseCardNumber(num: string): [number, string] {
  const match = /^(\d+)(.*)$/.exec(num.trim());
  if (!match) return [Number.MAX_SAFE_INTEGER, num];
  return [Number(match[1]), match[2] ?? ''];
}

function compareCards(
  a: CardSummary,
  b: CardSummary,
  sort: CardSort,
  pricesByCard?: Record<string, Record<string, number>>
): number {
  if (sort === 'price-desc') {
    const pa = getPrimaryPriceCents(pricesByCard?.[a.id]) ?? -1;
    const pb = getPrimaryPriceCents(pricesByCard?.[b.id]) ?? -1;
    if (pa !== pb) return pb - pa;
  }
  if (sort === 'name-asc') {
    return a.name.localeCompare(b.name);
  }
  if (sort === 'rarity-desc') {
    const diff = getRarityRank(b.rarity) - getRarityRank(a.rarity);
    if (diff !== 0) return diff;
  }
  const [na, sa] = parseCardNumber(a.number);
  const [nb, sb] = parseCardNumber(b.number);
  const numDiff = na !== nb ? na - nb : sa.localeCompare(sb);
  return sort === 'number-desc' || sort === 'price-desc' ? -numDiff : numDiff;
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
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>('none');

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

  const filteredCards = useMemo(() => {
    const q = searchText.trim();
    if (q) {
      return fuzzyFilterCards(cards, q);
    }
    return [...cards].sort((a, b) => compareCards(a, b, sortBy, latestPrices?.cards));
  }, [cards, searchText, sortBy, latestPrices?.cards]);

  const handleSelectSet = useCallback(
    (nextSet: CardSet) => {
      setActiveSheet('none');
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

  const focusSearchInput = useCallback(() => {
    searchInputRef.current?.focus();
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
  const dockSquish = useHudSquish(selecting);
  const circleSquish = useHudSquish(selecting);
  const resolveSelected = useCallback(
    (ids: ReadonlySet<string>) => cards.filter((card) => ids.has(card.id)).map(saveableCard),
    [cards]
  );
  useSelectionActions(useSaveActions(resolveSelected));

  useEffect(() => {
    if (selecting) searchInputRef.current?.blur();
  }, [selecting]);

  useEffect(() => {
    pinScrollBar(searchFocused || selecting || activeSheet !== 'none' ? 'visible' : null);
  }, [activeSheet, pinScrollBar, searchFocused, selecting]);

  useEffect(() => {
    showScrollBar();
  }, [setId, showScrollBar]);

  const topBarTop = insets.top + 8;
  const contentTop = topBarTop + HUD_SLOT + 12;

  const topBarStyle = useAnimatedStyle(() => ({
    opacity: 1 - hideProgress.value,
    transform: [{ translateY: -hideProgress.value * contentTop }],
  }));

  const hudStyle = useAnimatedStyle(() => {
    const h = hideProgress.value;
    return {
      opacity: 1 - h,
      transform: [{ translateY: h * hideOffset }, { scale: 1 - h * 0.08 }],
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
            {searchText.length > 0 ? (
              <Pressable onPress={() => setSearchText('')} style={styles.emptyResetBtn}>
                <Text style={styles.resetPillText}>Clear search</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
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
        )}

        <EdgeFeathers
          topHeight={contentTop}
          bottomHeight={bottomInset + 68}
          hideProgress={hideProgress}
        />
      </GlassBackground>

      <Animated.View
        pointerEvents={isBarHidden ? 'none' : 'box-none'}
        style={[styles.topBar, { top: topBarTop }, topBarStyle]}
      >
        <Pressable onPress={() => router.back()} hitSlop={8} accessibilityLabel="Go back">
          <LiquidGlass interactive radius={radii.pill} contentStyle={styles.iconPill}>
            <ChevronIcon direction="left" color={colors.text} size={19} />
          </LiquidGlass>
        </Pressable>
        <Pressable onPress={focusSearchInput} style={styles.fill}>
          <SearchPill>
            <TextInput
              ref={searchInputRef}
              value={searchText}
              onChangeText={setSearchText}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              placeholder={`Search ${currentSet?.name ?? setName ?? 'set'}`}
              placeholderTextColor={colors.textMuted}
              returnKeyType="search"
              autoCorrect={false}
              style={searchPillText.input}
            />
            {searchText.length > 0 ? (
              <Pressable
                onPress={() => {
                  setSearchText('');
                  focusSearchInput();
                }}
                hitSlop={10}
                accessibilityLabel="Clear search"
              >
                <CloseIcon color={colors.textSecondary} size={15} />
              </Pressable>
            ) : null}
          </SearchPill>
        </Pressable>
      </Animated.View>

      <Animated.View
        pointerEvents={isBarHidden ? 'none' : 'box-none'}
        style={[styles.hud, { bottom: bottomInset }, hudStyle]}
      >
        <Animated.View style={[styles.dock, dockSquish]}>
          <Pressable
            onPress={() => setActiveSheet('sets')}
            disabled={selecting}
            accessibilityLabel={currentSet?.name ?? setName ?? 'Switch set'}
          >
            <LiquidGlass interactive radius={radii.pill} contentStyle={styles.dockInner}>
              <HudLayer shown={!selecting} style={styles.setPicker}>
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
              <HudLayer shown={selecting} style={StyleSheet.absoluteFill}>
                <SelectionActions style={styles.fill} />
              </HudLayer>
            </LiquidGlass>
          </Pressable>
        </Animated.View>

        <Animated.View style={circleSquish}>
          <Pressable
            onPress={selecting ? clearSelection : () => setActiveSheet('sort')}
            hitSlop={8}
            accessibilityLabel={selecting ? 'Cancel selection' : 'Sort cards'}
          >
            <LiquidGlass
              interactive
              active={hasCustomSort && !selecting}
              radius={radii.pill}
              contentStyle={styles.iconPill}
            >
              <HudLayer shown={!selecting}>
                <SortIcon color={hasCustomSort ? colors.text : colors.textSecondary} size={17} />
              </HudLayer>
              <HudLayer shown={selecting} style={styles.iconOverlay}>
                <CloseIcon color={colors.text} size={16} />
              </HudLayer>
            </LiquidGlass>
          </Pressable>
        </Animated.View>
      </Animated.View>

      <GlassSheet
        visible={activeSheet === 'sort'}
        title="Sort"
        onClose={() => setActiveSheet('none')}
      >
        <View style={styles.sortBody}>
          <View style={styles.chipWrap}>
            {SORT_OPTIONS.map((opt) => {
              const active = sortBy === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => {
                    setSortBy(opt.id);
                    setActiveSheet('none');
                  }}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </GlassSheet>

      <GlassSheet
        visible={activeSheet === 'sets'}
        title="Switch Set"
        maxHeightRatio={0.78}
        onClose={() => {
          setActiveSheet('none');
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
                  <Text numberOfLines={1} style={[styles.setRowName, active && styles.setRowNameActive]}>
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
  topBar: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
    fontWeight: '600',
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
  iconPill: {
    width: HUD_SLOT,
    height: HUD_SLOT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sortBody: {
    paddingTop: 6,
    paddingBottom: 10,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 38,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.sm,
    backgroundColor: colors.chipBg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: colors.surfaceActive,
    borderColor: colors.glassBorderActive,
  },
  chipText: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  chipTextActive: {
    color: colors.text,
    fontWeight: '600',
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
    fontSize: 15,
    paddingVertical: 0,
  },
  setListContent: {
    paddingBottom: 12,
  },
  setSectionTitle: {
    fontSize: 13,
    fontWeight: '700',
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
    fontWeight: '500',
    color: colors.text,
  },
  setRowNameActive: {
    fontWeight: '700',
  },
  setRowSub: {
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
    fontSize: 14,
  },
  emptyText: {
    color: colors.textSecondary,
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
    fontWeight: '600',
    color: colors.text,
  },
});
