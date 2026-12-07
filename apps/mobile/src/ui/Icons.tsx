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

/** Points up; rotate it to point down */
export function ArrowIcon({ color = '#F8FAFC', size = 12 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 19V5M6 11l6-6 6 6"
        stroke={color}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function FilterIcon({ color = '#F8FAFC', size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 7h9M17 7h3M4 17h3M11 17h9"
        stroke={color}
        strokeWidth={1.7}
        strokeLinecap="round"
      />
      <Circle cx={15} cy={7} r={2.2} stroke={color} strokeWidth={1.7} />
      <Circle cx={9} cy={17} r={2.2} stroke={color} strokeWidth={1.7} />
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

export function CheckIcon({ color = '#F8FAFC', size = 16 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M5.5 12.6L10 17.1L18.5 7.5"
        stroke={color}
        strokeWidth={2.3}
        strokeLinecap="round"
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

export function ScanFrameIcon({ color = '#F8FAFC', size = 19 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4.5 8.5V6.5C4.5 5.4 5.4 4.5 6.5 4.5H8.5M15.5 4.5H17.5C18.6 4.5 19.5 5.4 19.5 6.5V8.5M19.5 15.5V17.5C19.5 18.6 18.6 19.5 17.5 19.5H15.5M8.5 19.5H6.5C5.4 19.5 4.5 18.6 4.5 17.5V15.5"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Rect x={8.5} y={7.5} width={7} height={9} rx={1.4} stroke={color} strokeWidth={1.55} />
    </Svg>
  );
}

export function FlashIcon({
  color = '#F8FAFC',
  size = 18,
  filled = false,
}: IconProps & { filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M13.2 3.5L6.5 13H12L10.8 20.5L17.5 11H12L13.2 3.5Z"
        stroke={color}
        fill={filled ? color : 'none'}
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function PlusIcon({ color = '#F8FAFC', size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 5.5V18.5M5.5 12H18.5" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

export function TrashIcon({ color = '#F8FAFC', size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4.8 7H19.2M9.6 7V5.2C9.6 4.6 10 4.2 10.6 4.2H13.4C14 4.2 14.4 4.6 14.4 5.2V7M6.8 7L7.6 18.6C7.7 19.4 8.3 20 9.1 20H14.9C15.7 20 16.3 19.4 16.4 18.6L17.2 7"
        stroke={color}
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function CardsIcon({ color = '#F8FAFC', size = 19 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={4} y={9.6} width={16} height={10.6} rx={2.2} stroke={color} strokeWidth={1.7} />
      <Path d="M6.2 6.6H17.8M8.6 3.8H15.4" stroke={color} strokeWidth={1.7} strokeLinecap="round" />
    </Svg>
  );
}

export function ListIcon({ color = '#F8FAFC', size = 18 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M9 6.5H19M9 12H19M9 17.5H19"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
      <Circle cx={5} cy={6.5} r={1.2} fill={color} />
      <Circle cx={5} cy={12} r={1.2} fill={color} />
      <Circle cx={5} cy={17.5} r={1.2} fill={color} />
    </Svg>
  );
}

export function MoreIcon({ color = '#F8FAFC', size = 16 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={6} r={1.6} fill={color} />
      <Circle cx={12} cy={12} r={1.6} fill={color} />
      <Circle cx={12} cy={18} r={1.6} fill={color} />
    </Svg>
  );
}


export function PencilIcon({ color = '#F8FAFC', size = 16 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M14.6 5.8L18.2 9.4M4.8 19.2L5.6 15.4L15.9 5.1C16.6 4.4 17.7 4.4 18.4 5.1L18.9 5.6C19.6 6.3 19.6 7.4 18.9 8.1L8.6 18.4L4.8 19.2Z"
        stroke={color}
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function GripIcon({ color = '#F8FAFC', size = 16 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5 9H19M5 15H19" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}
