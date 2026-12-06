import { useCallback } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Canvas, Fill, Shader } from '@shopify/react-native-skia';
import {
  cancelAnimation,
  Easing,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { getBackdropEffect } from './backdropShader';

/** Background travel relative to content scroll */
const PARALLAX = 0.45;
const DRIFT_CYCLE_MS = 34000;
const TWO_PI = Math.PI * 2;

export function AmbientBackdrop({ scrollY }: { scrollY?: SharedValue<number> }) {
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const resting = useSharedValue(0);
  const time = useSharedValue(0);
  const scroll = scrollY && !reduceMotion ? scrollY : resting;
  const effect = getBackdropEffect();

  useFocusEffect(
    useCallback(() => {
      if (reduceMotion) return;
      time.value = withRepeat(
        withTiming(time.value + TWO_PI, { duration: DRIFT_CYCLE_MS, easing: Easing.linear }),
        -1,
        false
      );
      return () => cancelAnimation(time);
    }, [reduceMotion, time])
  );

  const uniforms = useDerivedValue(() => ({
    size: [width, height],
    scroll: scroll.value * PARALLAX,
    time: time.value,
  }));

  return (
    <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Fill>
        <Shader source={effect} uniforms={uniforms} />
      </Fill>
    </Canvas>
  );
}
