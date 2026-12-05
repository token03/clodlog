import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { HudLayer } from '../../ui/HudMorph';
import { SearchIcon } from '../../ui/Icons';
import { LiquidGlass } from '../../ui/LiquidGlass';
import { colors, radii } from '../../ui/theme';

export const SEARCH_PILL_HEIGHT = 48;
export const SEARCH_PLACEHOLDER = 'Cards, sets, numbers, artists';

/** The search capsule; `swap` replaces its contents in place while `swapped` */
export function SearchPill({
  children,
  swap,
  swapped = false,
}: {
  children: ReactNode;
  swap?: ReactNode;
  swapped?: boolean;
}) {
  return (
    <LiquidGlass interactive radius={radii.pill}>
      <HudLayer shown={!swapped} style={styles.inner}>
        <SearchIcon color={colors.textSecondary} size={16} />
        {children}
      </HudLayer>
      {swap ? (
        <HudLayer shown={swapped} style={StyleSheet.absoluteFill}>
          {swap}
        </HudLayer>
      ) : null}
    </LiquidGlass>
  );
}

export const searchPillText = StyleSheet.create({
  input: {
    flex: 1,
    fontSize: 15,
    color: colors.text,
    paddingVertical: 0,
  },
  placeholder: {
    flex: 1,
    fontSize: 15,
    color: colors.textMuted,
  },
});

const styles = StyleSheet.create({
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    height: SEARCH_PILL_HEIGHT,
    paddingHorizontal: 15,
    gap: 9,
  },
});
