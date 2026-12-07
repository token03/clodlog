import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, LayoutAnimation, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated from 'react-native-reanimated';
import { EraSection } from '../components/browse/EraSection';
import { useTabAction } from '../components/tab/TabActions';
import { preloadSearchIndex } from '../services/cards';
import { setsCatalogQuery } from '../services/sets';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { EdgeFeathers } from '../ui/EdgeFeathers';
import { tabBarInset, useTabBarVisibility } from '../ui/TabBarVisibilityContext';
import { colors, fonts } from '../ui/theme';

const DEFAULT_OPEN_ERAS = 2;

export function BrowseScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { hideProgress, scrollY, scrollHandlers } = useTabBarVisibility();
  const { data: catalog, isPending, error } = useQuery(setsCatalogQuery);
  const [eraOverrides, setEraOverrides] = useState<Record<string, boolean>>({});

  const toggleEra = useCallback((title: string, open: boolean) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setEraOverrides((prev) => ({ ...prev, [title]: open }));
  }, []);

  const bottomPadding = tabBarInset(insets.bottom) + 74;

  useTabAction(useCallback(() => router.push('/search'), [router]));

  useEffect(() => {
    const idle = requestIdleCallback(() => void preloadSearchIndex());
    return () => cancelIdleCallback(idle);
  }, []);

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
          contentContainerStyle={{ paddingTop: insets.top + 18, paddingBottom: bottomPadding }}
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
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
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
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.textMuted,
  },
});
