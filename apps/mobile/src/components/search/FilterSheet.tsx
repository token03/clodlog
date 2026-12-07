import { memo, useCallback, useDeferredValue, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type ListRenderItem } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import {
  activeFilterCount,
  sectionApplies,
  toggleFilter,
  withoutHiddenFilters,
  type CardFilters,
  type FacetKey,
  type FilterOption,
  type FilterSection,
} from '../../services/cardFilters';
import { groupThousands, normalizeText } from '../../services/text';
import {
  GlassSheet,
  SHEET_FOOTER_FEATHER,
  SHEET_HEADER_HEIGHT,
  useSheetBottomPadding,
  useSheetScroll,
} from '../../ui/GlassSheet';
import { hapticSelect } from '../../ui/haptics';
import { ChevronIcon, CloseIcon, SearchIcon } from '../../ui/Icons';
import { colors, fonts, radii } from '../../ui/theme';

const SET_SUGGESTIONS = 12;
const GROUP_LAYOUT = LinearTransition.duration(220);
const SHOW_BUTTON_HEIGHT = 48;
const sectionKey = (section: FilterSection) => section.key;

interface FilterSheetProps {
  visible: boolean;
  sections: readonly FilterSection[];
  filters: CardFilters;
  /** Cards these filters would show, or undefined when nothing narrows the cards yet */
  countFor: (filters: CardFilters) => number | undefined;
  onApply: (filters: CardFilters) => void;
  onClose: () => void;
}

/**
 * Every filter as a dropdown of glass chips, summarising its picks while closed. Picks stay a draft
 * while the sheet is open, so tapping only redraws the chip and the count; the results behind
 * update once when the sheet closes. Sections render as a list, so opening mounts only the ones
 * on screen.
 */
export function FilterSheet(props: FilterSheetProps) {
  return props.visible ? <OpenFilterSheet {...props} /> : null;
}

