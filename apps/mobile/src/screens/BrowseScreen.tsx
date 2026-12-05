import { useCallback, useState } from 'react';
import { ActivityIndicator, LayoutAnimation, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { EraSection } from '../components/browse/EraSection';
import {
  SEARCH_PILL_HEIGHT,
  SEARCH_PLACEHOLDER,
  SearchPill,
  searchPillText,
} from '../components/search/SearchPill';
import { preloadSearchIndex } from '../services/cards';
import { setsCatalogQuery } from '../services/sets';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { EdgeFeathers } from '../ui/EdgeFeathers';
import { tabBarInset, useTabBarVisibility } from '../ui/TabBarVisibilityContext';
import { colors } from '../ui/theme';

const DEFAULT_OPEN_ERAS = 2;

export function BrowseScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { hideProgress, scrollY, isHidden, scrollHandlers } = useTabBarVisibility();
  const { data: catalog, isPending, error } = useQuery(setsCatalogQuery);
  const [eraOverrides, setEraOverrides] = useState<Record<string, boolean>>({});

  const toggleEra = useCallback((title: string, open: boolean) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setEraOverrides((prev) => ({ ...prev, [title]: open }));
  }, []);

  const searchTop = insets.top + 8;
  const chromeTravel = searchTop + SEARCH_PILL_HEIGHT;
  const bottomPadding = tabBarInset(insets.bottom) + 74;

  const searchBarStyle = useAnimatedStyle(() => ({
    opacity: 1 - hideProgress.value,
    transform: [{ translateY: -hideProgress.value * chromeTravel }],
  }));

  const openSearch = useCallback(() => router.push('/search'), [router]);
  const warmSearch = useCallback(() => void preloadSearchIndex(), []);

  return (
    <View style={styles.root}>
      <AmbientBackdrop scrollY={scrollY} />

      {isPending ? (
        <View style={styles.centered}>
          <ActivityIndicator size="small" color={colors.textSecondary} />
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <Text style={styles.emptyText}>Unable to load sets</Text>
        </View>
      ) : (
        <Animated.ScrollView
          contentContainerStyle={{ paddingTop: chromeTravel + 18, paddingBottom: bottomPadding }}
          showsVerticalScrollIndicator={false}
          {...scrollHandlers}
        >
          <View style={styles.eras}>
            {catalog.series.map((series, index) => (
              <EraSection
                key={series.title}
                series={series}
                open={eraOverrides[series.title] ?? index < DEFAULT_OPEN_ERAS}
                onToggle={toggleEra}
              />
            ))}
          </View>
        </Animated.ScrollView>
      )}

      <EdgeFeathers
        topHeight={insets.top + 22}
        bottomHeight={bottomPadding}
        hideProgress={hideProgress}
      />

      <Animated.View
        pointerEvents={isHidden ? 'none' : 'box-none'}
        style={[styles.searchBar, { top: searchTop }, searchBarStyle]}
      >
        <Pressable
          onPressIn={warmSearch}
          onPress={openSearch}
          accessibilityRole="search"
          accessibilityLabel="Search cards and sets"
        >
          <SearchPill>
            <Text style={searchPillText.placeholder}>{SEARCH_PLACEHOLDER}</Text>
          </SearchPill>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  searchBar: {
    position: 'absolute',
    left: 14,
    right: 14,
  },
  eras: {
    paddingHorizontal: 16,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 14,
    color: colors.textMuted,
  },
});
