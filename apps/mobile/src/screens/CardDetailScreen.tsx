import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Pressable,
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
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import type { CardRecord, CardSummary } from '../types/catalog';
import { assetUrl, cardDetailQuery, resolveCardTextures } from '../services/cards';
import type { CardLinkInput } from '../services/links';
import {
  buildPriceChartData,
  formatPercentChange,
  formatPrice,
  getPrimaryPriceCents,
  latestPricesQuery,
  resolvePriceKeyForVariant,
  setPricesQuery,
} from '../services/prices';
import { setsCatalogQuery } from '../services/sets';
import { CardDetailSheet } from '../components/card/CardDetailSheet';
import { InteractiveCard } from '../components/card/InteractiveCard';
import { CardInfo } from '../components/card/CardInfo';
import { CardMarketLinks } from '../components/card/CardMarketLinks';
import { PriceHistoryCard } from '../components/card/PriceHistoryCard';
import { resolveCardGlow, resolveHoloPreset } from '../components/card/holoPresets';
import { CollectionChips } from '../components/collection/CollectionChips';
import { CollectionPickerSheet } from '../components/collection/CollectionPickerSheet';
import {
  isDefaultCollection,
  saveableCard,
  useCardMembership,
  useCollectionStore,
  type CollectionKind,
} from '../stores/collectionStore';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { CardAuraBackdrop } from '../ui/CardAuraBackdrop';
import { hapticTap } from '../ui/haptics';
import { usePresentSheet } from '../ui/SheetHost';
import { useTransitionSettled } from '../ui/useTransitionSettled';
import { CardsIcon, CheckCircleIcon, ChevronIcon, HeartIcon } from '../ui/Icons';
import { GlassBackground, GlassScope, LiquidGlass } from '../ui/LiquidGlass';
import { colors, fonts, radii } from '../ui/theme';

interface CardDetailScreenProps {
  cardId: string;
  previewUri?: string;
}

const CARD_ASPECT_RATIO = 1024 / 733;
const TOP_BAR_HEIGHT = 44;

const VARIANT_LABELS: Record<string, string> = {
  std: 'Standard',
  ph: 'Reverse',
  sph: 'Poké Ball',
  mph: 'Master Ball',
};

interface ActionToggleButtonProps {
  active: boolean;
  accentColor: string;
  onPress: () => void;
  accessibilityLabel: string;
  children: ReactNode;
}

