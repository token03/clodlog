import { Platform } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useTabBar } from '../../contexts/TabBarContext';
import type { ComponentType } from 'react';
import { BookOpen, Camera, MoreHorizontal, Search } from '@tamagui/lucide-icons';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getTokens, getVariableValue, styled, useTheme, XStack } from 'tamagui';
import { TabButton } from './TabButton';

type TabScreenName = 'index' | 'browse' | 'scan' | 'more';

type TabScreenConfig = {
  name: TabScreenName;
  title: string;
  Icon: ComponentType<any>;
};

export const TAB_SCREENS: readonly TabScreenConfig[] = [
  { name: 'index', title: 'Index', Icon: BookOpen },
  { name: 'browse', title: 'Browse', Icon: Search },
  { name: 'scan', title: 'Scan', Icon: Camera },
  { name: 'more', title: 'Settings', Icon: MoreHorizontal },
];

const FloatingBar = styled(XStack, {
  name: 'FloatingBar',
  pos: 'absolute',
  l: '$5',
  r: '$5',
  h: '$6',
  px: '$2',
  ai: 'center',
  bg: '$background',
  br: '$10',
});

const AndroidFloatingBar = styled(FloatingBar, {
  elevation: 8,
});

const IosFloatingBar = styled(FloatingBar, {
  shadowColor: '$shadowColor',
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: 0.12,
  shadowRadius: 12,
});

const BarContainer = Platform.OS === 'ios' ? IosFloatingBar : AndroidFloatingBar;

const AnimatedBarContainer = Animated.createAnimatedComponent(BarContainer);

export function TabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const tokens = getTokens();
  const { tabBarOffset } = useTabBar();

  const animatedStyle = useAnimatedStyle(() => {
    return {
      transform: [{ translateY: tabBarOffset.value }],
    };
  });

  const activeColor = theme.accent1.val;
  const inactiveColor = theme.color.val;
  const iconSize = Number(getVariableValue(tokens.size.$1));
  const minimumBottomInset = Number(getVariableValue(tokens.space.$5));
  const bottomInset = Math.max(insets.bottom, minimumBottomInset);

  return (
    <AnimatedBarContainer b={bottomInset} style={animatedStyle}>
      {state.routes.map((route, index) => {
        const isFocused = state.index === index;
        const descriptor = descriptors[route.key];
        const { options } = descriptor;

        const onPress = () => {
          const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });

          if (!isFocused && !event.defaultPrevented) {
            navigation.navigate(route.name, route.params);
          }
        };

        const onLongPress = () => {
          navigation.emit({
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
            accessibilityLabel={options.tabBarAccessibilityLabel}
            testID={options.tabBarButtonTestID}
          >
            {options.tabBarIcon?.({
              focused: isFocused,
              color: isFocused ? activeColor : inactiveColor,
              size: iconSize,
            })}
          </TabButton>
        );
      })}
    </AnimatedBarContainer>
  );
}