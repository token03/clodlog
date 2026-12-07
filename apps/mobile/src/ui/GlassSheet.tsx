import { useEffect, useMemo, type ReactNode } from 'react';
import {
  BackHandler,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Extrapolation,
  FadeIn,
  FadeOut,
  interpolate,
  runOnJS,
  SlideInDown,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type ExitAnimationsValues,
  type LayoutAnimation,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LiquidGlass } from './LiquidGlass';
import { projectedDistance, rubberBandClamp, SHEET_SPRING } from './sheetPhysics';
import { colors, fonts, radii } from './theme';

/** Height of the handle and title, for content that scrolls beneath a floating header */
export const SHEET_HEADER_HEIGHT = 74;

const HEADER_FEATHER = [
  'rgba(10, 13, 22, 0.86)',
  'rgba(10, 13, 22, 0.6)',
  'rgba(10, 13, 22, 0)',
] as const;

const FOOTER_FEATHER = [
  'rgba(10, 13, 22, 0)',
  'rgba(10, 13, 22, 0.8)',
  'rgba(10, 13, 22, 0.9)',
] as const;
/** Fade above a floating footer's controls */
export const SHEET_FOOTER_FEATHER = 28;

/** Space a sheet keeps below its last control, clear of the home indicator */
export function useSheetBottomPadding(): number {
  return Math.max(useSafeAreaInsets().bottom + 14, 24);
}

/** Glass kept below the screen edge so an upward rubber-band stretch never shows a gap */
const SKIRT = 48;

const sheetEntering = SlideInDown.springify()
  .stiffness(SHEET_SPRING.stiffness)
  .damping(SHEET_SPRING.damping)
  .mass(SHEET_SPRING.mass);

export interface GlassSheetProps {
  visible: boolean;
  title?: string;
  /** Extra control beside the close button */
  accessory?: ReactNode;
  onClose: () => void;
  maxHeightRatio?: number;
  /** Float the header over the content, which then pads its top by {@link SHEET_HEADER_HEIGHT} */
  floatingHeader?: boolean;
  /** Controls floating over the bottom of the content, which pads its bottom to scroll clear */
  footer?: ReactNode;
  children: ReactNode;
}

