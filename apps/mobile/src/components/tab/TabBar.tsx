import { useEffect, useState, type ComponentType } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import {
  CardsIcon,
  CloseIcon,
  GridIcon,
  ListIcon,
  ScanFrameIcon,
  SearchIcon,
  type IconProps,
} from '../../ui/Icons';
import { hapticImpact, hapticSelect, hapticTap } from '../../ui/haptics';
import { HUD_DOCK_WIDTH, HUD_GAP, HUD_SLOT, HudLayer, useHudSquish } from '../../ui/HudMorph';
import { LiquidGlass } from '../../ui/LiquidGlass';
import { tabBarInset, tabBarTravel, useTabBarVisibility } from '../../ui/TabBarVisibilityContext';
import { usePressScale } from '../../ui/usePressScale';
import { colors, radii } from '../../ui/theme';
import { useSelection } from '../selection/CardSelection';
import { SelectionActions } from '../selection/SelectionActions';
import { useRunTabAction } from './TabActions';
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
  /** The tab's own button beside the scanner, run through the screen's useTabAction */
  action: { label: string; Icon: ComponentType<IconProps> };
};

export const TAB_SCREENS: readonly TabScreenConfig[] = [
  {
    name: 'index',
    title: 'Browse',
    Icon: GridIcon,
    action: { label: 'Search cards and sets', Icon: SearchIcon },
  },
  {
    name: 'collection',
    title: 'Collections',
    Icon: CardsIcon,
    action: { label: 'All collections', Icon: ListIcon },
  },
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
  const actionSquish = useHudSquish(state.index);
  const actionPress = usePressScale(0.86);
  const runTabAction = useRunTabAction();
  const focusedAction = TAB_SCREENS.find((tab) => tab.name === state.routes[state.index]?.name);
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
              <Animated.View
                pointerEvents="none"
                style={[styles.shutterFlash, shutterFlashStyle]}
              />
              <HudLayer shown={!selecting}>
                <ScanFrameIcon color={colors.text} size={19} />
              </HudLayer>
              <HudLayer shown={selecting} style={styles.circleOverlay}>
                <CloseIcon color={colors.text} size={16} />
              </HudLayer>
            </LiquidGlass>
          </Pressable>
        </Animated.View>

        <Animated.View style={[actionSquish, actionPress.style]}>
          <Pressable
            onPressIn={actionPress.onPressIn}
            onPressOut={actionPress.onPressOut}
            onPress={() => {
              hapticTap();
              runTabAction();
            }}
            disabled={selecting}
            hitSlop={8}
            accessibilityLabel={focusedAction?.action.label}
          >
            <LiquidGlass
              interactive
              radius={radii.pill}
              contentStyle={[styles.circle, selecting && styles.dimmed]}
            >
              {state.routes.map((route, index) => {
                const tab = TAB_SCREENS.find((screen) => screen.name === route.name);
                return tab ? (
                  <ActionGlyph
                    key={route.key}
                    index={index}
                    activeIndex={activeIndex}
                    Icon={tab.action.Icon}
                  />
                ) : null;
              })}
            </LiquidGlass>
          </Pressable>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

/**
 * One tab's glyph in the shared action button. It rides the same spring as the tab highlight,
 * spinning out as its tab slides away while the next tab's glyph spins in from the other side.
 */
function ActionGlyph({
  index,
  activeIndex,
  Icon,
}: {
  index: number;
  activeIndex: SharedValue<number>;
  Icon: ComponentType<IconProps>;
}) {
  const style = useAnimatedStyle(() => {
    const offset = activeIndex.value - index;
    const distance = Math.min(Math.abs(offset), 1);
    return {
      opacity: interpolate(distance, [0, 0.6], [1, 0], Extrapolation.CLAMP),
      transform: [
        { translateX: -offset * 14 },
        { rotate: `${-offset * 150}deg` },
        { scale: interpolate(distance, [0, 1], [1, 0.35], Extrapolation.CLAMP) },
      ],
    };
  });

  return (
    <Animated.View pointerEvents="none" style={[styles.circleOverlay, style]}>
      <Icon color={colors.text} size={19} />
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
  dimmed: {
    opacity: 0.4,
  },
});
