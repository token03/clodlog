import type { ComponentType } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CheckCircleIcon,
  GridIcon,
  HeartIcon,
  SearchIcon,
  type IconProps,
} from '../../ui/Icons';
import { LiquidGlass } from '../../ui/LiquidGlass';
import { colors, radii } from '../../ui/theme';
import { TabButton } from './TabButton';

type TabScreenName = 'index' | 'collection' | 'wishlist';

type TabScreenConfig = {
  name: TabScreenName;
  title: string;
  Icon: ComponentType<IconProps>;
};

export const TAB_SCREENS: readonly TabScreenConfig[] = [
  { name: 'index', title: 'Browse', Icon: GridIcon },
  { name: 'collection', title: 'Owned', Icon: CheckCircleIcon },
  { name: 'wishlist', title: 'Wishlist', Icon: HeartIcon },
];

export interface CustomTabBarProps extends BottomTabBarProps {
  onOpenSearch: () => void;
}

export function TabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  onOpenSearch,
}: CustomTabBarProps) {
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom + 10, 18);

  return (
    <View pointerEvents="box-none" style={[styles.wrapper, { bottom: bottomInset }]}>
      <View style={styles.dockGroup}>
        <View style={styles.dock}>
          <LiquidGlass interactive radius={radii.pill} contentStyle={styles.row}>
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
          </LiquidGlass>
        </View>

        <Pressable onPress={onOpenSearch} hitSlop={8} accessibilityLabel="Search cards and sets">
          <LiquidGlass interactive radius={radii.pill} contentStyle={styles.searchCircle}>
            <SearchIcon color={colors.text} size={19} />
          </LiquidGlass>
        </Pressable>
      </View>
    </View>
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
    gap: 10,
  },
  dock: {
    width: 196,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    paddingHorizontal: 5,
    gap: 4,
  },
  searchCircle: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
