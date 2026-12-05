import { useMemo } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';
import { colors } from './theme';

interface CardAuraBackdropProps {
  glowRgb: readonly [number, number, number];
  imageUri?: string | null;
  cardCenterY?: number;
  cardWidth?: number;
  cardHeight?: number;
  tiltX?: SharedValue<number>;
  tiltY?: SharedValue<number>;
  sheetProgress?: SharedValue<number>;
}

const OVERSCAN = 64;

function rgba(rgb: readonly [number, number, number], alpha: number): string {
  const r = Math.round(Math.max(0, Math.min(1, rgb[0])) * 255);
  const g = Math.round(Math.max(0, Math.min(1, rgb[1])) * 255);
  const b = Math.round(Math.max(0, Math.min(1, rgb[2])) * 255);
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

function shiftCompanionRgb(
  rgb: readonly [number, number, number]
): readonly [number, number, number] {
  return [
    Math.min(1, rgb[0] * 0.8 + rgb[2] * 0.3),
    Math.min(1, rgb[1] * 0.76 + rgb[0] * 0.18),
    Math.min(1, rgb[2] * 0.86 + rgb[1] * 0.26),
  ];
}

export function CardAuraBackdrop({
  glowRgb,
  imageUri,
  tiltX,
  tiltY,
  sheetProgress,
}: CardAuraBackdropProps) {
  const palette = useMemo(() => {
    const companion = shiftCompanionRgb(glowRgb);
    return {
      top: rgba(glowRgb, 0.22),
      mid: rgba(glowRgb, 0.32),
      low: rgba(companion, 0.22),
      bottom: rgba(companion, 0.1),
    };
  }, [glowRgb]);

  const parallaxStyle = useAnimatedStyle(() => {
    const tx = tiltX ? tiltX.value : 0;
    const ty = tiltY ? tiltY.value : 0;
    const progress = sheetProgress ? sheetProgress.value : 0;
    const shiftY = interpolate(progress, [0, 1], [0, -18], Extrapolation.CLAMP);
    const opacity = interpolate(progress, [0, 1], [1, 0.66], Extrapolation.CLAMP);

    return {
      opacity,
      transform: [
        { translateX: -tx * 14 },
        { translateY: -ty * 14 + shiftY },
      ],
    };
  });

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.fallback]}>
      <Animated.View style={[styles.overscanLayer, parallaxStyle]}>
        <LinearGradient
          colors={[palette.top, palette.mid, palette.low, palette.bottom, colors.bg]}
          locations={[0, 0.34, 0.62, 0.86, 1]}
          style={StyleSheet.absoluteFill}
        />

        {imageUri ? (
          <ExpoImage
            source={imageUri}
            blurRadius={Platform.OS === 'ios' ? 72 : 44}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={220}
            style={[StyleSheet.absoluteFill, styles.artworkBloom]}
          />
        ) : null}

        <LinearGradient
          colors={[
            'rgba(6, 7, 11, 0.36)',
            'rgba(6, 7, 11, 0.14)',
            'rgba(6, 7, 11, 0.16)',
            'rgba(6, 7, 11, 0.34)',
            'rgba(6, 7, 11, 0.58)',
          ]}
          locations={[0, 0.2, 0.62, 0.84, 1]}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: {
    backgroundColor: colors.bg,
    overflow: 'hidden',
  },
  overscanLayer: {
    position: 'absolute',
    top: -OVERSCAN,
    left: -OVERSCAN,
    right: -OVERSCAN,
    bottom: -OVERSCAN,
  },
  artworkBloom: {
    opacity: 0.58,
  },
});
