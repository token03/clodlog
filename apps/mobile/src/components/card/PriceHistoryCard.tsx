import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import type { CardVariantPriceMap } from '../../types/catalog';
import {
  buildPriceChartData,
  formatPrice,
  PRICE_VARIANT_LABELS,
  type PriceRangeKey,
} from '../../services/prices';
import { colors, radii } from '../../ui/theme';

const RANGES: readonly PriceRangeKey[] = ['1M', '3M', '1Y', 'ALL'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const TOOLTIP_SPACE = 32;
const PLOT_HEIGHT = 104;
const CHART_HEIGHT = TOOLTIP_SPACE + PLOT_HEIGHT;
const PLOT_PAD_TOP = 10;
const PLOT_PAD_BOTTOM = 10;

interface PriceHistoryCardProps {
  priceMap: CardVariantPriceMap;
  epoch: string;
  updated: string;
  activeKey: string;
  onSelectKey: (key: string) => void;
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
}: PriceHistoryCardProps) {
  const [range, setRange] = useState<PriceRangeKey>('ALL');
  const [chartWidth, setChartWidth] = useState(0);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [tooltipWidth, setTooltipWidth] = useState(140);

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
    const plotTop = TOOLTIP_SPACE + PLOT_PAD_TOP;
    const usableH = PLOT_HEIGHT - PLOT_PAD_TOP - PLOT_PAD_BOTTOM;

    const coords = pts.map((p) => {
      const x = ((p.day - minDay) / daySpan) * chartWidth;
      const y = flat
        ? plotTop + usableH * 0.5
        : plotTop + (1 - (p.cents - summary.minCents) / priceSpan) * usableH;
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
        .onBegin((e) => {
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
  const sign = summary.deltaCents > 0 ? '+' : '';

  const scrubbedPoint =
    activeIndex !== null && geometry ? summary.points[activeIndex] ?? null : null;
  const scrubbedCoord =
    activeIndex !== null && geometry ? geometry.coords[activeIndex] ?? null : null;

  const tooltipLeft = scrubbedCoord
    ? Math.max(0, Math.min(chartWidth - tooltipWidth, scrubbedCoord.x - tooltipWidth / 2))
    : 0;

  return (
    <View style={styles.root}>
      <View style={styles.headerRow}>
        <View style={styles.priceBlock}>
          <Text style={styles.priceValue}>{formatPrice(summary.latestCents)}</Text>
          <Text style={styles.variantSub}>
            {PRICE_VARIANT_LABELS[selectedKey] ?? selectedKey} · Market
          </Text>
        </View>

        {hasChange ? (
          <View style={[styles.deltaBadge, isDown ? styles.deltaDown : styles.deltaUp]}>
            <Text style={[styles.deltaText, { color: strokeColor }]}>
              {sign}
              {summary.deltaPct.toFixed(1)}%
            </Text>
          </View>
        ) : null}
      </View>

      {variantKeys.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.variantRow}
        >
          {variantKeys.map((key) => {
            const v = priceMap[key]!;
            const active = key === selectedKey;
            return (
              <Pressable
                key={key}
                onPress={() => onSelectKey(key)}
                style={[styles.variantChip, active && styles.variantChipActive]}
              >
                <Text style={[styles.variantChipLabel, active && styles.variantChipLabelActive]}>
                  {PRICE_VARIANT_LABELS[key] ?? key}
                </Text>
                <Text style={[styles.variantChipPrice, active && styles.variantChipLabelActive]}>
                  {formatPrice(v.m, true)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {series.h.length >= 2 ? (
        <>
          <GestureDetector gesture={scrubGesture}>
            <View
              style={styles.chartWrap}
              onLayout={(e) => setChartWidth(Math.round(e.nativeEvent.layout.width))}
            >
              {geometry ? (
                <Svg width={chartWidth} height={CHART_HEIGHT}>
                  <Defs>
                    <LinearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0" stopColor={strokeColor} stopOpacity={0.22} />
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
                        y1={TOOLTIP_SPACE - 4}
                        x2={scrubbedCoord.x}
                        y2={CHART_HEIGHT}
                        stroke="rgba(255, 255, 255, 0.24)"
                        strokeWidth={1}
                        strokeDasharray="2 3"
                      />
                      <Circle
                        cx={scrubbedCoord.x}
                        cy={scrubbedCoord.y}
                        r={9}
                        fill={strokeColor}
                        fillOpacity={0.22}
                      />
                      <Circle
                        cx={scrubbedCoord.x}
                        cy={scrubbedCoord.y}
                        r={5.5}
                        fill={colors.bg}
                      />
                      <Circle
                        cx={scrubbedCoord.x}
                        cy={scrubbedCoord.y}
                        r={4}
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

              {scrubbedPoint && scrubbedCoord ? (
                <View
                  pointerEvents="none"
                  onLayout={(e) => setTooltipWidth(Math.round(e.nativeEvent.layout.width))}
                  style={[styles.pinTooltip, { left: tooltipLeft }]}
                >
                  <Text style={styles.pinPrice}>{formatPrice(scrubbedPoint.cents)}</Text>
                  <Text style={styles.pinDate}>{scrubbedPoint.label}</Text>
                </View>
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
                  style={[styles.rangeBtn, active && styles.rangeBtnActive]}
                >
                  <Text style={[styles.rangeText, active && styles.rangeTextActive]}>{r}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    marginTop: 8,
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  priceBlock: {
    gap: 2,
  },
  priceValue: {
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  variantSub: {
    fontSize: 12,
    color: colors.textMuted,
  },
  deltaBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  deltaUp: {
    backgroundColor: 'rgba(110, 231, 183, 0.14)',
  },
  deltaDown: {
    backgroundColor: 'rgba(251, 113, 133, 0.14)',
  },
  deltaText: {
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  variantRow: {
    gap: 8,
  },
  variantChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.chipBg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
  },
  variantChipActive: {
    backgroundColor: colors.surfaceActive,
    borderColor: colors.glassBorderActive,
  },
  variantChipLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  variantChipPrice: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  variantChipLabelActive: {
    color: colors.text,
  },
  chartWrap: {
    height: CHART_HEIGHT,
    width: '100%',
    position: 'relative',
  },
  pinTooltip: {
    position: 'absolute',
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(20, 25, 38, 0.92)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  pinPrice: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  pinDate: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  axisRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  axisText: {
    fontSize: 11,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  rangeRow: {
    flexDirection: 'row',
    gap: 6,
  },
  rangeBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  rangeBtnActive: {
    backgroundColor: colors.surfaceActive,
  },
  rangeText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textMuted,
  },
  rangeTextActive: {
    color: colors.text,
    fontWeight: '600',
  },
});
