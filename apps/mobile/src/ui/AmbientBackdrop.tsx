import { StyleSheet, useWindowDimensions } from 'react-native';
import { Canvas, Fill, Shader } from '@shopify/react-native-skia';
import {
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { getBackdropEffect } from './backdropShader';

/** Background travel relative to content scroll */
const PARALLAX = 0.45;

export function AmbientBackdrop({ scrollY }: { scrollY?: SharedValue<number> }) {
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const resting = useSharedValue(0);
  const scroll = scrollY && !reduceMotion ? scrollY : resting;
  const effect = getBackdropEffect();

  const uniforms = useDerivedValue(() => ({
    size: [width, height],
    scroll: scroll.value * PARALLAX,
  }));

  return (
    <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Fill>
        <Shader source={effect} uniforms={uniforms} />
      </Fill>
    </Canvas>
  );
}