function OpenFilterSheet({ sections, filters, countFor, onApply, onClose }: FilterSheetProps) {
  const [draft, setDraft] = useState(filters);
  const bottomPadding = useSheetBottomPadding();
  const { scrollOffset, scrollProps } = useSheetScroll();
  const [closedKeys, setClosedKeys] = useState<ReadonlySet<FacetKey>>(new Set());

  const countDraft = useDeferredValue<CardFilters | null>(draft, null);
  const count = useMemo(
    () => (countDraft ? countFor(countDraft) : undefined),
    [countDraft, countFor]
  );

  const toggle = useCallback(
    (key: FacetKey, value: string) => {
      hapticSelect();
      setDraft((current) => withoutHiddenFilters(toggleFilter(current, key, value), sections));
    },
    [sections]
  );

  const setOpen = useCallback((key: FacetKey, open: boolean) => {
    setClosedKeys((current) => {
      if (current.has(key) !== open) return current;
      const next = new Set(current);
      if (open) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const close = () => {
    onApply(draft);
    onClose();
  };

  const picked = activeFilterCount(draft);

  const shownSections = useMemo(
    () => sections.filter((section) => sectionApplies(section, draft)),
    [draft, sections]
  );

  const renderSection = useCallback<ListRenderItem<FilterSection>>(
    ({ item }) =>
      item.key === 'set' ? (
        <SetGroup
          section={item}
          filters={draft}
          open={!closedKeys.has(item.key)}
          onOpen={setOpen}
          onToggle={toggle}
        />
      ) : (
        <FilterGroup
          section={item}
          picked={draft[item.key]}
          open={!closedKeys.has(item.key)}
          onOpen={setOpen}
          onToggle={toggle}
        />
      ),
    [closedKeys, draft, setOpen, toggle]
  );

  return (
    <GlassSheet
      visible
      title="Filters"
      maxHeightRatio={0.84}
      floatingHeader
      scrollOffset={scrollOffset}
      onClose={close}
      footer={
        <Pressable onPress={close} style={styles.showButton} accessibilityRole="button">
          <Text style={styles.showLabel}>
            {count === undefined
              ? 'Done'
              : `Show ${groupThousands(String(count))} ${count === 1 ? 'card' : 'cards'}`}
          </Text>
        </Pressable>
      }
      accessory={
        picked > 0 ? (
          <Pressable onPress={() => setDraft({})} hitSlop={10} accessibilityLabel="Reset filters">
            <Text style={styles.reset}>Reset</Text>
          </Pressable>
        ) : null
      }
    >
      <Animated.FlatList
        {...scrollProps}
        data={shownSections}
        renderItem={renderSection}
        keyExtractor={sectionKey}
        itemLayoutAnimation={GROUP_LAYOUT}
        initialNumToRender={4}
        maxToRenderPerBatch={2}
        windowSize={5}
        style={styles.scroll}
        contentContainerStyle={[
          styles.sections,
          { paddingBottom: SHEET_FOOTER_FEATHER + SHOW_BUTTON_HEIGHT + bottomPadding },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      />
    </GlassSheet>
  );
}

const ChipGroup = memo(function ChipGroup({
  facet,
  options,
  picked,
  onToggle,
}: {
  facet: FacetKey;
  options: readonly FilterOption[];
  picked: readonly string[] | undefined;
  onToggle: (facet: FacetKey, value: string) => void;
}) {
  return (
    <View style={styles.chips}>
      {options.map((option) => (
        <FilterChip
          key={option.value}
          facet={facet}
          option={option}
          selected={picked?.includes(option.value) ?? false}
          onToggle={onToggle}
        />
      ))}
    </View>
  );
});

function summarize(section: FilterSection, picked: readonly string[] | undefined): string {
  if (!picked?.length) return '';
  return section.options
    .filter((option) => picked.includes(option.value))
    .map((option) => option.label)
    .join(', ');
}

function Disclosure({ open }: { open: boolean }) {
  return (
    <Animated.View
      style={{
        transform: [{ rotate: open ? '180deg' : '0deg' }],
        transitionProperty: 'transform',
        transitionDuration: 220,
      }}
    >
      <ChevronIcon direction="down" color={colors.textMuted} size={15} />
    </Animated.View>
  );
}

const FilterGroup = memo(function FilterGroup({
  section,
  picked,
  open,
  onOpen,
  onToggle,
}: {
  section: FilterSection;
  picked: readonly string[] | undefined;
  open: boolean;
  onOpen: (key: FacetKey, open: boolean) => void;
  onToggle: (facet: FacetKey, value: string) => void;
}) {
  return (
    <View style={styles.group}>
      <Pressable
        onPress={() => onOpen(section.key, !open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.groupHeader}
      >
        <Text style={styles.groupTitle}>{section.title}</Text>
        <Text style={styles.summary} numberOfLines={1}>
          {summarize(section, picked)}
        </Text>
        <Disclosure open={open} />
      </Pressable>
      {open ? (
        <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(100)}>
          <ChipGroup
            facet={section.key}
            options={section.options}
            picked={picked}
            onToggle={onToggle}
          />
        </Animated.View>
      ) : null}
    </View>
  );
});

/**
 * Sets are too many for chips, so the header doubles as a search field. Open, it lists picked
 * sets plus a short list narrowed by what's typed or by the picked series.
 */
function SetGroup({
  section,
  filters,
  open,
  onOpen,
  onToggle,
}: {
  section: FilterSection;
  filters: CardFilters;
  open: boolean;
  onOpen: (key: FacetKey, open: boolean) => void;
  onToggle: (facet: FacetKey, value: string) => void;
}) {
  const [text, setText] = useState('');
  const picked = filters.set;
  const series = filters.series;

  const shown = useMemo(() => {
    const words = normalizeText(text).split(' ').filter(Boolean);
    const inSeries = series && series.length > 0;
    const candidates =
      words.length > 0
        ? section.options.filter((o) => words.every((w) => o.keywords?.includes(w)))
        : inSeries
          ? section.options.filter((o) => o.group && series.includes(o.group))
          : section.options;
    const limited =
      words.length > 0 || !inSeries ? candidates.slice(0, SET_SUGGESTIONS) : candidates;
    const pickedOptions = section.options.filter(
      (o) => picked?.includes(o.value) && !limited.includes(o)
    );
    return [...pickedOptions, ...limited];
  }, [picked, section.options, series, text]);

  return (
    <View style={styles.group}>
      <Pressable
        onPress={() => onOpen(section.key, !open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={styles.groupHeader}
      >
        <Text style={styles.groupTitle}>{section.title}</Text>
        <Text style={styles.summary} numberOfLines={1}>
          {summarize(section, picked)}
        </Text>
        <Disclosure open={open} />
      </Pressable>
      {open ? (
        <Animated.View
          entering={FadeIn.duration(180)}
          exiting={FadeOut.duration(100)}
          style={styles.setBody}
        >
          <View style={styles.setSearch}>
            <SearchIcon color={colors.textMuted} size={14} />
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Search name or code"
              placeholderTextColor={colors.textMuted}
              autoCorrect={false}
              style={styles.setSearchInput}
            />
            {text.length > 0 ? (
              <Pressable
                onPress={() => setText('')}
                hitSlop={10}
                accessibilityLabel="Clear set search"
              >
                <CloseIcon color={colors.textSecondary} size={13} />
              </Pressable>
            ) : null}
          </View>
          <ChipGroup facet="set" options={shown} picked={picked} onToggle={onToggle} />
        </Animated.View>
      ) : null}
    </View>
  );
}

export const FilterChip = memo(function FilterChip({
  facet,
  option,
  selected,
  onToggle,
  removable = false,
}: {
  facet: FacetKey;
  option: FilterOption;
  selected: boolean;
  onToggle: (facet: FacetKey, value: string) => void;
  /** Shows a cross, for chips that only ever remove their filter */
  removable?: boolean;
}) {
  return (
    <Pressable
      onPress={() => onToggle(facet, option.value)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={removable ? `Remove ${option.label}` : option.label}
      style={({ pressed }) => [
        styles.chip,
        selected && styles.chipSelected,
        pressed && styles.chipPressed,
      ]}
    >
      {option.color ? <View style={[styles.dot, { backgroundColor: option.color }]} /> : null}
      <Text style={[styles.chipLabel, selected && styles.chipLabelSelected]}>{option.label}</Text>
      {removable ? <CloseIcon color={colors.text} size={11} /> : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  scroll: {
    flexShrink: 1,
  },
  sections: {
    paddingTop: SHEET_HEADER_HEIGHT,
  },
  group: {
    paddingBottom: 4,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
  },
  groupTitle: {
    fontSize: 15,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  summary: {
    flex: 1,
    textAlign: 'right',
    fontSize: 13.5,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    paddingBottom: 12,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 13,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderTopColor: 'rgba(255, 255, 255, 0.24)',
    borderLeftColor: 'rgba(255, 255, 255, 0.14)',
  },
  chipSelected: {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    borderColor: 'rgba(255, 255, 255, 0.22)',
    borderTopColor: 'rgba(255, 255, 255, 0.55)',
    borderLeftColor: 'rgba(255, 255, 255, 0.36)',
  },
  chipPressed: {
    opacity: 0.7,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  chipLabel: {
    fontSize: 13.5,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },
  chipLabelSelected: {
    color: colors.text,
    fontFamily: fonts.semibold,
  },
  setBody: {
    gap: 10,
  },
  setSearch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 38,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    borderTopColor: 'rgba(255, 255, 255, 0.18)',
  },
  setSearchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: fonts.regular,
    color: colors.text,
    paddingVertical: 0,
  },
  reset: {
    fontSize: 14,
    fontFamily: fonts.semibold,
    color: colors.textSecondary,
  },
  showButton: {
    height: SHOW_BUTTON_HEIGHT,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
  },
  showLabel: {
    fontSize: 15,
    fontFamily: fonts.bold,
    color: colors.bg,
  },
});
