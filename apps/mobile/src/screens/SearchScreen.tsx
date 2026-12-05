import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import Animated from 'react-native-reanimated';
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
import { cardSearchQuery, cardThumbUri } from '../services/cards';
import { latestPricesQuery } from '../services/prices';
import { fuzzyFilterSets } from '../services/search';
import { setsCatalogQuery } from '../services/sets';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { useHudSquish } from '../ui/HudMorph';
import { CloseIcon, ScanFrameIcon, SearchIcon } from '../ui/Icons';
import { GlassBackground, GlassScope, LiquidGlass } from '../ui/LiquidGlass';
import { colors, radii } from '../ui/theme';
import { useTransitionSettled } from '../ui/useTransitionSettled';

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
  const transitionSettled = useTransitionSettled();
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const trimmed = query.trim();
  const hasCardQuery = trimmed.length >= MIN_QUERY_LENGTH;

  useEffect(() => {
    if (transitionSettled) inputRef.current?.focus();
  }, [transitionSettled]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(hasCardQuery ? trimmed : ''), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [hasCardQuery, trimmed]);

  const { data: catalog } = useQuery(setsCatalogQuery);
  const { data: latestPrices } = useQuery(latestPricesQuery);
  const { data: cardResults, isFetching: cardsLoading } = useQuery(
    cardSearchQuery(debouncedQuery, latestPrices?.cards)
  );

  const matchingSets = useMemo(() => {
    if (!catalog) return [];
    return trimmed ? fuzzyFilterSets(catalog.all, trimmed, 12) : catalog.all.slice(0, 8);
  }, [catalog, trimmed]);

  const cards = useMemo(
    () => (hasCardQuery ? (cardResults?.data ?? []) : []),
    [cardResults?.data, hasCardQuery]
  );

  const resolveSelected = useCallback(
    (ids: ReadonlySet<string>) => cards.filter((card) => ids.has(card.id)).map(saveableCard),
    [cards]
  );
  useSelectionActions(useSaveActions(resolveSelected));

  const selecting = useSelection((s) => s.active);
  const clearSelection = useSelection((s) => s.clear);
  const pillSquish = useHudSquish(selecting);
  const closeSquish = useHudSquish(selecting);

  useEffect(() => {
    if (selecting) Keyboard.dismiss();
  }, [selecting]);

  const close = useCallback(() => {
    Keyboard.dismiss();
    router.back();
  }, [router]);

  const clear = useCallback(() => {
    setQuery('');
    inputRef.current?.focus();
  }, []);

  const openScanner = useCallback(() => {
    Keyboard.dismiss();
    router.replace('/card/scan');
  }, [router]);

  const barTop = insets.top + 8;

  return (
    <GlassScope style={styles.root}>
      <GlassBackground style={styles.fill}>
        <AmbientBackdrop />

        <View style={[styles.body, { paddingTop: barTop + SEARCH_PILL_HEIGHT + 18 }]}>
          {matchingSets.length > 0 ? (
            <View style={styles.sets}>
              <SetRail sets={matchingSets} />
            </View>
          ) : null}

          {!hasCardQuery ? null : cardsLoading && cards.length === 0 ? (
            <View style={styles.centered}>
              <ActivityIndicator size="small" color={colors.textSecondary} />
            </View>
          ) : cards.length === 0 ? (
            <View style={styles.centered}>
              <SearchIcon color="rgba(255, 255, 255, 0.14)" size={28} />
            </View>
          ) : (
            <CardGrid
              cards={cards}
              getThumbUri={cardThumbUri}
              pricesByCard={latestPrices?.cards}
              contentContainerStyle={[styles.grid, { paddingBottom: insets.bottom + 24 }]}
            />
          )}
        </View>
      </GlassBackground>

      <View style={[styles.bar, { top: barTop }]}>
        <Animated.View style={[styles.fill, pillSquish]}>
          <Pressable onPress={() => inputRef.current?.focus()} disabled={selecting}>
            <SearchPill swapped={selecting} swap={<SelectionActions style={styles.fill} />}>
              <TextInput
                ref={inputRef}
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
                <Pressable onPress={openScanner} hitSlop={10} accessibilityLabel="Scan card with camera">
                  <ScanFrameIcon color={colors.textSecondary} size={18} />
                </Pressable>
              )}
            </SearchPill>
          </Pressable>
        </Animated.View>

        <Animated.View style={closeSquish}>
          <Pressable
            onPress={selecting ? clearSelection : close}
            hitSlop={8}
            accessibilityLabel={selecting ? 'Cancel selection' : 'Close search'}
          >
            <LiquidGlass interactive radius={radii.pill} contentStyle={styles.closeCircle}>
              <CloseIcon color={colors.text} size={17} />
            </LiquidGlass>
          </Pressable>
        </Animated.View>
      </View>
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
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 90,
  },
  sets: {
    paddingBottom: 16,
  },
  bar: {
    position: 'absolute',
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  closeCircle: {
    width: SEARCH_PILL_HEIGHT,
    height: SEARCH_PILL_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
