import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import type { CardSet } from '@clodlog/shared';
import { CardGrid } from '../card/CardGrid';
import { getCardsBySetId, searchCards } from '../../services/cards';
import { getLatestPrices } from '../../services/prices';
import { getSetsBySeries } from '../../services/sets';
import { AmbientBackdrop } from '../../ui/AmbientBackdrop';
import { CloseIcon, SearchIcon } from '../../ui/Icons';
import { GlassBackground, GlassScope, LiquidGlass } from '../../ui/LiquidGlass';
import { colors, radii } from '../../ui/theme';

interface SearchOverlayProps {
  visible: boolean;
  onClose: () => void;
}

export function SearchOverlay({ visible, onClose }: SearchOverlayProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  useEffect(() => {
    if (!visible) return;
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 60);
    return () => clearTimeout(focusTimer);
  }, [visible]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setDebouncedQuery('');
      return;
    }
    const timer = setTimeout(() => setDebouncedQuery(trimmed), 200);
    return () => clearTimeout(timer);
  }, [query]);

  const { data: setsBySeries } = useQuery({
    queryKey: ['sets'],
    queryFn: () => getSetsBySeries(),
    enabled: visible,
  });

  const { data: cardSearch, isFetching: cardsLoading } = useQuery({
    queryKey: ['card-search', debouncedQuery],
    queryFn: () => searchCards(debouncedQuery),
    enabled: visible && debouncedQuery.length >= 2,
    placeholderData: (prev) => prev,
  });

  const { data: latestPrices } = useQuery({
    queryKey: ['prices-latest'],
    queryFn: () => getLatestPrices(),
    enabled: visible,
    staleTime: 1000 * 60 * 30,
  });

  const allSets = useMemo<CardSet[]>(() => {
    if (!setsBySeries) return [];
    const list: CardSet[] = [];
    for (const series of Object.keys(setsBySeries).reverse()) {
      for (const s of [...(setsBySeries[series] ?? [])].reverse()) {
        list.push(s);
      }
    }
    return list;
  }, [setsBySeries]);

  const matchingSets = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allSets.slice(0, 8);
    return allSets
      .filter((s) => `${s.name} ${s.series} ${s.id}`.toLowerCase().includes(q))
      .slice(0, 12);
  }, [allSets, query]);

  const handleOpenSet = useCallback(
    (set: CardSet) => {
      void queryClient.prefetchQuery({
        queryKey: ['cards', { setId: set.id }],
        queryFn: () => getCardsBySetId(set.id),
      });
      onClose();
      setQuery('');
      router.push({
        pathname: '/card/search',
        params: { setId: set.id, setName: set.name },
      });
    },
    [onClose, queryClient, router]
  );

  const handleClose = useCallback(() => {
    setQuery('');
    onClose();
  }, [onClose]);

  if (!visible) return null;

  const trimmed = query.trim();
  const cards = trimmed.length >= 2 ? (cardSearch?.data ?? []) : [];
  const bottomInset = Math.max(insets.bottom + 10, 18);

  return (
    <Animated.View
      entering={FadeIn.duration(160)}
      exiting={FadeOut.duration(130)}
      style={styles.overlay}
    >
      <GlassScope style={styles.root}>
        <GlassBackground style={styles.fill}>
          <AmbientBackdrop />

          <View style={[styles.body, { paddingTop: insets.top + 12 }]}>
            {matchingSets.length > 0 ? (
              <View style={styles.setsSection}>
                <Text style={styles.sectionLabel}>
                  {trimmed.length > 0 ? 'Sets' : 'Latest Sets'}
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={styles.setsRow}
                >
                  {matchingSets.map((set) => (
                    <Pressable
                      key={set.id}
                      onPress={() => handleOpenSet(set)}
                      style={({ pressed }) => [styles.setChip, pressed && styles.pressed]}
                    >
                      <ExpoImage
                        source={{ uri: set.images.logo }}
                        style={styles.setLogo}
                        contentFit="contain"
                        cachePolicy="memory-disk"
                        recyclingKey={set.id}
                      />
                      <Text numberOfLines={1} style={styles.setChipName}>
                        {set.name}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            <View style={styles.cardsSection}>
              {trimmed.length < 2 ? (
                <View style={styles.hintWrap}>
                  <Text style={styles.hintText}>Type a Pokémon, trainer, or set name</Text>
                </View>
              ) : cardsLoading && cards.length === 0 ? (
                <View style={styles.hintWrap}>
                  <ActivityIndicator size="small" color={colors.textSecondary} />
                </View>
              ) : cards.length === 0 ? (
                <View style={styles.hintWrap}>
                  <Text style={styles.hintText}>No matching cards</Text>
                </View>
              ) : (
                <>
                  <Text style={[styles.sectionLabel, styles.cardsLabel]}>Cards</Text>
                  <CardGrid
                    cards={cards}
                    pricesByCard={latestPrices?.cards}
                    numColumns={3}
                    rowSpacing={8}
                    columnSpacing={8}
                    contentContainerStyle={{
                      paddingHorizontal: 12,
                      paddingBottom: bottomInset + 76,
                    }}
                  />
                </>
              )}
            </View>
          </View>
        </GlassBackground>

        <KeyboardAvoidingView
          pointerEvents="box-none"
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.barOverlay}
        >
          <View pointerEvents="box-none" style={[styles.barWrap, { paddingBottom: bottomInset }]}>
            <View style={styles.barRow}>
              <LiquidGlass radius={radii.pill} style={styles.searchFlex} contentStyle={styles.searchInner}>
                <SearchIcon color={colors.textSecondary} size={16} />
                <TextInput
                  ref={inputRef}
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Search cards or sets"
                  placeholderTextColor={colors.textMuted}
                  returnKeyType="search"
                  autoCorrect={false}
                  style={styles.searchInput}
                />
                {query.length > 0 ? (
                  <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityLabel="Clear search">
                    <CloseIcon color={colors.textSecondary} size={15} />
                  </Pressable>
                ) : null}
              </LiquidGlass>

              <Pressable onPress={handleClose} hitSlop={8} accessibilityLabel="Close search">
                <LiquidGlass interactive radius={radii.pill} contentStyle={styles.cancelPill}>
                  <CloseIcon color={colors.text} size={17} />
                </LiquidGlass>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </GlassScope>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 50,
    backgroundColor: colors.bg,
  },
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
  setsSection: {
    gap: 10,
    paddingBottom: 14,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
    paddingHorizontal: 16,
  },
  setsRow: {
    paddingHorizontal: 16,
    gap: 10,
  },
  setChip: {
    width: 118,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: radii.md,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
    alignItems: 'center',
    gap: 6,
  },
  pressed: {
    opacity: 0.7,
  },
  setLogo: {
    width: 84,
    height: 30,
  },
  setChipName: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  cardsSection: {
    flex: 1,
  },
  cardsLabel: {
    marginBottom: 8,
  },
  hintWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 90,
  },
  hintText: {
    fontSize: 14,
    color: colors.textMuted,
  },
  barOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'flex-end',
    zIndex: 20,
  },
  barWrap: {
    paddingHorizontal: 14,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchFlex: {
    flex: 1,
  },
  searchInner: {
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
  cancelPill: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