function ActionToggleButton({
  active,
  accentColor,
  onPress,
  accessibilityLabel,
  children,
}: ActionToggleButtonProps) {
  const iconScale = useSharedValue(1);
  const ringScale = useSharedValue(0.5);
  const ringOpacity = useSharedValue(0);
  const prevActive = useRef(active);

  useEffect(() => {
    if (prevActive.current === active) return;
    prevActive.current = active;
    if (active) {
      iconScale.value = withSequence(
        withTiming(0.76, { duration: 70, easing: Easing.out(Easing.quad) }),
        withSpring(1.24, { damping: 10, stiffness: 420, mass: 0.45 }),
        withSpring(1, { damping: 14, stiffness: 260, mass: 0.55 })
      );
      ringScale.value = 0.55;
      ringOpacity.value = 0.6;
      ringScale.value = withTiming(1.75, { duration: 360, easing: Easing.out(Easing.cubic) });
      ringOpacity.value = withTiming(0, { duration: 360, easing: Easing.out(Easing.quad) });
    } else {
      iconScale.value = withSequence(
        withTiming(0.84, { duration: 70 }),
        withSpring(1, { damping: 16, stiffness: 300, mass: 0.5 })
      );
    }
  }, [active, iconScale, ringOpacity, ringScale]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: iconScale.value }],
  }));

  const ringStyle = useAnimatedStyle(() => ({
    opacity: ringOpacity.value,
    transform: [{ scale: ringScale.value }],
  }));

  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      style={styles.islandBtn}
      accessibilityLabel={accessibilityLabel}
    >
      <Animated.View
        pointerEvents="none"
        style={[styles.burstRing, { borderColor: accentColor }, ringStyle]}
      />
      <Animated.View style={iconStyle}>{children}</Animated.View>
    </Pressable>
  );
}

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
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [variantIndex, setVariantIndex] = useState(0);
  const [priceKeyOverride, setPriceKeyOverride] = useState<string | null>(null);
  const [priceMarket, setPriceMarket] = useState<'en' | 'jp'>('en');
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const transitionSettled = useTransitionSettled();
  const [chromeMounted, setChromeMounted] = useState(false);

  const membership = useCardMembership(cardId);
  const markCards = useCollectionStore((s) => s.markCards);
  const presentSheet = usePresentSheet();

  const cachedSummary = useMemo(
    () => findCachedSummary(queryClient, cardId),
    [queryClient, cardId]
  );

  const { data: response, isLoading } = useQuery(cardDetailQuery(cardId));
  const fullCard: CardRecord | undefined = response?.data;
  const card = fullCard ?? cachedSummary;

  const { data: setPrices } = useQuery({
    ...setPricesQuery(card?.setId ?? ''),
    enabled: Boolean(card?.setId),
  });
  const { data: latestPrices } = useQuery(latestPricesQuery);
  const { data: catalog } = useQuery(setsCatalogQuery);

  const currentSet = card ? catalog?.byId.get(card.setId) : undefined;
  const setName = currentSet?.name ?? null;

  const variants = card?.variants ?? [];
  const activeVariant = variants[variantIndex] ?? variants[0];
  const enPriceMap = card ? setPrices?.cards?.[card.id] : undefined;
  const jpPriceMap = card ? setPrices?.jpCards?.[card.id] : undefined;
  const jpMeta = card ? setPrices?.jpMeta?.[card.id] : undefined;
  const hasEnPrices = Boolean(enPriceMap && Object.keys(enPriceMap).length > 0);
  const hasJpPrices = Boolean(jpPriceMap && Object.keys(jpPriceMap).length > 0);
  const resolvedMarket: 'en' | 'jp' =
    priceMarket === 'jp' && hasJpPrices
      ? 'jp'
      : hasEnPrices
        ? 'en'
        : hasJpPrices
          ? 'jp'
          : 'en';
  const cardPriceMap = resolvedMarket === 'jp' ? jpPriceMap : enPriceMap;
  const activePriceKey =
    (priceKeyOverride && cardPriceMap?.[priceKeyOverride] ? priceKeyOverride : null) ??
    resolvePriceKeyForVariant(cardPriceMap, activeVariant?.variant);
  const activePriceSeries = activePriceKey ? cardPriceMap?.[activePriceKey] : undefined;
  const headlinePriceCents =
    activePriceSeries?.m ??
    (resolvedMarket === 'en' && card ? getPrimaryPriceCents(latestPrices?.cards[card.id]) : null);
  const activeProductId =
    activePriceSeries?.p ??
    (cardPriceMap ? Object.values(cardPriceMap)[0]?.p : null) ??
    null;
  const enMetaLabel = useMemo(() => {
    if (!card) return null;
    const code = (currentSet?.ptcgoCode || card.setId).toUpperCase();
    const total = currentSet?.printedTotal || currentSet?.total;
    const numPart = total ? `${card.number}/${total}` : card.number;
    return `${code} · ${numPart}`;
  }, [card, currentSet]);
  const jpMetaLabel = jpMeta
    ? [jpMeta.g, jpMeta.n].filter(Boolean).join(' · ')
    : null;
  const activeMarketMetaLabel = resolvedMarket === 'jp' ? jpMetaLabel : enMetaLabel;

  const peekDelta = useMemo(() => {
    if (!activePriceSeries || !setPrices || activePriceSeries.h.length < 2) return null;
    const summary = buildPriceChartData(
      activePriceSeries,
      setPrices.epoch,
      setPrices.updated,
      'ALL'
    );
    if (summary.points.length < 2 || summary.deltaCents === 0) return null;
    return {
      label: formatPercentChange(summary.deltaPct),
      isDown: summary.deltaCents < 0,
    };
  }, [activePriceSeries, setPrices]);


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
            hasFoilMap: Boolean(activeVariant?.foil),
            hasEtchMap: Boolean(activeVariant?.etch),
          })
        : 'standard',
    [card, activeVariant]
  );

  const glow = useMemo(
    () => resolveCardGlow({ types: card?.types, preset: activePreset }),
    [card?.types, activePreset]
  );

  const stageScale = useSharedValue(0.95);
  const stageY = useSharedValue(14);
  const sheetProgress = useSharedValue(0);
  const cardTiltX = useSharedValue(-0.2);
  const cardTiltY = useSharedValue(-0.06);

  useEffect(() => {
    const spring = { damping: 16, stiffness: 240, mass: 0.62 };
    stageScale.value = withSpring(1, spring);
    stageY.value = withSpring(0, spring);
    cardTiltX.value = withDelay(
      60,
      withSpring(0, { damping: 11, stiffness: 120, mass: 0.7 })
    );
    cardTiltY.value = withDelay(
      60,
      withSpring(0, { damping: 11, stiffness: 120, mass: 0.7 })
    );
  }, [cardTiltX, cardTiltY, stageScale, stageY]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setChromeMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!sheetExpanded) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSheetExpanded(false);
      return true;
    });
    return () => sub.remove();
  }, [sheetExpanded]);

  const stageAnimatedStyle = useAnimatedStyle(() => {
    const recessionScale = interpolate(sheetProgress.value, [0, 1], [1, 0.86], Extrapolation.CLAMP);
    const recessionY = interpolate(sheetProgress.value, [0, 1], [0, -24], Extrapolation.CLAMP);
    const recessionOpacity = interpolate(sheetProgress.value, [0, 1], [1, 0.52], Extrapolation.CLAMP);
    return {
      opacity: recessionOpacity,
      transform: [
        { translateY: stageY.value + recessionY },
        { scale: stageScale.value * recessionScale },
      ],
    };
  });

  const variantBarAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(sheetProgress.value, [0, 0.35], [1, 0], Extrapolation.CLAMP),
  }));

  const scrimAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(sheetProgress.value, [0, 1], [0, 0.32], Extrapolation.CLAMP),
  }));

  const topBarTop = insets.top + 8;

  if (!activeVariant && isLoading) {
    return (
      <GlassScope style={styles.root}>
        <GlassBackground style={styles.fill}>
          <AmbientBackdrop />
          <View style={styles.centered}>
            <ActivityIndicator size="small" color={colors.textSecondary} />
          </View>
        </GlassBackground>
        <View pointerEvents="box-none" style={[styles.topBar, { top: topBarTop }]}>
          <Pressable onPress={() => router.back()} hitSlop={8} accessibilityLabel="Go back">
            <LiquidGlass interactive radius={radii.pill} contentStyle={styles.backPill}>
              <ChevronIcon direction="left" color={colors.text} size={19} />
            </LiquidGlass>
          </Pressable>
        </View>
      </GlassScope>
    );
  }

  if (!card || !activeVariant) {
    return (
      <GlassScope style={styles.root}>
        <GlassBackground style={styles.fill}>
          <AmbientBackdrop />
          <View style={styles.centered}>
            <Text style={styles.errorText}>{cardId}</Text>
          </View>
        </GlassBackground>
        <View pointerEvents="box-none" style={[styles.topBar, { top: topBarTop }]}>
          <Pressable onPress={() => router.back()} hitSlop={8} accessibilityLabel="Go back">
            <LiquidGlass interactive radius={radii.pill} contentStyle={styles.backPill}>
              <ChevronIcon direction="left" color={colors.text} size={19} />
            </LiquidGlass>
          </Pressable>
        </View>
      </GlassScope>
    );
  }

  const peekHeight = 86 + Math.max(insets.bottom, 12);
  const stageTop = topBarTop + TOP_BAR_HEIGHT - 2;
  const stageBottomOffset = peekHeight + 18;
  const expandedTop = topBarTop + TOP_BAR_HEIGHT + 10;
  const expandedHeight = Math.max(peekHeight + 180, screenHeight - expandedTop);
  const stageAvailableHeight = Math.max(220, screenHeight - stageTop - stageBottomOffset);

  const hasVariants = variants.length > 1;
  const variantReserve = hasVariants ? 48 : 0;
  const maxCardHeight = Math.max(180, stageAvailableHeight - variantReserve - 20);
  const cardWidth = Math.min(
    screenWidth - 44,
    342,
    Math.floor(maxCardHeight / CARD_ASPECT_RATIO)
  );
  const cardHeight = Math.round(cardWidth * CARD_ASPECT_RATIO);
  const cardCenterY = stageTop + (stageAvailableHeight - variantReserve) * 0.5;

  const isOwned = membership?.owned ?? false;
  const isWishlisted = membership?.wanted ?? false;
  const inCustomLists = Boolean(
    membership?.collectionIds.some((id) => !isDefaultCollection(id))
  );
  const headerPriceLabel = formatPrice(headlinePriceCents);
  const sheetSubtitle = [setName, `#${card.number}`].filter(Boolean).join(' · ');

  const metaItems = [
    card.hp ? `${card.hp} HP` : null,
    fullCard?.artist ? `Illus. ${fullCard.artist.replace(/\s+/g, ' ')}` : null,
    fullCard?.regulationMark ? `Reg. ${fullCard.regulationMark}` : null,
  ].filter(Boolean) as string[];

  const textures = resolveCardTextures(activeVariant);
  const resolvedPreviewUri = previewUri ?? assetUrl(activeVariant.thumb);
  const savedCard = saveableCard({ ...card, thumb: activeVariant.thumb });
  const linkTarget: CardLinkInput =
    resolvedMarket === 'jp' && jpMeta
      ? { market: 'jp', name: card.name, jp: jpMeta, tcgplayerProductId: activeProductId }
      : {
          market: 'en',
          name: card.name,
          number: card.number,
          set: currentSet,
          tcgplayerProductId: activeProductId,
        };

  const toggleMark = (kind: CollectionKind, marked: boolean) => {
    hapticTap();
    markCards([savedCard], kind, !marked);
  };

  const openCollectionPicker = () =>
    presentSheet((close) => <CollectionPickerSheet cards={[savedCard]} onClose={close} />);

  return (
    <GlassScope style={styles.root}>
      <GlassBackground style={StyleSheet.absoluteFill}>
        <CardAuraBackdrop
          glowRgb={glow.rgb}
          imageUri={resolvedPreviewUri}
          cardCenterY={cardCenterY}
          cardWidth={cardWidth}
          cardHeight={cardHeight}
          tiltX={cardTiltX}
          tiltY={cardTiltY}
          sheetProgress={sheetProgress}
        />

        <Animated.View
          pointerEvents={sheetExpanded ? 'none' : 'box-none'}
          style={[
            styles.stageShell,
            { top: stageTop, bottom: stageBottomOffset },
            stageAnimatedStyle,
          ]}
        >
          <InteractiveCard
            cardKey={`${card.id}-${activeVariant?.variant ?? 'base'}`}
            frontSource={textures.front}
            foilSource={textures.foil}
            etchSource={textures.etch}
            placeholderUri={resolvedPreviewUri}
            preset={activePreset}
            glowRgb={glow.rgb}
            width={cardWidth}
            freeInspect
            sharedTiltX={cardTiltX}
            sharedTiltY={cardTiltY}
            effectsReady={transitionSettled}
          />

          {hasVariants ? (
            <Animated.View style={[styles.variantBar, variantBarAnimatedStyle]}>
              {variants.map((v, idx) => {
                const selected = idx === variantIndex;
                return (
                  <Pressable
                    key={v.variant}
                    onPress={() => {
                      setVariantIndex(idx);
                      setPriceKeyOverride(null);
                    }}
                    hitSlop={6}
                    style={[styles.variantTab, selected && styles.variantTabActive]}
                  >
                    <Text style={[styles.variantText, selected && styles.variantTextActive]}>
                      {VARIANT_LABELS[v.variant] ?? v.variant}
                    </Text>
                  </Pressable>
                );
              })}
            </Animated.View>
          ) : null}
        </Animated.View>
      </GlassBackground>

      <LinearGradient
        pointerEvents="none"
        colors={['rgba(6, 7, 11, 0.34)', 'rgba(6, 7, 11, 0)']}
        style={[styles.topScrim, { height: insets.top + 30 }]}
      />

      <Animated.View
        pointerEvents={sheetExpanded ? 'auto' : 'none'}
        style={[styles.sheetScrim, scrimAnimatedStyle]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => setSheetExpanded(false)}
          accessibilityLabel="Collapse card details"
        />
      </Animated.View>

      {chromeMounted ? (
        <>
          <View pointerEvents="box-none" style={[styles.topBar, { top: topBarTop }]}>
            <Pressable onPress={() => router.back()} hitSlop={8} accessibilityLabel="Go back">
              <LiquidGlass interactive radius={radii.pill} contentStyle={styles.backPill}>
                <ChevronIcon direction="left" color={colors.text} size={19} />
              </LiquidGlass>
            </Pressable>

            <LiquidGlass interactive radius={radii.pill} contentStyle={styles.actionIsland}>
              <ActionToggleButton
                active={isOwned}
                accentColor={colors.owned}
                onPress={() => toggleMark('owned', isOwned)}
                accessibilityLabel={isOwned ? 'Remove from owned' : 'Mark as owned'}
              >
                <CheckCircleIcon
                  size={19}
                  color={isOwned ? colors.owned : colors.textSecondary}
                  filled={isOwned}
                />
              </ActionToggleButton>
              <View style={styles.islandDivider} />
              <ActionToggleButton
                active={isWishlisted}
                accentColor={colors.danger}
                onPress={() => toggleMark('wishlist', isWishlisted)}
                accessibilityLabel={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
              >
                <HeartIcon
                  size={19}
                  color={isWishlisted ? colors.danger : colors.textSecondary}
                  filled={isWishlisted}
                />
              </ActionToggleButton>
              <View style={styles.islandDivider} />
              <ActionToggleButton
                active={inCustomLists}
                accentColor={colors.text}
                onPress={openCollectionPicker}
                accessibilityLabel="Lists"
              >
                <CardsIcon size={19} color={inCustomLists ? colors.text : colors.textSecondary} />
              </ActionToggleButton>
            </LiquidGlass>
          </View>

          <CardDetailSheet
            peekHeight={peekHeight}
            expandedHeight={expandedHeight}
            bottomInset={insets.bottom}
            progress={sheetProgress}
            expanded={sheetExpanded}
            onExpandedChange={setSheetExpanded}
            title={card.name}
            subtitle={sheetSubtitle}
            peekPrice={headerPriceLabel || null}
            peekDelta={peekDelta}
            peekFallbackRight={card.hp ? `${card.hp} HP` : null}
          >
            {transitionSettled || sheetExpanded ? (
              <>
                {cardPriceMap && activePriceKey && setPrices ? (
                  <PriceHistoryCard
                    hideTopBorder
                    priceMap={cardPriceMap}
                    epoch={setPrices.epoch}
                    updated={setPrices.updated}
                    activeKey={activePriceKey}
                    onSelectKey={setPriceKeyOverride}
                    market={resolvedMarket}
                    hasEn={hasEnPrices}
                    hasJp={hasJpPrices}
                    marketMetaLabel={activeMarketMetaLabel}
                    onSelectMarket={(next) => {
                      setPriceMarket(next);
                      setPriceKeyOverride(null);
                    }}
                    rightAccessory={
                      <CardMarketLinks target={linkTarget} />
                    }
                  />
                ) : (
                  <View style={styles.unpricedBar}>
                    <Text style={styles.unpricedLabel}>No market data</Text>
                    <CardMarketLinks target={linkTarget} />
                  </View>
                )}

                <CollectionChips cardId={card.id} onEdit={openCollectionPicker} />

                {fullCard ? <CardInfo card={fullCard} /> : null}

                {card.rarity || metaItems.length > 0 ? (
                  <View style={styles.metaFooter}>
                    {card.rarity ? (
                      <Text style={styles.metaFooterRarity} numberOfLines={1}>
                        {card.rarity}
                      </Text>
                    ) : null}
                    {metaItems.length > 0 ? (
                      <Text style={styles.metaFooterText} numberOfLines={1}>
                        {metaItems.join(' · ')}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </>
            ) : null}
          </CardDetailSheet>
        </>
      ) : null}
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
    zIndex: 10,
  },
  sheetScrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#040509',
    zIndex: 20,
  },
  topBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 35,
  },
  backPill: {
    width: TOP_BAR_HEIGHT,
    height: TOP_BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionIsland: {
    flexDirection: 'row',
    alignItems: 'center',
    height: TOP_BAR_HEIGHT,
    paddingHorizontal: 5,
  },
  islandBtn: {
    width: 40,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  burstRing: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderRadius: radii.pill,
    borderWidth: 1.75,
  },
  islandDivider: {
    width: StyleSheet.hairlineWidth,
    height: 16,
    backgroundColor: colors.glassBorder,
  },
  stageShell: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  variantBar: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 22,
    marginTop: 14,
  },
  variantTab: {
    paddingVertical: 5,
    borderBottomWidth: 1.5,
    borderBottomColor: 'transparent',
  },
  variantTabActive: {
    borderBottomColor: colors.text,
  },
  variantText: {
    fontSize: 12.5,
    fontFamily: fonts.medium,
    color: colors.textMuted,
  },
  variantTextActive: {
    color: colors.text,
    fontFamily: fonts.semibold,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorText: {
    color: colors.textMuted,
    fontFamily: fonts.regular,
    fontSize: 13,
  },
  unpricedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
  },
  unpricedLabel: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.textMuted,
  },
  metaFooter: {
    gap: 4,
    paddingTop: 14,
    paddingBottom: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  metaFooterRarity: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    color: colors.textSecondary,
  },
  metaFooterText: {
    fontFamily: fonts.regular,
    fontSize: 12,
    color: colors.textMuted,
  },
});
