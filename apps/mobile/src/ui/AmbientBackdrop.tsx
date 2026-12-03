import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { colors } from './theme';

interface AmbientBackdropProps {
  glowRgb?: readonly [number, number, number];
  glowIntensity?: number;
}

const DEFAULT_GLOW: readonly [number, number, number] = [0.49, 0.83, 0.99];

export function AmbientBackdrop({
  glowRgb = DEFAULT_GLOW,
  glowIntensity = 0.14,
}: AmbientBackdropProps) {
  const r = Math.round(glowRgb[0] * 255);
  const g = Math.round(glowRgb[1] * 255);
  const b = Math.round(glowRgb[2] * 255);
  const topTint = `rgba(${r}, ${g}, ${b}, ${glowIntensity})`;
  const midTint = `rgba(${r}, ${g}, ${b}, ${(glowIntensity * 0.42).toFixed(3)})`;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient
        colors={['#0D111C', colors.bg, '#050609']}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={[topTint, midTint, 'transparent']}
        locations={[0, 0.34, 0.72]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 0.78 }}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}
