import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  LayoutAnimation,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { CardSet } from '@clodlog/shared';
import { getSetsBySeries } from '../services/sets';
import { BrowseSetButton } from '../components/browse/BrowseSetButton';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { ChevronIcon } from '../ui/Icons';
import { colors } from '../ui/theme';

interface EraGroup {
  title: string;
  sets: CardSet[];
}

export function BrowseScreen() {
  const insets = useSafeAreaInsets();
  const [expandedEras, setExpandedEras] = useState<Record<string, boolean>>({});
  const [initialized, setInitialized] = useState(false);

  const {
    data: setsBySeries,
    isLoading: setsLoading,
    error: setsError,
  } = useQuery({
    queryKey: ['sets'],
    queryFn: () => getSetsBySeries(),
  });

  const groups = useMemo<EraGroup[]>(() => {
    if (!setsBySeries) return [];
    return Object.keys(setsBySeries)
      .reverse()
      .map((series) => ({
        title: series,
        sets: [...(setsBySeries[series] ?? [])].reverse(),
      }))
      .filter((g) => g.sets.length > 0);
  }, [setsBySeries]);

  // Expand the newest 2 eras by default; keep older eras neatly collapsed in accordions
  useEffect(() => {
    if (initialized || groups.length === 0) return;
    const defaults: Record<string, boolean> = {};
    for (const g of groups.slice(0, 2)) {
      defaults[g.title] = true;
    }
    setExpandedEras(defaults);
    setInitialized(true);
  }, [groups, initialized]);

  const toggleEra = useCallback((title: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedEras((prev) => ({ ...prev, [title]: !prev[title] }));
  }, []);

  const bottomPadding = Math.max(insets.bottom + 10, 18) + 74;

  return (
    <View style={styles.root}>
      <AmbientBackdrop />

      {setsLoading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="small" color={colors.textSecondary} />
        </View>
      ) : setsError ? (
        <View style={styles.centered}>
          <Text style={styles.emptyText}>Unable to load sets</Text>
        </View>
      ) : (
        <ScrollView
          style={styles.list}
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: insets.top + 8,
            paddingBottom: bottomPadding,
          }}
          showsVerticalScrollIndicator={false}
        >
          {groups.map((group) => {
            const open = Boolean(expandedEras[group.title]);
            return (
              <View key={group.title} style={styles.eraBlock}>
                <Pressable
                  onPress={() => toggleEra(group.title)}
                  style={({ pressed }) => [styles.eraHeader, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
                >
                  <Text style={styles.eraTitle}>{group.title}</Text>
                  <View style={styles.eraRight}>
                    <Text style={styles.eraCount}>{group.sets.length}</Text>
                    <ChevronIcon
                      direction={open ? 'down' : 'right'}
                      color={open ? colors.text : colors.textMuted}
                      size={16}
                    />
                  </View>
                </Pressable>

                {open ? (
                  <View style={styles.eraBody}>
                    {group.sets.map((set) => (
                      <BrowseSetButton key={set.id} set={set} />
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </ScrollView>
      )}

      <LinearGradient
        pointerEvents="none"
        colors={['rgba(6, 7, 11, 0.72)', 'rgba(6, 7, 11, 0)']}
        style={[styles.topFeather, { height: insets.top + 22 }]}
      />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(6, 7, 11, 0)', 'rgba(6, 7, 11, 0.78)']}
        style={[styles.bottomFeather, { height: bottomPadding }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  list: {
    flex: 1,
  },
  eraBlock: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.hairline,
  },
  eraHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 54,
    paddingVertical: 14,
  },
  pressed: {
    opacity: 0.7,
  },
  eraTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.25,
    color: colors.text,
  },
  eraRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  eraCount: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  eraBody: {
    paddingBottom: 6,
  },
  topFeather: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  bottomFeather: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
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
