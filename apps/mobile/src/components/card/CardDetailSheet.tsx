import { useCallback, useEffect, useMemo, useRef, type ComponentRef, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import { ChevronIcon } from '../../ui/Icons';
import { LiquidGlass } from '../../ui/LiquidGlass';
import { colors, radii } from '../../ui/theme';

const OVERSCROLL_SKIRT = 44;

const SHEET_SPRING = {
  damping: 27,
  stiffness: 275,
  mass: 0.82,
};

export interface CardDetailSheetProps {
  peekHeight: number;
  expandedHeight: number;
  bottomInset: number;
  progress: SharedValue<number>;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  title: string;
  subtitle: string;
  peekPrice?: string | null;
  peekDelta?: { label: string; isDown: boolean } | null;
  peekFallbackRight?: string | null;
  children: ReactNode;
}

function applyRubberBand(value: number, maxTranslateY: number): number {
  'worklet';
  if (value < 0) {
    return -Math.min(30, -value * 0.22);
  }
  if (value > maxTranslateY) {
    return maxTranslateY + Math.min(24, (value - maxTranslateY) * 0.2);
  }
  return value;
}

export function CardDetailSheet({
  peekHeight,
  expandedHeight,
  bottomInset,
  progress,
  expanded,
  onExpandedChange,
  title,
  subtitle,
  peekPrice,
  peekDelta,
  peekFallbackRight,
  children,
}: CardDetailSheetProps) {
  const maxTranslateY = Math.max(0, expandedHeight - peekHeight);
  const maxTranslateYSV = useSharedValue(maxTranslateY);
  const translateY = useSharedValue(expanded ? 0 : maxTranslateY);
  const entryY = useSharedValue(peekHeight);
  const isExpandedSV = useSharedValue(expanded);

  useEffect(() => {
    entryY.value = withDelay(
      45,
      withSpring(0, { damping: 24, stiffness: 260, mass: 0.78 })
    );
  }, [entryY]);
  const isDragging = useSharedValue(0);
  const dragStartY = useSharedValue(0);
  const scrollOffsetY = useSharedValue(0);
  const isPullingSheet = useSharedValue(false);
  const pullAnchorY = useSharedValue(0);
  const scrollRef = useRef<ComponentRef<typeof Animated.ScrollView> | null>(null);
  const lastCommittedExpandedRef = useRef(expanded);
  const prevMaxTranslateRef = useRef(maxTranslateY);

  useEffect(() => {
    isExpandedSV.value = expanded;
    if (!expanded) {
      scrollOffsetY.value = 0;
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    }
    if (lastCommittedExpandedRef.current !== expanded) {
      lastCommittedExpandedRef.current = expanded;
      translateY.value = withSpring(expanded ? 0 : maxTranslateY, SHEET_SPRING);
    }
  }, [expanded, maxTranslateY, isExpandedSV, translateY, scrollOffsetY]);

  useEffect(() => {
    maxTranslateYSV.value = maxTranslateY;
    if (prevMaxTranslateRef.current !== maxTranslateY) {
      prevMaxTranslateRef.current = maxTranslateY;
      translateY.value = expanded ? 0 : maxTranslateY;
    }
  }, [maxTranslateY, maxTranslateYSV, expanded, translateY]);

  useAnimatedReaction(
    () => ({ ty: translateY.value, max: maxTranslateYSV.value }),
    ({ ty, max }) => {
      if (max <= 0) {
        progress.value = 0;
        return;
      }
      const raw = 1 - ty / max;
      progress.value = Math.max(0, Math.min(1, raw));
    }
  );

  const commitExpanded = useCallback(
    (next: boolean) => {
      lastCommittedExpandedRef.current = next;
      onExpandedChange(next);
    },
    [onExpandedChange]
  );

  const toggleExpanded = useCallback(() => {
    onExpandedChange(!expanded);
  }, [expanded, onExpandedChange]);

  const handleScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollOffsetY.value = e.contentOffset.y;
    },
  });

  const headerGesture = useMemo(() => {
    const snap = (velocityY: number) => {
      'worklet';
      isDragging.value = withSpring(0, { damping: 20, stiffness: 300 });
      const projected = translateY.value + velocityY * 0.18;
      const shouldExpand =
        velocityY < -400
          ? true
          : velocityY > 400
            ? false
            : projected < maxTranslateY * 0.5;
      const target = shouldExpand ? 0 : maxTranslateY;
      isExpandedSV.value = shouldExpand;
      translateY.value = withSpring(target, { ...SHEET_SPRING, velocity: velocityY });
      runOnJS(commitExpanded)(shouldExpand);
    };

    const pan = Gesture.Pan()
      .activeOffsetY([-6, 6])
      .onBegin(() => {
        dragStartY.value = translateY.value;
      })
      .onStart(() => {
        isDragging.value = withSpring(1, { damping: 20, stiffness: 320 });
      })
      .onUpdate((e) => {
        translateY.value = applyRubberBand(dragStartY.value + e.translationY, maxTranslateY);
      })
      .onEnd((e) => {
        snap(e.velocityY);
      })
      .onFinalize((e, success) => {
        if (!success && isDragging.value > 0.05) {
          snap(e.velocityY);
        }
      });

    const tap = Gesture.Tap()
      .maxDistance(8)
      .onEnd(() => {
        runOnJS(toggleExpanded)();
      });

    return Gesture.Exclusive(pan, tap);
  }, [commitExpanded, dragStartY, isDragging, isExpandedSV, maxTranslateY, toggleExpanded, translateY]);

  const bodyGesture = useMemo(() => {
    const snap = (velocityY: number) => {
      'worklet';
      isDragging.value = withSpring(0, { damping: 20, stiffness: 300 });
      const projected = translateY.value + velocityY * 0.18;
      const shouldExpand =
        velocityY < -420
          ? true
          : velocityY > 420
            ? false
            : projected < maxTranslateY * 0.48;
      const target = shouldExpand ? 0 : maxTranslateY;
      isExpandedSV.value = shouldExpand;
      translateY.value = withSpring(target, { ...SHEET_SPRING, velocity: velocityY });
      runOnJS(commitExpanded)(shouldExpand);
    };

    const pan = Gesture.Pan()
      .activeOffsetY([-8, 8])
      .failOffsetX([-10, 10])
      .onBegin(() => {
        dragStartY.value = translateY.value;
        isPullingSheet.value = false;
        pullAnchorY.value = 0;
      })
      .onUpdate((e) => {
        if (!isExpandedSV.value) {
          if (isDragging.value < 0.5) {
            isDragging.value = withSpring(1, { damping: 20, stiffness: 320 });
          }
          translateY.value = applyRubberBand(dragStartY.value + e.translationY, maxTranslateY);
          return;
        }

        if (!isPullingSheet.value) {
          if (scrollOffsetY.value <= 1 && e.translationY > 2) {
            isPullingSheet.value = true;
            pullAnchorY.value = e.translationY;
            isDragging.value = withSpring(1, { damping: 20, stiffness: 320 });
          } else {
            return;
          }
        }

        const pulled = e.translationY - pullAnchorY.value;
        translateY.value = pulled > 0 ? applyRubberBand(pulled, maxTranslateY) : 0;
      })
      .onEnd((e) => {
        if (!isExpandedSV.value || isPullingSheet.value) {
          isPullingSheet.value = false;
          snap(e.velocityY);
        }
      })
      .onFinalize((e, success) => {
        if (!success && (!isExpandedSV.value || isPullingSheet.value)) {
          isPullingSheet.value = false;
          snap(e.velocityY);
        }
      });

    const nativeScroll = Gesture.Native();
    return Gesture.Simultaneous(pan, nativeScroll);
  }, [
    commitExpanded,
    dragStartY,
    isDragging,
    isExpandedSV,
    isPullingSheet,
    maxTranslateY,
    pullAnchorY,
    scrollOffsetY,
    translateY,
  ]);

  const sheetAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value + entryY.value }],
  }));

  const grabberAnimatedStyle = useAnimatedStyle(() => ({
    width: interpolate(isDragging.value, [0, 1], [36, 46], Extrapolation.CLAMP),
    opacity: interpolate(isDragging.value, [0, 1], [0.32, 0.62], Extrapolation.CLAMP),
  }));

  const sheetDarkenStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.04, 0.65], [0, 0.54], Extrapolation.CLAMP),
  }));

  const peekRightAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.04, 0.36], [1, 0], Extrapolation.CLAMP),
    transform: [
      { translateY: interpolate(progress.value, [0.04, 0.36], [0, -5], Extrapolation.CLAMP) },
    ],
  }));

  const collapseBtnAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.38, 0.78], [0, 1], Extrapolation.CLAMP),
    transform: [
      { scale: interpolate(progress.value, [0.38, 0.78], [0.82, 1], Extrapolation.CLAMP) },
    ],
  }));

  const dividerAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.05, 0.3], [0, 1], Extrapolation.CLAMP),
  }));

  const bodyAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.04, 0.32], [0, 1], Extrapolation.CLAMP),
    transform: [
      { translateY: interpolate(progress.value, [0.04, 0.32], [10, 0], Extrapolation.CLAMP) },
    ],
  }));

  return (
    <Animated.View
      style={[
        styles.sheetContainer,
        {
          height: expandedHeight + OVERSCROLL_SKIRT,
          bottom: -OVERSCROLL_SKIRT,
        },
        sheetAnimatedStyle,
      ]}
    >
      <LiquidGlass
        surface="sheet"
        radius={30}
        topRadiusOnly
        fill
        tintColor={
          Platform.OS === 'ios' ? 'rgba(18, 22, 34, 0.22)' : 'rgba(14, 18, 28, 0.24)'
        }
        style={styles.sheetGlass}
        contentStyle={styles.sheetGlassContent}
      >
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.sheetDarkenVeil, sheetDarkenStyle]}
        />
        <GestureDetector gesture={headerGesture}>
          <View
            style={styles.headerTouchZone}
            accessibilityRole="button"
            accessibilityLabel={expanded ? 'Collapse card details' : 'Expand card details'}
          >
            <View style={styles.grabberRow}>
              <Animated.View style={[styles.grabber, grabberAnimatedStyle]} />
            </View>

            <View style={styles.headerRow}>
              <View style={styles.titleColumn}>
                <Text
                  style={styles.title}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.82}
                >
                  {title}
                </Text>
                <Text style={styles.subtitle} numberOfLines={1}>
                  {subtitle}
                </Text>
              </View>

              <View style={styles.rightSlot}>
                <Animated.View
                  pointerEvents="none"
                  style={[styles.peekRight, peekRightAnimatedStyle]}
                >
                  {peekPrice ? (
                    <>
                      <Text style={styles.peekPrice} numberOfLines={1}>
                        {peekPrice}
                      </Text>
                      {peekDelta ? (
                        <Text
                          style={[
                            styles.peekDelta,
                            { color: peekDelta.isDown ? colors.danger : colors.owned },
                          ]}
                          numberOfLines={1}
                        >
                          {peekDelta.label}
                        </Text>
                      ) : peekFallbackRight ? (
                        <Text style={styles.peekMuted} numberOfLines={1}>
                          {peekFallbackRight}
                        </Text>
                      ) : null}
                    </>
                  ) : peekFallbackRight ? (
                    <Text style={styles.peekMuted} numberOfLines={1}>
                      {peekFallbackRight}
                    </Text>
                  ) : (
                    <ChevronIcon direction="up" color={colors.textMuted} size={16} />
                  )}
                </Animated.View>

                <Animated.View
                  pointerEvents="none"
                  style={[styles.collapseWrap, collapseBtnAnimatedStyle]}
                >
                  <View style={styles.collapseBtn}>
                    <ChevronIcon direction="down" color={colors.textSecondary} size={15} />
                  </View>
                </Animated.View>
              </View>
            </View>
          </View>
        </GestureDetector>

        <Animated.View style={[styles.headerDivider, dividerAnimatedStyle]} />

        <Animated.View style={[styles.bodyClip, bodyAnimatedStyle]}>
          <GestureDetector gesture={bodyGesture}>
            <Animated.ScrollView
              ref={scrollRef}
              scrollEnabled={expanded}
              bounces={false}
              overScrollMode="never"
              showsVerticalScrollIndicator={false}
              scrollEventThrottle={16}
              onScroll={handleScroll}
              style={styles.scrollView}
              contentContainerStyle={[
                styles.scrollContent,
                { paddingBottom: Math.max(bottomInset + 26, 38) + OVERSCROLL_SKIRT },
              ]}
            >
              {children}
            </Animated.ScrollView>
          </GestureDetector>
        </Animated.View>
      </LiquidGlass>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheetContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 30,
  },
  sheetGlass: {
    flex: 1,
  },
  sheetGlassContent: {
    flex: 1,
  },
  sheetDarkenVeil: {
    backgroundColor: '#07090F',
  },
  headerTouchZone: {
    paddingTop: 10,
    paddingHorizontal: 22,
    paddingBottom: 14,
  },
  grabberRow: {
    alignItems: 'center',
    marginBottom: 12,
  },
  grabber: {
    height: 4,
    borderRadius: radii.pill,
    backgroundColor: '#FFFFFF',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: 46,
  },
  titleColumn: {
    flex: 1,
    gap: 3,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.text,
  },
  subtitle: {
    fontSize: 12,
    fontWeight: '500',
    letterSpacing: -0.1,
    color: colors.textSecondary,
  },
  rightSlot: {
    minWidth: 52,
    minHeight: 42,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  peekRight: {
    alignItems: 'flex-end',
    gap: 2,
  },
  peekPrice: {
    fontSize: 19.5,
    fontWeight: '700',
    letterSpacing: -0.35,
    color: colors.text,
  },
  peekDelta: {
    fontSize: 12,
    fontWeight: '600',
  },
  peekMuted: {
    fontSize: 12.5,
    fontWeight: '500',
    color: colors.textMuted,
  },
  collapseWrap: {
    position: 'absolute',
    right: 0,
  },
  collapseBtn: {
    width: 30,
    height: 30,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerDivider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 22,
    backgroundColor: colors.hairline,
  },
  bodyClip: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 22,
  },
});
