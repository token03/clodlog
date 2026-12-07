import type { ComponentRef, ReactNode, RefObject } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { HUD_DOCK_WIDTH, HUD_GAP, HUD_SLOT, HudLayer, useHudSquish } from '../../ui/HudMorph';
import { CloseIcon, FilterIcon, SearchIcon, SortIcon } from '../../ui/Icons';
import { LiquidGlass } from '../../ui/LiquidGlass';
import { colors, fonts, radii } from '../../ui/theme';
import { useSelection } from '../selection/CardSelection';
import { SelectionActions } from '../selection/SelectionActions';
import { SortBar, type SortBarProps } from './SortBar';

export const SEARCH_HUD_HEIGHT = HUD_SLOT;

interface SearchHudProps {
  inputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  query: string;
  onChangeQuery: (query: string) => void;
  placeholder: string;
  autoFocus?: boolean;
  /** Shown at the end of an empty search field */
  emptyAccessory?: ReactNode;
  onFocusChange?: (focused: boolean) => void;
  filterCount: number;
  onOpenFilters: () => void;
  sort: SortBarProps;
  /** Lights the sort button when the order differs from the screen's default */
  sortCustomized: boolean;
  sorting: boolean;
  onToggleSort: () => void;
}

/**
 * The card list HUD shared by search and set screens: search field, filter, sort. It keeps the tab
 * bar's geometry, so moving between screens swaps contents in place. Sorting turns the field into
 * the sort bar; selecting turns it into the selection actions.
 */
export function SearchHud({
  inputRef,
  query,
  onChangeQuery,
  placeholder,
  autoFocus = false,
  emptyAccessory,
  onFocusChange,
  filterCount,
  onOpenFilters,
  sort,
  sortCustomized,
  sorting,
  onToggleSort,
}: SearchHudProps) {
  const selecting = useSelection((s) => s.active);
  const clearSelection = useSelection((s) => s.clear);
  const mode = selecting ? 'select' : sorting ? 'sort' : 'search';
  const dockSquish = useHudSquish(mode);
  const filterSquish = useHudSquish(selecting);
  const sortSquish = useHudSquish(mode !== 'search');

  return (
    <View style={styles.row} pointerEvents="box-none">
      <Animated.View style={[styles.dock, dockSquish]}>
        <Pressable onPress={() => inputRef.current?.focus()} disabled={mode !== 'search'}>
          <LiquidGlass interactive radius={radii.pill} contentStyle={styles.dockInner}>
            <HudLayer shown={mode === 'search'} style={styles.search}>
              <SearchIcon color={colors.textSecondary} size={15} />
              <TextInput
                ref={inputRef}
                autoFocus={autoFocus}
                value={query}
                onChangeText={onChangeQuery}
                onFocus={() => onFocusChange?.(true)}
                onBlur={() => onFocusChange?.(false)}
                placeholder={placeholder}
                placeholderTextColor={colors.textMuted}
                returnKeyType="search"
                autoCorrect={false}
                style={styles.input}
              />
              {query.length > 0 ? (
                <Pressable
                  onPress={() => onChangeQuery('')}
                  hitSlop={10}
                  accessibilityLabel="Clear search"
                >
                  <CloseIcon color={colors.textSecondary} size={14} />
                </Pressable>
              ) : (
                emptyAccessory
              )}
            </HudLayer>
            <HudLayer shown={mode === 'sort'} style={StyleSheet.absoluteFill}>
              <SortBar {...sort} style={styles.fill} />
            </HudLayer>
            <HudLayer shown={mode === 'select'} style={StyleSheet.absoluteFill}>
              <SelectionActions style={styles.fill} />
            </HudLayer>
          </LiquidGlass>
        </Pressable>
      </Animated.View>

      <Animated.View style={filterSquish}>
        <Pressable
          onPress={onOpenFilters}
          disabled={selecting}
          hitSlop={8}
          accessibilityLabel={filterCount > 0 ? `Filters, ${filterCount} on` : 'Filters'}
        >
          <LiquidGlass
            interactive
            active={filterCount > 0 && !selecting}
            radius={radii.pill}
            contentStyle={[styles.circle, selecting && styles.dimmed]}
          >
            <FilterIcon color={filterCount > 0 ? colors.text : colors.textSecondary} size={18} />
          </LiquidGlass>
        </Pressable>
      </Animated.View>

      <Animated.View style={sortSquish}>
        <Pressable
          onPress={selecting ? clearSelection : onToggleSort}
          hitSlop={8}
          accessibilityLabel={
            selecting ? 'Cancel selection' : sorting ? 'Done sorting' : 'Sort cards'
          }
        >
          <LiquidGlass
            interactive
            active={sortCustomized && mode === 'search'}
            radius={radii.pill}
            contentStyle={styles.circle}
          >
            <HudLayer shown={mode === 'search'}>
              <SortIcon color={sortCustomized ? colors.text : colors.textSecondary} size={17} />
            </HudLayer>
            <HudLayer shown={mode !== 'search'} style={styles.overlay}>
              <CloseIcon color={colors.text} size={16} />
            </HudLayer>
          </LiquidGlass>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: HUD_GAP,
  },
  dock: {
    width: HUD_DOCK_WIDTH,
  },
  dockInner: {
    height: HUD_SLOT,
  },
  search: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 15,
    gap: 8,
  },
  input: {
    flex: 1,
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.text,
    paddingVertical: 0,
  },
  fill: {
    flex: 1,
  },
  circle: {
    width: HUD_SLOT,
    height: HUD_SLOT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dimmed: {
    opacity: 0.4,
  },
});
