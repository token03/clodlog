import { useEffect, type ReactNode } from 'react';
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
  FadeIn,
  FadeOut,
  runOnJS,
  SlideInDown,
  SlideOutDown,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CloseIcon } from './Icons';
import { LiquidGlass } from './LiquidGlass';
import { colors, radii } from './theme';

export interface GlassSheetProps {
  visible: boolean;
  title?: string;
  /** Extra control beside the close button */
  accessory?: ReactNode;
  onClose: () => void;
  maxHeightRatio?: number;
  children: ReactNode;
}

export function GlassSheet({
  visible,
  title,
  accessory,
  onClose,
  maxHeightRatio = 0.74,
  children,
}: GlassSheetProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const dragY = useSharedValue(0);
  const keyboard = useAnimatedKeyboard();

  useEffect(() => {
    if (!visible) return;
    Keyboard.dismiss();
    dragY.value = 0;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, dragY, onClose]);

  const panToDismiss = Gesture.Pan()
    .activeOffsetY([8, 999])
    .onUpdate((e) => {
      dragY.value = Math.max(0, e.translationY);
    })
    .onEnd((e) => {
      if (e.translationY > 72 || e.velocityY > 520) {
        runOnJS(onClose)();
      } else {
        dragY.value = withSpring(0, { damping: 16, stiffness: 260, mass: 0.55 });
      }
    });

  const dragStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: dragY.value - keyboard.height.value }],
  }));

  if (!visible) return null;

  return (
    <View style={styles.portal} pointerEvents="box-none">
      <Animated.View
        entering={FadeIn.duration(180)}
        exiting={FadeOut.duration(150)}
        style={styles.backdrop}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Close"
        />
      </Animated.View>

      <Animated.View
        entering={SlideInDown.springify().damping(19).stiffness(240).mass(0.65)}
        exiting={SlideOutDown.duration(170)}
        style={[styles.sheetAnchor, dragStyle]}
      >
        <LiquidGlass
          surface="sheet"
          radius={radii.sheet}
          topRadiusOnly
          style={{ maxHeight: Math.round(windowHeight * maxHeightRatio) }}
          contentStyle={[styles.sheetInner, { paddingBottom: Math.max(insets.bottom + 14, 24) }]}
        >
          <GestureDetector gesture={panToDismiss}>
            <View style={styles.handleZone}>
              <View style={styles.handleBar} />
              <View style={styles.headerRow}>
                <Text style={styles.title} numberOfLines={1}>
                  {title ?? ''}
                </Text>
                {accessory}
                <Pressable
                  onPress={onClose}
                  hitSlop={10}
                  style={styles.closeBtn}
                  accessibilityLabel="Close"
                >
                  <CloseIcon color={colors.textSecondary} size={16} />
                </Pressable>
              </View>
            </View>
          </GestureDetector>

          {children}
        </LiquidGlass>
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
    backgroundColor: colors.scrim,
  },
  sheetAnchor: {
    width: '100%',
  },
  sheetInner: {
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  handleZone: {
    paddingBottom: 12,
  },
  handleBar: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.25,
    color: colors.text,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
