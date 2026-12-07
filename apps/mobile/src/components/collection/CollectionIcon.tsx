import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import type { CollectionIconName } from '../../stores/collectionStore';
import { hapticSelect } from '../../ui/haptics';
import { colors, radii } from '../../ui/theme';

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(255, 255, 255, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const DEFAULT_ICON_COLORS: Record<CollectionIconName, string> = {
  check: colors.owned,
  heart: colors.danger,
  star: '#FBBF24',
  sparkle: '#C084FC',
  bolt: '#FDE047',
  flame: '#FB923C',
  drop: '#38BDF8',
  leaf: '#4ADE80',
  moon: '#818CF8',
  crown: '#F59E0B',
  gem: '#2DD4BF',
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

export const PICKABLE_COLORS: readonly string[] = [
  '#FBBF24',
  '#FB923C',
  '#F87171',
  '#F472B6',
  '#C084FC',
  '#818CF8',
  '#38BDF8',
  '#2DD4BF',
  '#4ADE80',
];

function IconGlyph({ name, fill }: { name: CollectionIconName; fill: string }) {
  switch (name) {
    case 'check':
      return (
        <>
          <Circle cx={12} cy={12} r={9.2} fill={fill} />
          <Path
            d="M8.3 12.2L10.8 14.7L15.9 9.5"
            stroke="#06070B"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      );
    case 'heart':
      return (
        <Path
          d="M12 20.4C12 20.4 3.8 15.2 3.8 9.3C3.8 6.5 6 4.4 8.7 4.4C10.3 4.4 11.5 5.2 12 6.4C12.5 5.2 13.7 4.4 15.3 4.4C18 4.4 20.2 6.5 20.2 9.3C20.2 15.2 12 20.4 12 20.4Z"
          fill={fill}
        />
      );
    case 'star':
      return (
        <Path
          d="M12 2.8L14.75 8.4L20.9 9.3L16.45 13.65L17.5 19.8L12 16.9L6.5 19.8L7.55 13.65L3.1 9.3L9.25 8.4Z"
          fill={fill}
          stroke={fill}
          strokeWidth={1.1}
          strokeLinejoin="round"
        />
      );
    case 'sparkle':
      return (
        <>
          <Path
            d="M11 2.8C11.7 7.6 13.4 9.3 18.2 10C13.4 10.7 11.7 12.4 11 17.2C10.3 12.4 8.6 10.7 3.8 10C8.6 9.3 10.3 7.6 11 2.8Z"
            fill={fill}
          />
          <Path
            d="M18.3 14.6C18.6 16.7 19.3 17.4 21.4 17.7C19.3 18 18.6 18.7 18.3 20.8C18 18.7 17.3 18 15.2 17.7C17.3 17.4 18 16.7 18.3 14.6Z"
            fill={fill}
          />
        </>
      );
    case 'bolt':
      return (
        <Path
          d="M13.6 2.8L5.2 13.4H11.2L10 21.2L18.8 10.6H12.6L13.6 2.8Z"
          fill={fill}
          stroke={fill}
          strokeWidth={0.9}
          strokeLinejoin="round"
        />
      );
    case 'flame':
      return (
        <>
          <Path
            d="M12.2 21C8.1 21 5.4 18.3 5.4 14.6C5.4 10.9 8.2 8.7 9.4 5.4C10.4 7.1 11.1 8.1 12.3 8.8C12.5 6.4 13.6 4.4 15.3 2.8C16.2 6.5 18.6 9.3 18.6 14.5C18.6 18.3 16 21 12.2 21Z"
            fill={fill}
          />
          <Path
            d="M12.1 18.4C10.6 18.4 9.6 17.3 9.6 15.8C9.6 14.4 10.7 13.5 11.5 12.1C12.2 13.2 13.8 14.1 13.8 15.8C13.8 17.3 13.1 18.4 12.1 18.4Z"
            fill="#06070B"
            opacity={0.28}
          />
        </>
      );
    case 'drop':
      return (
        <>
          <Path
            d="M12 3.1C15.4 7.1 18.2 10.6 18.2 14.1C18.2 17.6 15.4 20.4 12 20.4C8.6 20.4 5.8 17.6 5.8 14.1C5.8 10.6 8.6 7.1 12 3.1Z"
            fill={fill}
          />
          <Path
            d="M9.1 14.4C9.1 16 10.1 17.2 11.5 17.5"
            stroke="#FFFFFF"
            strokeOpacity={0.34}
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        </>
      );
    case 'leaf':
      return (
        <>
          <Path
            d="M5.2 18.8C5.2 10.4 10.4 4.8 19.2 4.6C19 13.6 13.6 19 5.2 18.8Z"
            fill={fill}
          />
          <Path
            d="M5.6 18.4L13.2 10.8"
            stroke="#06070B"
            strokeOpacity={0.38}
            strokeWidth={1.7}
            strokeLinecap="round"
          />
        </>
      );
    case 'moon':
      return (
        <Path
          d="M19.5 14.4C18.3 17.6 15.2 19.9 11.6 19.9C7.1 19.9 3.8 16.5 3.8 12.1C3.8 8.5 6.1 5.4 9.3 4.2C8.9 5.2 8.7 6.3 8.7 7.5C8.7 11.9 12.1 15.3 16.5 15.3C17.6 15.3 18.6 15 19.5 14.4Z"
          fill={fill}
        />
      );
    case 'crown':
      return (
        <>
          <Path
            d="M4.6 15.8L3.4 7.4L8.4 10.8L12 4.6L15.6 10.8L20.6 7.4L19.4 15.8Z"
            fill={fill}
            stroke={fill}
            strokeWidth={0.9}
            strokeLinejoin="round"
          />
          <Rect x={4.4} y={17.4} width={15.2} height={2.4} rx={1.2} fill={fill} />
        </>
      );
    case 'gem':
      return (
        <>
          <Path d="M6.8 4.4H17.2L21 9.2L12 20.2L3 9.2Z" fill={fill} />
          <Path
            d="M3.5 9.2H20.5M9.5 4.5L8.2 9.2L12 19.8L15.8 9.2L14.5 4.5"
            stroke="#06070B"
            strokeOpacity={0.26}
            strokeWidth={1.25}
            strokeLinejoin="round"
          />
        </>
      );
  }
}

export function CollectionIcon({
  name,
  size = 14,
  color,
}: {
  name: CollectionIconName;
  size?: number;
  color?: string;
}) {
  const fill = color ?? DEFAULT_ICON_COLORS[name];
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <IconGlyph name={name} fill={fill} />
    </Svg>
  );
}

export function IconPicker({
  value,
  color,
  onChange,
}: {
  value: CollectionIconName;
  color?: string;
  onChange: (icon: CollectionIconName, color: string) => void;
}) {
  const activeColor = color ?? DEFAULT_ICON_COLORS[value];

  return (
    <View style={styles.pickerWrap}>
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
                onChange(icon, DEFAULT_ICON_COLORS[icon]);
              }}
              accessibilityLabel={icon}
              accessibilityState={{ selected }}
              style={[styles.option, selected && styles.optionSelected]}
            >
              <CollectionIcon
                name={icon}
                size={18}
                color={selected ? activeColor : DEFAULT_ICON_COLORS[icon]}
              />
            </Pressable>
          );
        })}
      </ScrollView>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.swatches}
      >
        {PICKABLE_COLORS.map((swatch) => {
          const selected = swatch.toLowerCase() === activeColor.toLowerCase();
          return (
            <Pressable
              key={swatch}
              onPress={() => {
                hapticSelect();
                onChange(value, swatch);
              }}
              accessibilityLabel={`Color ${swatch}`}
              accessibilityState={{ selected }}
              style={[styles.swatchRing, selected && styles.swatchRingSelected]}
            >
              <View style={[styles.swatchDot, { backgroundColor: swatch }]} />
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  pickerWrap: {
    paddingVertical: 6,
    gap: 6,
  },
  picker: {
    gap: 6,
  },
  option: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
  },
  optionSelected: {
    backgroundColor: colors.surfaceActive,
  },
  swatches: {
    gap: 8,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  swatchRing: {
    width: 26,
    height: 26,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  swatchRingSelected: {
    borderColor: colors.text,
  },
  swatchDot: {
    width: 18,
    height: 18,
    borderRadius: radii.pill,
  },
});
