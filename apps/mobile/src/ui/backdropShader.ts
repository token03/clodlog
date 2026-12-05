import { Skia, type SkRuntimeEffect } from '@shopify/react-native-skia';

/**
 * Three wide, soft glows (teal, indigo, plum) over a deep navy base. Pure gaussians,
 * so there are no edges anywhere. Scroll only drifts each glow around its home spot,
 * so they never leave the screen. Grain breaks up banding. One pass, no loops; it only
 * redraws when `scroll` changes.
 */
const BACKDROP_SOURCE = `
uniform float2 size;
uniform float scroll;

float hash(float2 p) {
  p = fract(p * float2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float glow(float2 uv, float2 center, float radius) {
  float2 d = uv - center;
  return exp(-dot(d, d) / (radius * radius));
}

half4 main(float2 xy) {
  float2 uv = xy / size.x;
  float h = size.y / size.x;
  float s = scroll / size.x;

  float3 color = mix(float3(0.040, 0.050, 0.086), float3(0.016, 0.020, 0.032), xy.y / size.y);
  color += float3(0.10, 0.42, 0.40) * 0.17 *
    glow(uv, float2(0.12 + 0.14 * sin(s * 0.8), h * (0.18 + 0.10 * sin(s * 0.5))), 0.62);
  color += float3(0.30, 0.26, 0.78) * 0.16 *
    glow(uv, float2(0.92 - 0.12 * sin(s * 0.6 + 1.0), h * (0.52 + 0.14 * cos(s * 0.45))), 0.68);
  color += float3(0.60, 0.24, 0.50) * 0.10 *
    glow(uv, float2(0.30 + 0.18 * cos(s * 0.55), h * (0.86 + 0.08 * sin(s * 0.7 + 2.0))), 0.58);

  float2 centered = (xy / size - 0.5) * float2(1.0, 0.75);
  color *= 1.0 - 0.3 * smoothstep(0.3, 0.8, length(centered));
  color += (hash(xy) - 0.5) * (2.5 / 255.0);
  return half4(half3(color), 1.0);
}
`;

let effect: SkRuntimeEffect | null = null;

export function getBackdropEffect(): SkRuntimeEffect {
  if (!effect) {
    effect = Skia.RuntimeEffect.Make(BACKDROP_SOURCE);
    if (!effect) throw new Error('Backdrop shader failed to compile');
  }
  return effect;
}
