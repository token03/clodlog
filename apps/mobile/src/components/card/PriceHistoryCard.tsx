import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import type { CardVariantPriceMap } from '../../types/catalog';
import {
  buildPriceChartData,
  formatPercentChange,
  formatPrice,
  PRICE_VARIANT_LABELS,
  type PriceRangeKey,
} from '../../services/prices';
import { colors } from '../../ui/theme';

const RANGES: readonly PriceRangeKey[] = ['1M', '3M', '1Y', 'ALL'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const CHART_HEIGHT = 112;
const PLOT_PAD_TOP = 10;
const PLOT_PAD_BOTTOM = 10;

interface PriceHistoryCardProps {
  priceMap: CardVariantPriceMap;
  epoch: string;
  updated: string;
  activeKey: string;
  onSelectKey: (key: string) => void;
  rightAccessory?: ReactNode;
  hideTopBorder?: boolean;
  market?: 'en' | 'jp';
  hasEn?: boolean;
  hasJp?: boolean;
  marketMetaLabel?: string | null;
  onSelectMarket?: (market: 'en' | 'jp') => void;
}

function formatAxisTick(epochMs: number, dayOffset: number, spanDays: number): string {
  const d = new Date(epochMs + Math.round(dayOffset) * 86_400_000);
  const mon = MONTHS[d.getUTCMonth()];
  if (spanDays <= 110) {
    return `${mon} ${d.getUTCDate()}`;
  }
  return `${mon} '${String(d.getUTCFullYear()).slice(-2)}`;
}

function findNearestIndex(coords: readonly { x: number }[], targetX: number): number {
  let lo = 0;
  let hi = coords.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (coords[mid]!.x < targetX) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  if (lo > 0 && Math.abs(coords[lo - 1]!.x - targetX) < Math.abs(coords[lo]!.x - targetX)) {
    return lo - 1;
  }
  return lo;
}

export function PriceHistoryCard({
  priceMap,
  epoch,
  updated,
  activeKey,
  onSelectKey,
  rightAccessory,
  hideTopBorder = false,
  market = 'en',
  hasEn = true,
  hasJp = false,
  marketMetaLabel = null,
  onSelectMarket,
}: PriceHistoryCardProps) {
  const [range, setRange] = useState<PriceRangeKey>('ALL');
  const [chartWidth, setChartWidth] = useState(0);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const variantKeys = useMemo(() => Object.keys(priceMap), [priceMap]);
  const selectedKey = priceMap[activeKey] ? activeKey : variantKeys[0];
  const series = selectedKey ? priceMap[selectedKey] : undefined;

  useEffect(() => {
    setActiveIndex(null);
  }, [range, selectedKey]);

  const summary = useMemo(() => {
    if (!series) return null;
    return buildPriceChartData(series, epoch, updated, range);
  }, [series, epoch, updated, range]);

  const geometry = useMemo(() => {
    if (!summary || chartWidth <= 8 || summary.points.length < 2) return null;
    const pts = summary.points;
    const minDay = pts[0]!.day;
    const maxDay = pts[pts.length - 1]!.day;
    const daySpan = Math.max(1, maxDay - minDay);
    const priceSpan = Math.max(1, summary.maxCents - summary.minCents);
    const flat = summary.maxCents === summary.minCents;
    const usableH = CHART_HEIGHT - PLOT_PAD_TOP - PLOT_PAD_BOTTOM;

    const coords = pts.map((p) => {
      const x = ((p.day - minDay) / daySpan) * chartWidth;
      const y = flat
        ? PLOT_PAD_TOP + usableH * 0.5
        : PLOT_PAD_TOP + (1 - (p.cents - summary.minCents) / priceSpan) * usableH;
      return { x, y };
    });

    const linePath = coords
      .map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ');
    const last = coords[coords.length - 1]!;
    const first = coords[0]!;
    const areaPath = `${linePath} L${last.x.toFixed(1)} ${CHART_HEIGHT} L${first.x.toFixed(1)} ${CHART_HEIGHT} Z`;

    return { coords, linePath, areaPath, last, minDay, maxDay, daySpan };
  }, [summary, chartWidth]);

  const timeTicks = useMemo(() => {
    if (!geometry) return [];
    const epochMs = Date.parse(`${epoch}T00:00:00Z`);
    const tickCount = chartWidth >= 260 ? 4 : 3;
    const labels: string[] = [];
    for (let i = 0; i < tickCount; i += 1) {
      const frac = i / (tickCount - 1);
      const day = geometry.minDay + frac * geometry.daySpan;
      const label = formatAxisTick(epochMs, day, geometry.daySpan);
      if (labels[labels.length - 1] !== label) {
        labels.push(label);
      }
    }
    return labels;
  }, [geometry, epoch, chartWidth]);

  const updateScrub = useCallback(
    (rawX: number) => {
      if (!geometry || chartWidth <= 0) return;
      const x = Math.max(0, Math.min(chartWidth, rawX));
      setActiveIndex(findNearestIndex(geometry.coords, x));
    },
    [geometry, chartWidth]
  );

  const clearScrub = useCallback(() => {
    setActiveIndex(null);
  }, []);

  const scrubGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-4, 4])
        .failOffsetY([-14, 14])
        .onStart((e) => {
          updateScrub(e.x);
        })
        .onUpdate((e) => {
          updateScrub(e.x);
        })
        .onFinalize(() => {
          clearScrub();
        })
        .runOnJS(true),
    [updateScrub, clearScrub]
  );

  if (!series || !summary || !selectedKey) return null;

  const isDown = summary.deltaCents < 0;
  const hasChange = summary.points.length >= 2 && summary.deltaCents !== 0;
  const strokeColor = isDown ? colors.danger : colors.owned;

  const scrubbedPoint =
    activeIndex !== null && geometry ? summary.points[activeIndex] ?? null : null;
  const scrubbedCoord =
    activeIndex !== null && geometry ? geometry.coords[activeIndex] ?? null : null;

  const displayedPrice = formatPrice(scrubbedPoint ? scrubbedPoint.cents : summary.latestCents);
  const subtitle = scrubbedPoint ? scrubbedPoint.label : 'Raw';

  return (
    <View style={[styles.root, hideTopBorder && styles.rootNoBorder]}>
      {hasEn && hasJp && onSelectMarket ? (
        <View style={styles.marketRow}>
          <View style={styles.marketTabs}>
            {(['en', 'jp'] as const).map((m) => {
              const active = market === m;
              return (
                <Pressable
                  key={m}
                  onPress={() => onSelectMarket(m)}
                  hitSlop={6}
                  style={[styles.marketTab, active && styles.marketTabActive]}
                >
                  <Text style={[styles.marketTabText, active && styles.marketTabTextActive]}>
                    {m === 'en' ? 'EN' : 'JP'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {marketMetaLabel ? (
            <Text style={styles.marketMetaLabel} numberOfLines={1}>
              {marketMetaLabel}
            </Text>
          ) : null}
        </View>
      ) : null}

      <View style={styles.headerRow}>
        <View style={styles.priceBlock}>
          <View style={styles.priceLine}>
            <Text style={styles.priceValue} numberOfLines={1} adjustsFontSizeToFit>
              {displayedPrice}
            </Text>
            {!scrubbedPoint && hasChange ? (
              <Text style={[styles.deltaText, { color: strokeColor }]}>
                {formatPercentChange(summary.deltaPct)}
              </Text>
            ) : null}
          </View>
          <Text style={styles.variantSub} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
        {rightAccessory ? <View style={styles.rightAccessory}>{rightAccessory}</View> : null}
      </View>

      {variantKeys.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.variantRail}
          contentContainerStyle={styles.variantRow}
        >
          {variantKeys.map((key) => {
            const v = priceMap[key]!;
            const active = key === selectedKey;
            return (
              <Pressable
                key={key}
                onPress={() => onSelectKey(key)}
                style={[styles.variantTab, active && styles.variantTabActive]}
              >
                <Text style={[styles.variantTabLabel, active && styles.variantTabLabelActive]}>
                  {PRICE_VARIANT_LABELS[key] ?? key}
                </Text>
                <Text style={[styles.variantTabPrice, active && styles.variantTabPriceActive]}>
                  {formatPrice(v.m, true)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {series.h.length >= 2 ? (
        <View style={styles.chartSection}>
          <GestureDetector gesture={scrubGesture}>
            <View
              style={styles.chartWrap}
              onLayout={(e) => setChartWidth(Math.round(e.nativeEvent.layout.width))}
            >
              {geometry ? (
                <Svg width={chartWidth} height={CHART_HEIGHT}>
                  <Defs>
                    <LinearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0" stopColor={strokeColor} stopOpacity={0.2} />
                      <Stop offset="1" stopColor={strokeColor} stopOpacity={0} />
                    </LinearGradient>
                  </Defs>
                  <Path d={geometry.areaPath} fill="url(#priceFill)" />
                  <Path
                    d={geometry.linePath}
                    stroke={strokeColor}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                  />
                  {scrubbedCoord ? (
                    <>
                      <Line
                        x1={scrubbedCoord.x}
                        y1={0}
                        x2={scrubbedCoord.x}
                        y2={CHART_HEIGHT}
                        stroke="rgba(255, 255, 255, 0.22)"
                        strokeWidth={1}
                        strokeDasharray="2 3"
                      />
                      <Circle
                        cx={scrubbedCoord.x}
                        cy={scrubbedCoord.y}
                        r={8}
                        fill={strokeColor}
                        fillOpacity={0.22}
                      />
                      <Circle
                        cx={scrubbedCoord.x}
                        cy={scrubbedCoord.y}
                        r={5}
                        fill={colors.bg}
                      />
                      <Circle
                        cx={scrubbedCoord.x}
                        cy={scrubbedCoord.y}
                        r={3.5}
                        fill={strokeColor}
                      />
                    </>
                  ) : (
                    <Circle
                      cx={geometry.last.x}
                      cy={geometry.last.y}
                      r={3.5}
                      fill={strokeColor}
                    />
                  )}
                </Svg>
              ) : null}
            </View>
          </GestureDetector>

          <View style={styles.axisRow}>
            {timeTicks.map((tick, idx) => (
              <Text key={`${tick}-${idx}`} style={styles.axisText}>
                {tick}
              </Text>
            ))}
          </View>

          <View style={styles.rangeRow}>
            {RANGES.map((r) => {
              const active = r === range;
              return (
                <Pressable
                  key={r}
                  onPress={() => setRange(r)}
                  style={[styles.rangeTab, active && styles.rangeTabActive]}
                >
                  <Text style={[styles.rangeText, active && styles.rangeTextActive]}>{r}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingTop: 18,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  rootNoBorder: {
    paddingTop: 14,
    borderTopWidth: 0,
  },
  marketRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
  },
  marketTabs: {
    flexDirection: 'row',
    gap: 20,
  },
  marketTab: {
    paddingBottom: 7,
    borderBottomWidth: 1.5,
    borderBottomColor: 'transparent',
  },
  marketTabActive: {
    borderBottomColor: colors.text,
  },
  marketTabText: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.6,
    color: colors.textMuted,
  },
  marketTabTextActive: {
    color: colors.text,
  },
  marketMetaLabel: {
    fontSize: 11.5,
    color: colors.textMuted,
    paddingBottom: 7,
    flexShrink: 1,
    marginLeft: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  priceBlock: {
    flex: 1,
    gap: 3,
  },
  rightAccessory: {
    flexShrink: 0,
  },
  priceLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 10,
  },
  priceValue: {
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: -0.5,
    color: colors.text,
  },
  deltaText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  variantSub: {
    fontSize: 12,
    color: colors.textMuted,
  },
  variantRail: {
    marginTop: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
  },
  variantRow: {
    gap: 20,
  },
  variantTab: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    paddingBottom: 9,
    borderBottomWidth: 1.5,
    borderBottomColor: 'transparent',
  },
  variantTabActive: {
    borderBottomColor: colors.text,
  },
  variantTabLabel: {
    fontSize: 12.5,
    fontWeight: '500',
    color: colors.textMuted,
  },
  variantTabLabelActive: {
    color: colors.text,
    fontWeight: '600',
  },
  variantTabPrice: {
    fontSize: 12.5,
    fontWeight: '500',
    color: colors.textMuted,
  },
  variantTabPriceActive: {
    color: colors.textSecondary,
    fontWeight: '600',
  },
  chartSection: {
    marginTop: 12,
  },
  chartWrap: {
    height: CHART_HEIGHT,
    width: '100%',
  },
  axisRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
  },
  axisText: {
    fontSize: 11,
    color: colors.textMuted,
  },
  rangeRow: {
    flexDirection: 'row',
    marginTop: 12,
  },
  rangeTab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1.5,
    borderBottomColor: 'transparent',
  },
  rangeTabActive: {
    borderBottomColor: colors.text,
  },
  rangeText: {
    fontSize: 12,
    fontWeight: '500',
    letterSpacing: 0.4,
    color: colors.textMuted,
  },
  rangeTextActive: {
    color: colors.text,
    fontWeight: '600',
  },
});
