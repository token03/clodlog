import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Extrapolation,
  interpolate,
  runOnJS,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import { ChevronIcon } from '../../ui/Icons';
import { LiquidGlass } from '../../ui/LiquidGlass';
import { projectedDistance, rubberBandClamp, SHEET_SPRING } from '../../ui/sheetPhysics';
import { colors, fonts, radii } from '../../ui/theme';

const OVERSCROLL_SKIRT = 44;

const GRABBER_SPRING = { damping: 20, stiffness: 320 };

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
  const isExpandedSV = useSharedValue(expanded);

  const isDragging = useSharedValue(0);
  const dragOrigin = useSharedValue(0);
  const ownsDrag = useSharedValue(false);
  const pullingFromContent = useSharedValue(false);
  const scrollOffsetY = useSharedValue(0);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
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

  const handleScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollOffsetY.value = e.contentOffset.y;
    },
  });

  const { headerGesture, bodyGesture } = useMemo(() => {
    const settleTo = (expand: boolean, velocityY: number) => {
      'worklet';
      isExpandedSV.value = expand;
      isDragging.value = withSpring(0, GRABBER_SPRING);
      translateY.value = withSpring(
        expand ? 0 : maxTranslateY,
        { ...SHEET_SPRING, velocity: velocityY },
        (finished) => {
          if (finished) runOnJS(commitExpanded)(expand);
        }
      );
    };

    const grab = (translationY: number) => {
      'worklet';
      ownsDrag.value = true;
      pullingFromContent.value = isExpandedSV.value;
      dragOrigin.value = translateY.value - translationY;
      isDragging.value = withSpring(1, GRABBER_SPRING);
    };

    const follow = (translationY: number) => {
      'worklet';
      const next = rubberBandClamp(
        dragOrigin.value + translationY,
        0,
        maxTranslateY,
        OVERSCROLL_SKIRT
      );
      translateY.value = pullingFromContent.value ? Math.max(0, next) : next;
      if (pullingFromContent.value && translateY.value > 0) scrollTo(scrollRef, 0, 0, false);
    };

    const end = (velocityY: number) => {
      'worklet';
      if (!ownsDrag.value) {
        settleTo(isExpandedSV.value, 0);
        return;
      }
      ownsDrag.value = false;
      settleTo(translateY.value + projectedDistance(velocityY) < maxTranslateY / 2, velocityY);
    };

    const headerPan = Gesture.Pan()
      .activeOffsetY([-6, 6])
      .onBegin(() => {
        cancelAnimation(translateY);
      })
      .onStart((e) => {
        grab(e.translationY);
      })
      .onUpdate((e) => {
        follow(e.translationY);
      })
      .onEnd((e) => {
        end(e.velocityY);
      })
      .onFinalize((e, success) => {
        if (!success) end(e.velocityY);
      });

    const headerTap = Gesture.Tap()
      .maxDistance(8)
      .onEnd(() => {
        settleTo(!isExpandedSV.value, 0);
      });

    const bodyPan = Gesture.Pan()
      .activeOffsetY([-8, 8])
      .failOffsetX([-10, 10])
      .onBegin(() => {
        cancelAnimation(translateY);
      })
      .onStart((e) => {
        if (!isExpandedSV.value) grab(e.translationY);
      })
      .onUpdate((e) => {
        if (!ownsDrag.value) {
          if (scrollOffsetY.value > 1 || e.velocityY <= 0) return;
          grab(e.translationY);
        }
        follow(e.translationY);
      })
      .onEnd((e) => {
        end(e.velocityY);
      })
      .onFinalize((e, success) => {
        if (!success) end(e.velocityY);
      });

    return {
      headerGesture: Gesture.Exclusive(headerPan, headerTap),
      bodyGesture: Gesture.Simultaneous(bodyPan, Gesture.Native()),
    };
  }, [
    commitExpanded,
    dragOrigin,
    isDragging,
    isExpandedSV,
    maxTranslateY,
    ownsDrag,
    pullingFromContent,
    scrollOffsetY,
    scrollRef,
    translateY,
  ]);

  const sheetAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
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
        tintColor={Platform.OS === 'ios' ? 'rgba(18, 22, 34, 0.22)' : 'rgba(14, 18, 28, 0.24)'}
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
    fontFamily: fonts.bold,
    letterSpacing: -0.4,
    color: colors.text,
  },
  subtitle: {
    fontSize: 12,
    fontFamily: fonts.medium,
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
    fontFamily: fonts.bold,
    letterSpacing: -0.35,
    color: colors.text,
  },
  peekDelta: {
    fontSize: 12,
    fontFamily: fonts.semibold,
  },
  peekMuted: {
    fontSize: 12.5,
    fontFamily: fonts.medium,
    color: colors.textMuted,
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
