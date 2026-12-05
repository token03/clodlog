import { useMemo } from 'react';
import { Canvas, Fill, Image, ImageShader, Shader } from '@shopify/react-native-skia';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { getPageCurlEffect } from './pageCurlShader';
import type { PageImages } from './usePageImages';

const MAX_RADIUS_RATIO = 0.17;
const RADIUS_RAMP = 6;
const MAX_SHADOW = 0.5;
const CURL_EPSILON = 0.001;

interface BinderCanvasProps {
  width: number;
  height: number;
  /** Rendered pages; holds at least one, and a missing page underneath is left blank */
  images: SharedValue<PageImages>;
  /** Fractional page position: page floor(position) is turned by its fractional part */
  position: SharedValue<number>;
  /** Peak fold tilt in radians; positive lifts the lower corner first */
  tilt: SharedValue<number>;
  lastPage: number;
}

/** Draws the page underneath, then the page being turned rolling over it */
export function BinderCanvas({
  width,
  height,
  images,
  position,
  tilt,
  lastPage,
}: BinderCanvasProps) {
  const effect = getPageCurlEffect();
  const rect = useMemo(() => ({ x: 0, y: 0, width, height }), [width, height]);

  const turn = useDerivedValue(() => {
    const clamped = Math.min(Math.max(position.value, 0), lastPage);
    const index = Math.floor(clamped + CURL_EPSILON);
    return { index, progress: Math.max(clamped - index, 0) };
  });

  const under = useDerivedValue(() => {
    const { index, progress } = turn.value;
    return progress > CURL_EPSILON ? (images.value[index + 1] ?? null) : (images.value[index] ?? null);
  });

  const turning = useDerivedValue(() => {
    const pages = images.value;
    return pages[turn.value.index] ?? Object.values(pages)[0]!;
  });

  const uniforms = useDerivedValue(() => {
    const { progress: t } = turn.value;
    const curling = t > CURL_EPSILON;
    const radius = curling ? width * MAX_RADIUS_RATIO * Math.min(1, t * RADIUS_RAMP) : 1;
    const fade = 1 - Math.min(Math.max((t - 0.75) / 0.25, 0), 1);
    return {
      size: [width, height],
      fold: curling ? width * (1 - t) - (Math.PI * radius) / 2 : width * 2,
      angle: tilt.value * Math.sin(Math.PI * t),
      radius,
      shadow: curling ? MAX_SHADOW * Math.min(1, t * 10) * fade : 0,
    };
  });

  return (
    <Canvas style={{ width, height }}>
      <Image image={under} fit="fill" {...rect} />
      <Fill>
        <Shader source={effect} uniforms={uniforms}>
          <ImageShader image={turning} fit="fill" rect={rect} tx="decal" ty="decal" />
        </Shader>
      </Fill>
    </Canvas>
  );
}
