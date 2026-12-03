import Svg, { Circle, Path, Rect } from 'react-native-svg';

export interface IconProps {
  color?: string;
  size?: number;
}

export function SearchIcon({ color = '#F8FAFC', size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={11} cy={11} r={6.8} stroke={color} strokeWidth={1.75} />
      <Path d="M16.2 16.2L20.5 20.5" stroke={color} strokeWidth={1.75} strokeLinecap="round" />
    </Svg>
  );
}

export function CloseIcon({ color = '#9CA3AF', size = 16 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6 6L18 18M18 6L6 18"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function GridIcon({ color = '#F8FAFC', size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={4} y={4} width={6.8} height={6.8} rx={1.6} stroke={color} strokeWidth={1.7} />
      <Rect x={13.2} y={4} width={6.8} height={6.8} rx={1.6} stroke={color} strokeWidth={1.7} />
      <Rect x={4} y={13.2} width={6.8} height={6.8} rx={1.6} stroke={color} strokeWidth={1.7} />
      <Rect x={13.2} y={13.2} width={6.8} height={6.8} rx={1.6} stroke={color} strokeWidth={1.7} />
    </Svg>
  );
}

const CHEVRON_PATHS = {
  left: 'M14.5 6.5L9 12l5.5 5.5',
  right: 'M9.5 6.5L15 12l-5.5 5.5',
  down: 'M6.5 9.5L12 15l5.5-5.5',
  up: 'M6.5 14.5L12 9l5.5 5.5',
} as const;

export function ChevronIcon({
  color = '#F8FAFC',
  size = 16,
  direction = 'right',
}: IconProps & { direction?: 'left' | 'right' | 'down' | 'up' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d={CHEVRON_PATHS[direction]}
        stroke={color}
        strokeWidth={1.85}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function SortIcon({ color = '#F8FAFC', size = 17 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M7 5v14M7 5l-3 3M7 5l3 3M17 19V5M17 19l-3-3M17 19l3-3"
        stroke={color}
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function HeartIcon({
  color = '#F8FAFC',
  size = 18,
  filled = false,
}: IconProps & { filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 20.2C12 20.2 4.2 15.2 4.2 9.4C4.2 6.8 6.2 4.8 8.7 4.8C10.2 4.8 11.4 5.5 12 6.6C12.6 5.5 13.8 4.8 15.3 4.8C17.8 4.8 19.8 6.8 19.8 9.4C19.8 15.2 12 20.2 12 20.2Z"
        stroke={color}
        fill={filled ? color : 'none'}
        strokeWidth={1.75}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function CheckCircleIcon({
  color = '#F8FAFC',
  size = 18,
  filled = false,
}: IconProps & { filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle
        cx={12}
        cy={12}
        r={8.5}
        stroke={color}
        fill={filled ? color : 'none'}
        strokeWidth={1.75}
      />
      <Path
        d="M8.5 12.2L10.9 14.6L15.8 9.6"
        stroke={filled ? '#06070B' : color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
