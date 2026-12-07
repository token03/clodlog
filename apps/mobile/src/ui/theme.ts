export const colors = {
  bg: '#06070B',
  surface: 'rgba(12, 15, 23, 0.78)',
  surfaceGlassBar: 'rgba(9, 11, 18, 0.28)',
  surfaceGlassChip: 'rgba(22, 26, 38, 0.5)',
  surfaceGlassSheet: 'rgba(10, 13, 21, 0.68)',
  surfaceSheetFallback: 'rgba(12, 15, 25, 0.92)',
  surfaceActive: 'rgba(248, 250, 252, 0.16)',
  chipBg: 'rgba(255, 255, 255, 0.08)',
  scrim: 'rgba(3, 5, 10, 0.56)',
  text: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#94A3B8',
  accentGlow: '#7DD3FC',
  owned: '#6EE7B7',
  danger: '#FB7185',
  hairline: 'rgba(255, 255, 255, 0.09)',
  glassBorder: 'rgba(255, 255, 255, 0.17)',
  glassBorderActive: 'rgba(255, 255, 255, 0.42)',
} as const;

export const radii = {
  sm: 10,
  md: 16,
  lg: 22,
  sheet: 28,
  pill: 999,
} as const;

/** Plus Jakarta Sans, one family per weight since custom fonts can't synthesise weights on Android */
export const fonts = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
} as const;
