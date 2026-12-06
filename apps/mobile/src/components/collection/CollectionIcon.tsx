import { Pressable, ScrollView, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { CollectionIconName } from '../../stores/collectionStore';
import { hapticSelect } from '../../ui/haptics';
import { colors, radii } from '../../ui/theme';

const PATHS: Record<CollectionIconName, string> = {
  check: 'M5.5 12.5L9.5 16.5L18.5 7.5',
  heart:
    'M12 19.5C12 19.5 4.5 15.1 4.5 9.9C4.5 7.6 6.3 5.8 8.6 5.8C10 5.8 11.3 6.5 12 7.6C12.7 6.5 14 5.8 15.4 5.8C17.7 5.8 19.5 7.6 19.5 9.9C19.5 15.1 12 19.5 12 19.5Z',
  star: 'M12 3.8L14.5 8.9L20.1 9.7L16.05 13.65L17 19.25L12 16.6L7 19.25L7.95 13.65L3.9 9.7L9.5 8.9Z',
  sparkle:
    'M12 3.5C12.6 7.9 14.1 9.4 18.5 10C14.1 10.6 12.6 12.1 12 16.5C11.4 12.1 9.9 10.6 5.5 10C9.9 9.4 11.4 7.9 12 3.5ZM18.5 15.5C18.8 17.3 19.4 17.9 21.2 18.2C19.4 18.5 18.8 19.1 18.5 20.9C18.2 19.1 17.6 18.5 15.8 18.2C17.6 17.9 18.2 17.3 18.5 15.5Z',
  bolt: 'M13.2 3.5L5.8 13.2H11.4L10.3 20.5L17.7 10.8H12.1Z',
  flame:
    'M12 20.5C8.4 20.5 6 18.1 6 14.9C6 11.5 8.6 9.7 9.6 6.5C10.5 8.1 11.2 9.1 12.4 9.7C12.6 7.3 13.6 5.3 15.2 3.5C15.8 7.1 18 9.7 18 14.7C18 18.1 15.6 20.5 12 20.5Z',
  drop: 'M12 3.8C15 7.4 17.6 10.7 17.6 13.9C17.6 17 15.1 19.5 12 19.5C8.9 19.5 6.4 17 6.4 13.9C6.4 10.7 9 7.4 12 3.8Z',
  leaf: 'M5 19C5 11 10 5.5 19 5C19 14 13.5 19 6 19ZM5 19L12 12',
  moon: 'M19 14.5C17.9 17.4 15.1 19.5 11.8 19.5C7.6 19.5 4.5 16.4 4.5 12.2C4.5 8.9 6.6 6.1 9.5 5C9.1 5.9 8.9 6.9 8.9 8C8.9 12 12 15.1 16 15.1C17.1 15.1 18.1 14.9 19 14.5Z',
  crown: 'M4.5 18H19.5M5.2 15L4 7.2L8.6 10.6L12 5L15.4 10.6L20 7.2L18.8 15Z',
  gem: 'M7 4.5H17L20.5 9L12 19.5L3.5 9ZM3.5 9H20.5M9.5 4.5L8 9L12 19.5L16 9L14.5 4.5',
};

/** Icons a custom collection can wear; the defaults keep check and heart */
export const PICKABLE_ICONS: readonly CollectionIconName[] = [
  'star',
  'sparkle',
  'bolt',
  'flame',
  'drop',
  'leaf',
  'moon',
  'crown',
  'gem',
];

export function CollectionIcon({
  name,
  size = 14,
  color = colors.text,
}: {
  name: CollectionIconName;
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d={PATHS[name]}
        stroke={color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function IconPicker({
  value,
  onChange,
}: {
  value: CollectionIconName;
  onChange: (icon: CollectionIconName) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.picker}
    >
      {PICKABLE_ICONS.map((icon) => {
        const selected = icon === value;
        return (
          <Pressable
            key={icon}
            onPress={() => {
              hapticSelect();
              onChange(icon);
            }}
            accessibilityLabel={icon}
            accessibilityState={{ selected }}
            style={[styles.option, selected && styles.optionSelected]}
          >
            <CollectionIcon name={icon} size={18} color={selected ? colors.text : colors.textMuted} />
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  picker: {
    gap: 6,
    paddingVertical: 8,
  },
  option: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
  },
  optionSelected: {
    backgroundColor: colors.surfaceActive,
  },
});
