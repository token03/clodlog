import { useCallback, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn } from 'react-native-reanimated';
import type { CardSet } from '@clodlog/shared';
import type { CardSummary } from '../types/catalog';
import { CardGrid } from '../components/card/CardGrid';
import { getCardsBySetId } from '../services/cards';
import { getLatestPrices, getPrimaryPriceCents } from '../services/prices';
import { getSetsBySeries } from '../services/sets';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { GlassSheet } from '../ui/GlassSheet';
import { ChevronIcon, CloseIcon, SearchIcon, SortIcon } from '../ui/Icons';
import { GlassBackground, GlassScope, LiquidGlass } from '../ui/LiquidGlass';
import { colors, radii } from '../ui/theme';

type SortKey = 'price-desc' | 'number-desc' | 'number-asc' | 'rarity-desc' | 'name-asc';
type ActiveSheet = 'none' | 'sort' | 'sets';

const DEFAULT_SORT: SortKey = 'price-desc';

const SORT_OPTIONS: readonly { id: SortKey; label: string }[] = [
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
  sort: SortKey,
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
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const searchInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const { setId, setName } = useLocalSearchParams<{ setId: string; setName?: string }>();

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [setFilterQuery, setSetFilterQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>(DEFAULT_SORT);
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>('none');

  const { data, isLoading, error } = useQuery({
    queryKey: ['cards', { setId }],
    queryFn: () => getCardsBySetId(setId),
    enabled: !!setId,
  });

  const { data: setsBySeries } = useQuery({
    queryKey: ['sets'],
    queryFn: () => getSetsBySeries(),
  });

  const { data: latestPrices } = useQuery({
    queryKey: ['prices-latest'],
    queryFn: () => getLatestPrices(),
    staleTime: 1000 * 60 * 30,
  });

  const cards = data?.data ?? [];

  const setSections = useMemo(() => {
    if (!setsBySeries) return [];
    const q = setFilterQuery.trim().toLowerCase();
    return Object.keys(setsBySeries)
      .reverse()
      .map((series) => {
        const items = [...(setsBySeries[series] ?? [])].reverse().filter((s) => {
          if (!q) return true;
          return `${s.name} ${series} ${s.id}`.toLowerCase().includes(q);
        });
        return { title: series, data: items };
      })
      .filter((section) => section.data.length > 0);
  }, [setsBySeries, setFilterQuery]);

  const hasCustomSort = sortBy !== DEFAULT_SORT;

  const filteredCards = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = q
      ? cards.filter((c) => {
          const hay = `${c.name} ${c.number} ${c.rarity ?? ''}`.toLowerCase();
          return hay.includes(q);
        })
      : cards;
    return [...list].sort((a, b) => compareCards(a, b, sortBy, latestPrices?.cards));
  }, [cards, searchText, sortBy, latestPrices?.cards]);

  const handleSelectSet = useCallback(
    (nextSet: CardSet) => {
      setActiveSheet('none');
      setSetFilterQuery('');
      if (nextSet.id === setId) return;
      setSearchText('');
      void queryClient.prefetchQuery({
        queryKey: ['cards', { setId: nextSet.id }],
        queryFn: () => getCardsBySetId(nextSet.id),
      });
      router.setParams({ setId: nextSet.id, setName: nextSet.name });
    },
    [queryClient, router, setId]
  );

  const openSearch = useCallback(() => {
    setActiveSheet('none');
    setSearchOpen(true);
    setTimeout(() => searchInputRef.current?.focus(), 40);
  }, []);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
  }, []);

  const bottomInset = Math.max(insets.bottom + 10, 18);

  return (
    <GlassScope style={styles.root}>
      <GlassBackground style={styles.fill}>
        <AmbientBackdrop />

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
          <Animated.View key={setId} entering={FadeIn.duration(180)} style={styles.fill}>
            <CardGrid
              cards={filteredCards}
              pricesByCard={latestPrices?.cards}
              numColumns={3}
              rowSpacing={8}
              columnSpacing={8}
              contentContainerStyle={{
                paddingHorizontal: 10,
                paddingTop: insets.top + 10,
                paddingBottom: bottomInset + 68,
              }}
            />
          </Animated.View>
        )}

        <LinearGradient
          pointerEvents="none"
          colors={['rgba(6, 7, 11, 0.72)', 'rgba(6, 7, 11, 0)']}
          style={[styles.topFeather, { height: insets.top + 22 }]}
        />
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(6, 7, 11, 0)', 'rgba(6, 7, 11, 0.76)']}
          style={[styles.bottomFeather, { height: bottomInset + 68 }]}
        />
      </GlassBackground>

      {activeSheet === 'none' ? (
        <KeyboardAvoidingView
          pointerEvents="box-none"
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.bottomOverlay}
        >
          <View pointerEvents="box-none" style={[styles.bottomBarWrap, { paddingBottom: bottomInset }]}>
            {searchOpen ? (
              <View style={styles.bottomRow}>
                <LiquidGlass radius={radii.pill} style={styles.flexPill} contentStyle={styles.searchPillInner}>
                  <SearchIcon color={colors.textSecondary} size={16} />
                  <TextInput
                    ref={searchInputRef}
                    value={searchText}
                    onChangeText={setSearchText}
                    placeholder={`Search ${setName ?? 'set'}`}
                    placeholderTextColor={colors.textMuted}
                    returnKeyType="search"
                    autoCorrect={false}
                    onSubmitEditing={closeSearch}
                    style={styles.searchInput}
                  />
                  {searchText.length > 0 ? (
                    <Pressable onPress={() => setSearchText('')} hitSlop={10} accessibilityLabel="Clear search">
                      <CloseIcon color={colors.textSecondary} size={15} />
                    </Pressable>
                  ) : null}
                </LiquidGlass>

                <Pressable onPress={closeSearch} hitSlop={8} accessibilityLabel="Close search">
                  <LiquidGlass interactive radius={radii.pill} contentStyle={styles.donePill}>
                    <Text style={styles.doneText}>Done</Text>
                  </LiquidGlass>
                </Pressable>
              </View>
            ) : (
              <View style={styles.bottomRow}>
                <Pressable onPress={() => router.back()} hitSlop={8} accessibilityLabel="Go back">
                  <LiquidGlass interactive radius={radii.pill} contentStyle={styles.iconPill}>
                    <ChevronIcon direction="left" color={colors.text} size={19} />
                  </LiquidGlass>
                </Pressable>

                <Pressable
                  onPress={() => setActiveSheet('sets')}
                  style={styles.flexPill}
                  accessibilityLabel="Switch set"
                >
                  <LiquidGlass interactive radius={radii.pill} contentStyle={styles.setPickerInner}>
                    <Text numberOfLines={1} style={styles.setPickerTitle}>
                      {searchText.trim().length > 0 ? `“${searchText.trim()}”` : setName ?? 'Select set'}
                    </Text>
                    <ChevronIcon direction="down" color={colors.textSecondary} size={15} />
                  </LiquidGlass>
                </Pressable>

                <Pressable onPress={openSearch} hitSlop={8} accessibilityLabel="Search cards in set">
                  <LiquidGlass
                    interactive
                    active={searchText.trim().length > 0}
                    radius={radii.pill}
                    contentStyle={styles.iconPill}
                  >
                    <SearchIcon
                      color={searchText.trim().length > 0 ? colors.text : colors.textSecondary}
                      size={17}
                    />
                  </LiquidGlass>
                </Pressable>

                <Pressable
                  onPress={() => setActiveSheet('sort')}
                  hitSlop={8}
                  accessibilityLabel="Sort cards"
                >
                  <LiquidGlass
                    interactive
                    active={hasCustomSort}
                    radius={radii.pill}
                    contentStyle={styles.iconPill}
                  >
                    <SortIcon
                      color={hasCustomSort ? colors.text : colors.textSecondary}
                      size={17}
                    />
                    {hasCustomSort ? <View style={styles.activeDot} /> : null}
                  </LiquidGlass>
                </Pressable>
              </View>
            )}
          </View>
        </KeyboardAvoidingView>
      ) : null}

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
  topFeather: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  bottomFeather: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
  bottomOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'flex-end',
    zIndex: 20,
  },
  bottomBarWrap: {
    paddingHorizontal: 14,
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconPill: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeDot: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 6,
    height: 6,
    borderRadius: 99,
    backgroundColor: colors.accentGlow,
  },
  flexPill: {
    flex: 1,
  },
  setPickerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 48,
    paddingHorizontal: 16,
    gap: 8,
  },
  setPickerTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  searchPillInner: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    paddingHorizontal: 15,
    gap: 9,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
    paddingVertical: 0,
  },
  donePill: {
    height: 48,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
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
    borderRadius: radii.pill,
    backgroundColor: colors.chipBg,
    borderWidth: 1,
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
    fontVariant: ['tabular-nums'],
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