export function GlassSheet({
  visible,
  title,
  accessory,
  onClose,
  maxHeightRatio = 0.74,
  floatingHeader = false,
  footer,
  children,
}: GlassSheetProps) {
  const { height: windowHeight } = useWindowDimensions();
  const dragY = useSharedValue(0);
  const dragOrigin = useSharedValue(0);
  const releaseVelocity = useSharedValue(0);
  const sheetHeight = useSharedValue(windowHeight);
  const keyboard = useAnimatedKeyboard();
  const maxHeight = Math.round(windowHeight * maxHeightRatio);
  const bottomPadding = useSheetBottomPadding() + SKIRT;

  useEffect(() => {
    if (!visible) return;
    Keyboard.dismiss();
    dragY.value = 0;
    releaseVelocity.value = 0;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, dragY, releaseVelocity, onClose]);

  const panToDismiss = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-8, 8])
        .onBegin(() => {
          cancelAnimation(dragY);
        })
        .onStart((e) => {
          dragOrigin.value = dragY.value - e.translationY;
        })
        .onUpdate((e) => {
          dragY.value = rubberBandClamp(dragOrigin.value + e.translationY, 0, Infinity, SKIRT);
        })
        .onEnd((e) => {
          if (dragY.value + projectedDistance(e.velocityY) > sheetHeight.value / 2) {
            releaseVelocity.value = e.velocityY;
            runOnJS(onClose)();
          } else {
            dragY.value = withSpring(0, { ...SHEET_SPRING, velocity: e.velocityY });
          }
        })
        .onFinalize((_, success) => {
          if (!success) dragY.value = withSpring(0, SHEET_SPRING);
        }),
    [dragOrigin, dragY, onClose, releaseVelocity, sheetHeight]
  );

  const sheetExiting = (values: ExitAnimationsValues): LayoutAnimation => {
    'worklet';
    return {
      initialValues: { transform: [{ translateY: 0 }] },
      animations: {
        transform: [
          {
            translateY: withSpring(values.currentHeight, {
              ...SHEET_SPRING,
              velocity: releaseVelocity.value,
              overshootClamping: true,
            }),
          },
        ],
      },
    };
  };

  const dragStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: dragY.value - keyboard.height.value }],
  }));

  const dimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(dragY.value, [0, sheetHeight.value], [1, 0], Extrapolation.CLAMP),
  }));

  if (!visible) return null;

  return (
    <View style={styles.portal} pointerEvents="box-none">
      <Animated.View
        entering={FadeIn.duration(180)}
        exiting={FadeOut.duration(220)}
        style={styles.backdrop}
      >
        <Animated.View style={[styles.backdropFill, dimStyle]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        </Animated.View>
      </Animated.View>

      <Animated.View entering={sheetEntering} exiting={sheetExiting} style={styles.sheetAnchor}>
        <Animated.View
          style={dragStyle}
          onLayout={(e) => {
            sheetHeight.value = e.nativeEvent.layout.height - SKIRT;
          }}
        >
          <LiquidGlass
            surface="sheet"
            radius={radii.sheet}
            topRadiusOnly
            style={{ maxHeight: maxHeight + SKIRT }}
            contentStyle={[
              styles.sheetInner,
              floatingHeader && styles.sheetInnerFloating,
              {
                maxHeight: maxHeight + SKIRT,
                paddingBottom: footer ? 0 : bottomPadding,
              },
            ]}
          >
            <GestureDetector gesture={panToDismiss}>
              <View style={floatingHeader ? styles.floatingHeader : styles.handleZone}>
                {floatingHeader ? (
                  <LinearGradient
                    pointerEvents="none"
                    colors={HEADER_FEATHER}
                    locations={[0, 0.7, 1]}
                    style={StyleSheet.absoluteFill}
                  />
                ) : null}
                <Pressable
                  onPress={onClose}
                  hitSlop={{ top: 10, left: 40, right: 40 }}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  style={styles.handleDragArea}
                >
                  <View style={styles.handleBar} />
                </Pressable>
                <View style={styles.headerRow}>
                  <View style={styles.titleDragArea}>
                    <Text style={styles.title} numberOfLines={1}>
                      {title ?? ''}
                    </Text>
                  </View>
                  {accessory}
                </View>
              </View>
            </GestureDetector>

            {footer ? <View style={styles.footerContent}>{children}</View> : children}
            {footer ? (
              <View
                style={[styles.floatingFooter, { paddingBottom: bottomPadding }]}
                pointerEvents="box-none"
              >
                <LinearGradient
                  pointerEvents="none"
                  colors={FOOTER_FEATHER}
                  locations={[0, 0.42, 1]}
                  style={StyleSheet.absoluteFill}
                />
                {footer}
              </View>
            ) : null}
          </LiquidGlass>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  portal: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 40,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  backdropFill: {
    flex: 1,
    backgroundColor: colors.scrim,
  },
  sheetAnchor: {
    width: '100%',
    marginBottom: -SKIRT,
  },
  sheetInner: {
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  sheetInnerFloating: {
    paddingTop: 0,
  },
  handleZone: {
    paddingBottom: 12,
  },
  floatingFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: SHEET_FOOTER_FEATHER,
    paddingHorizontal: 20,
  },
  footerContent: {
    flexShrink: 1,
    paddingBottom: SKIRT,
  },
  floatingHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1,
    height: SHEET_HEADER_HEIGHT,
    paddingTop: 10,
    paddingHorizontal: 20,
  },
  handleDragArea: {
    paddingTop: 2,
    paddingBottom: 12,
    alignItems: 'center',
  },
  handleBar: {
    width: 38,
    height: 4,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  titleDragArea: {
    flex: 1,
    justifyContent: 'center',
    minHeight: 32,
  },
  title: {
    fontSize: 17,
    fontFamily: fonts.bold,
    letterSpacing: -0.25,
    color: colors.text,
  },
});
