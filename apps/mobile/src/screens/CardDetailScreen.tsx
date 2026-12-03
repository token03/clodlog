import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import type { CardRecord, CardSummary } from '../types/catalog';
import { getCardDetail, resolveAssetUrl } from '../services/cards';
import { getSetPrices, resolvePriceKeyForVariant } from '../services/prices';
import { InteractiveCard } from '../components/card/InteractiveCard';
import { CardInfo } from '../components/card/CardInfo';
import { PriceHistoryCard } from '../components/card/PriceHistoryCard';
import { resolveCardGlow, resolveHoloPreset } from '../components/card/holoPresets';
import { useCollectionStore } from '../stores/collectionStore';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { CheckCircleIcon, ChevronIcon, HeartIcon } from '../ui/Icons';
import { GlassBackground, GlassScope, LiquidGlass } from '../ui/LiquidGlass';
import { colors, radii } from '../ui/theme';

interface CardDetailScreenProps {
  cardId: string;
  previewUri?: string;
}

const VARIANT_LABELS: Record<string, string> = {
  std: 'Standard',
  ph: 'Reverse',
  sph: 'Poké Ball',
  mph: 'Master Ball',
};

function findCachedSummary(
  queryClient: ReturnType<typeof useQueryClient>,
  cardId: string
): CardSummary | undefined {
  for (const keyPrefix of [['cards'], ['card-search']] as const) {
    const entries = queryClient.getQueriesData<{ data?: CardSummary[] }>({
      queryKey: keyPrefix,
    });
    for (const [, cached] of entries) {
      const hit = cached?.data?.find((item) => item.id === cardId);
      if (hit) return hit;
    }
  }
  return undefined;
}

