import { useEffect, useState, type ComponentType } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { CardsIcon, CloseIcon, GridIcon, ScanFrameIcon, type IconProps } from '../../ui/Icons';
import { hapticImpact, hapticSelect, hapticTap } from '../../ui/haptics';
import { HUD_DOCK_WIDTH, HUD_GAP, HUD_SLOT, HudLayer, useHudSquish } from '../../ui/HudMorph';
import { LiquidGlass } from '../../ui/LiquidGlass';
import { tabBarInset, tabBarTravel, useTabBarVisibility } from '../../ui/TabBarVisibilityContext';
import { usePressScale } from '../../ui/usePressScale';
import { colors, radii } from '../../ui/theme';
import { useSelection } from '../selection/CardSelection';
import { SelectionActions } from '../selection/SelectionActions';
import { TabButton } from './TabButton';

const DOCK_PAD = 5;
const TAB_GAP = 4;
const PILL_SPRING = {
  damping: 20,
  stiffness: 290,
  mass: 0.62,
};

type TabScreenName = 'index' | 'collection';

type TabScreenConfig = {
  name: TabScreenName;
  title: string;
  Icon: ComponentType<IconProps>;
};

export const TAB_SCREENS: readonly TabScreenConfig[] = [
  { name: 'index', title: 'Browse', Icon: GridIcon },
  { name: 'collection', title: 'Collections', Icon: CardsIcon },
];

export function TabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const bottomInset = tabBarInset(insets.bottom);
  const hideOffset = tabBarTravel(insets.bottom);
  const tabCount = Math.max(1, state.routes.length);
  const [rowWidth, setRowWidth] = useState(HUD_DOCK_WIDTH - 2);
  const innerWidth = Math.max(0, rowWidth - DOCK_PAD * 2);
  const pillWidth = (innerWidth - TAB_GAP * (tabCount - 1)) / tabCount;
  const activeIndex = useSharedValue(state.index);
  const { hideProgress, isHidden, show } = useTabBarVisibility();
  const selecting = useSelection((s) => s.active);
  const clearSelection = useSelection((s) => s.clear);
  const dockSquish = useHudSquish(selecting);
  const circleSquish = useHudSquish(selecting);
  const circlePress = usePressScale(0.86);
  const shutterFlash = useSharedValue(0);

  useEffect(() => {
    activeIndex.value = withSpring(state.index, PILL_SPRING);
    show();
  }, [state.index, activeIndex, show]);

  const activePillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: activeIndex.value * (pillWidth + TAB_GAP) }],
  }));

  const shutterFlashStyle = useAnimatedStyle(() => ({
    opacity: shutterFlash.value,
  }));

  const onCirclePress = () => {
    if (selecting) {
      hapticTap();
      clearSelection();
      return;
    }
    hapticImpact();
    shutterFlash.value = withSequence(
      withTiming(0.32, { duration: 45 }),
      withTiming(0, { duration: 220 })
    );
    router.push('/card/scan');
  };

  const dockHideStyle = useAnimatedStyle(() => {
    const h = hideProgress.value;
    return {
      opacity: 1 - h,
      transform: [{ translateY: h * hideOffset }, { scale: 1 - h * 0.08 }],
    };
  });

  return (
    <Animated.View
      pointerEvents={isHidden ? 'none' : 'box-none'}
      style={[styles.wrapper, { bottom: bottomInset }, dockHideStyle]}
    >
      <View style={styles.dockGroup}>
        <Animated.View style={[styles.dock, dockSquish]}>
          <LiquidGlass interactive radius={radii.pill} contentStyle={styles.row}>
            <HudLayer shown={!selecting} style={styles.fill}>
              <View
                style={styles.rowMeasure}
                onLayout={(e) => {
                  const w = e.nativeEvent.layout.width;
                  if (w > 0 && Math.abs(w - rowWidth) > 0.5) {
                    setRowWidth(w);
                  }
                }}
              >
                <Animated.View
                  pointerEvents="none"
                  style={[styles.activePill, { width: pillWidth }, activePillStyle]}
                />
                {state.routes.map((route, index) => {
                  const isFocused = state.index === index;
                  const descriptor = descriptors[route.key];
                  if (!descriptor) return null;
                  const { options } = descriptor;

                  const onPress = () => {
                    const event = emitter.emit({
                      type: 'tabPress',
                      target: route.key,
                      canPreventDefault: true,
                    });
                    if (!isFocused && !event.defaultPrevented) {
                      hapticSelect();
                      navigateToTab(route.key);
                    }
                  };

                  const onLongPress = () => {
                    emitter.emit({
                      type: 'tabLongPress',
                      target: route.key,
                    });
                  };

                  return (
                    <TabButton
                      key={route.key}
                      isFocused={isFocused}
                      onPress={onPress}
                      onLongPress={onLongPress}
                      accessibilityLabel={options.title}
                      testID={options.tabBarButtonTestID}
                    >
                      {options.tabBarIcon?.({
                        focused: isFocused,
                        color: isFocused ? colors.text : colors.textMuted,
                        size: 19,
                      })}
                    </TabButton>
                  );
                })}
              </View>
            </HudLayer>
            <HudLayer shown={selecting} style={StyleSheet.absoluteFill}>
              <SelectionActions style={styles.fill} />
            </HudLayer>
          </LiquidGlass>
        </Animated.View>

        <Animated.View style={[circleSquish, circlePress.style]}>
          <Pressable
            onPressIn={circlePress.onPressIn}
            onPressOut={circlePress.onPressOut}
            onPress={onCirclePress}
            hitSlop={8}
            accessibilityLabel={selecting ? 'Cancel selection' : 'Scan card with camera'}
          >
            <LiquidGlass interactive radius={radii.pill} contentStyle={styles.circle}>
              <Animated.View pointerEvents="none" style={[styles.shutterFlash, shutterFlashStyle]} />
              <HudLayer shown={!selecting}>
                <ScanFrameIcon color={colors.text} size={19} />
              </HudLayer>
              <HudLayer shown={selecting} style={styles.circleOverlay}>
                <CloseIcon color={colors.text} size={16} />
              </HudLayer>
            </LiquidGlass>
          </Pressable>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  dockGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: HUD_GAP,
  },
  dock: {
    width: HUD_DOCK_WIDTH,
  },
  row: {
    height: HUD_SLOT,
  },
  rowMeasure: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: DOCK_PAD,
    gap: TAB_GAP,
  },
  activePill: {
    position: 'absolute',
    left: DOCK_PAD,
    top: 5,
    height: 38,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceActive,
  },
  circle: {
    width: HUD_SLOT,
    height: HUD_SLOT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterFlash: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.text,
  },
  circleOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fill: {
    flex: 1,
  },
});