export function CardDetailScreen({ cardId, previewUri }: CardDetailScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { width: screenWidth } = useWindowDimensions();
  const [variantIndex, setVariantIndex] = useState(0);
  const [priceKeyOverride, setPriceKeyOverride] = useState<string | null>(null);

  const savedItem = useCollectionStore((s) => s.items[cardId]);
  const toggleCard = useCollectionStore((s) => s.toggleCard);

  const cachedSummary = useMemo(
    () => findCachedSummary(queryClient, cardId),
    [queryClient, cardId]
  );

  const { data: response, isLoading, error } = useQuery({
    queryKey: ['card', cardId],
    queryFn: () => getCardDetail(cardId),
  });

  const fullCard: CardRecord | undefined =
    response && 'data' in response ? response.data : undefined;
  const card = fullCard ?? cachedSummary;

  const { data: setPrices } = useQuery({
    queryKey: ['set-prices', card?.setId],
    queryFn: () => getSetPrices(card!.setId),
    enabled: Boolean(card?.setId),
    staleTime: 1000 * 60 * 30,
  });

  const variants = card?.variants ?? [];
  const activeVariant = variants[variantIndex] ?? variants[0];
  const cardPriceMap = card ? setPrices?.cards?.[card.id] : undefined;
  const activePriceKey =
    (priceKeyOverride && cardPriceMap?.[priceKeyOverride] ? priceKeyOverride : null) ??
    resolvePriceKeyForVariant(cardPriceMap, activeVariant?.variant);

  const frontUri = card ? resolveAssetUrl(activeVariant?.front) ?? card.images.large : null;
  const foilUri = resolveAssetUrl(activeVariant?.foil);
  const etchUri = resolveAssetUrl(activeVariant?.etch);
  const resolvedPreviewUri =
    previewUri ??
    resolveAssetUrl(activeVariant?.thumb) ??
    card?.images.small ??
    savedItem?.imageUri ??
    null;

  const activePreset = useMemo(
    () =>
      card
        ? resolveHoloPreset({
            foilType: activeVariant?.foilType,
            foilMask: activeVariant?.foilMask,
            variant: activeVariant?.variant,
            rarity: card.rarity,
            subtypes: card.subtypes,
            supertype: card.supertype,
            setId: card.setId,
            hasFoilMap: Boolean(foilUri),
            hasEtchMap: Boolean(etchUri),
          })
        : 'standard',
    [card, activeVariant, foilUri, etchUri]
  );

  const glow = useMemo(
    () => resolveCardGlow({ types: card?.types, preset: activePreset }),
    [card?.types, activePreset]
  );

  const stageScale = useSharedValue(0.95);
  const stageY = useSharedValue(12);

  useEffect(() => {
    const spring = { damping: 14, stiffness: 220, mass: 0.6 };
    stageScale.value = withSpring(1, spring);
    stageY.value = withSpring(0, spring);
  }, [stageScale, stageY]);

  const stageAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: stageY.value }, { scale: stageScale.value }],
  }));

  const bottomInset = Math.max(insets.bottom + 10, 18);

  if (!card && isLoading) {
    return (
      <GlassScope style={styles.root}>
        <GlassBackground style={styles.fill}>
          <AmbientBackdrop />
          <View style={styles.centered}>
            <ActivityIndicator size="small" color={colors.textSecondary} />
          </View>
        </GlassBackground>
        <View pointerEvents="box-none" style={[styles.bottomBar, { bottom: bottomInset }]}>
          <Pressable onPress={() => router.back()} hitSlop={8} accessibilityLabel="Go back">
            <LiquidGlass interactive radius={radii.pill} contentStyle={styles.backPill}>
              <ChevronIcon direction="left" color={colors.text} size={19} />
            </LiquidGlass>
          </Pressable>
        </View>
      </GlassScope>
    );
  }

  if ((!card && error) || !card || !frontUri) {
    return (
      <GlassScope style={styles.root}>
        <GlassBackground style={styles.fill}>
          <AmbientBackdrop />
          <View style={styles.centered}>
            <Text style={styles.errorText}>{cardId}</Text>
          </View>
        </GlassBackground>
        <View pointerEvents="box-none" style={[styles.bottomBar, { bottom: bottomInset }]}>
          <Pressable onPress={() => router.back()} hitSlop={8} accessibilityLabel="Go back">
            <LiquidGlass interactive radius={radii.pill} contentStyle={styles.backPill}>
              <ChevronIcon direction="left" color={colors.text} size={19} />
            </LiquidGlass>
          </Pressable>
        </View>
      </GlassScope>
    );
  }

  const cardWidth = Math.min(screenWidth - 52, 326);
  const isOwned = savedItem?.bucket === 'owned';
  const isWishlisted = savedItem?.bucket === 'wishlist';

  const handleSave = (bucket: 'owned' | 'wishlist') => {
    toggleCard({
      id: card.id,
      name: card.name,
      number: card.number,
      setId: card.setId,
      rarity: card.rarity,
      imageUri: resolveAssetUrl(activeVariant?.thumb) ?? card.images.small,
      bucket,
    });
  };

  return (
    <GlassScope style={styles.root}>
      <GlassBackground style={StyleSheet.absoluteFill}>
        <AmbientBackdrop glowRgb={glow.rgb} glowIntensity={0.16} />
      </GlassBackground>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 14, paddingBottom: bottomInset + 76 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Animated.View style={[styles.stage, stageAnimatedStyle]}>
          <InteractiveCard
            cardKey={`${card.id}-${activeVariant?.variant ?? 'base'}`}
            frontSource={frontUri}
            foilSource={foilUri}
            etchSource={etchUri}
            placeholderUri={resolvedPreviewUri}
            preset={activePreset}
            glowRgb={glow.rgb}
            width={cardWidth}
          />
        </Animated.View>

        {variants.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.pillRow}
          >
            {variants.map((v, idx) => {
              const selected = idx === variantIndex;
              return (
                <Pressable
                  key={v.variant}
                  onPress={() => {
                    setVariantIndex(idx);
                    setPriceKeyOverride(null);
                  }}
                >
                  <LiquidGlass
                    interactive
                    active={selected}
                    radius={radii.pill}
                    contentStyle={styles.pillInner}
                  >
                    <Text style={[styles.pillText, selected && styles.pillTextActive]}>
                      {VARIANT_LABELS[v.variant] ?? v.variant}
                    </Text>
                  </LiquidGlass>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {cardPriceMap && activePriceKey && setPrices ? (
          <PriceHistoryCard
            priceMap={cardPriceMap}
            epoch={setPrices.epoch}
            updated={setPrices.updated}
            activeKey={activePriceKey}
            onSelectKey={setPriceKeyOverride}
          />
        ) : null}

        {fullCard ? (
          <Animated.View entering={FadeIn.delay(60).duration(220)}>
            <CardInfo card={fullCard} />
          </Animated.View>
        ) : null}
      </ScrollView>

      <LinearGradient
        pointerEvents="none"
        colors={['rgba(6, 7, 11, 0.68)', 'rgba(6, 7, 11, 0)']}
        style={[styles.topScrim, { height: insets.top + 20 }]}
      />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(6, 7, 11, 0)', 'rgba(6, 7, 11, 0.78)']}
        style={[styles.bottomScrim, { height: bottomInset + 64 }]}
      />

      <View pointerEvents="box-none" style={[styles.bottomBar, { bottom: bottomInset }]}>
        <Pressable onPress={() => router.back()} hitSlop={8} accessibilityLabel="Go back">
          <LiquidGlass interactive radius={radii.pill} contentStyle={styles.backPill}>
            <ChevronIcon direction="left" color={colors.text} size={19} />
          </LiquidGlass>
        </Pressable>

        <LiquidGlass interactive radius={radii.pill} contentStyle={styles.actionIsland}>
          <Pressable
            onPress={() => handleSave('owned')}
            hitSlop={6}
            style={styles.islandBtn}
            accessibilityLabel={isOwned ? 'Remove from owned' : 'Mark as owned'}
          >
            <CheckCircleIcon
              size={20}
              color={isOwned ? colors.owned : colors.textSecondary}
              filled={isOwned}
            />
          </Pressable>
          <View style={styles.islandDivider} />
          <Pressable
            onPress={() => handleSave('wishlist')}
            hitSlop={6}
            style={styles.islandBtn}
            accessibilityLabel={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
          >
            <HeartIcon
              size={20}
              color={isWishlisted ? colors.danger : colors.textSecondary}
              filled={isWishlisted}
            />
          </Pressable>
        </LiquidGlass>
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
  topScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  bottomScrim: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
  bottomBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 20,
  },
  backPill: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionIsland: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    paddingHorizontal: 6,
  },
  islandBtn: {
    width: 42,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  islandDivider: {
    width: StyleSheet.hairlineWidth,
    height: 16,
    backgroundColor: colors.glassBorder,
  },
  content: {
    paddingHorizontal: 22,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorText: {
    color: colors.textMuted,
    fontSize: 13,
  },
  stage: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  pillRow: {
    gap: 6,
    paddingVertical: 12,
  },
  pillInner: {
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  pillTextActive: {
    color: colors.text,
    fontWeight: '600',
  },
});
