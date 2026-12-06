import { Skia, type SkRuntimeEffect } from '@shopify/react-native-skia';

/**
 * Smoked-glass nocturnal aura: desaturated slate-blue, twilight indigo, and smoky plum
 * lobes with a faint pearl light veil, domain-warped so it drifts like soft light over
 * obsidian without competing with card artwork. One pass, no loops, seamless over 0..2π.
 */
const BACKDROP_SOURCE = `
uniform float2 size;
uniform float scroll;
uniform float time;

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

  float2 wuv = uv + float2(
    sin(uv.y * 2.1 + time + s * 0.4),
    cos(uv.x * 2.0 - time + s * 0.3)
  ) * 0.08;

  float3 color = mix(float3(0.030, 0.034, 0.048), float3(0.014, 0.016, 0.022), xy.y / size.y);

  float b1 = 0.115 + 0.025 * sin(time + 0.4);
  color += float3(0.24, 0.34, 0.48) * b1 * glow(
    wuv,
    float2(
      0.20 + 0.22 * sin(time + s * 0.6),
      h * (0.20 + 0.12 * cos(time * 2.0 + s * 0.35))
    ),
    0.64 + 0.06 * sin(time)
  );

  float b2 = 0.115 + 0.025 * cos(time + 1.2);
  color += float3(0.22, 0.24, 0.46) * b2 * glow(
    wuv,
    float2(
      0.84 - 0.20 * cos(time + 0.8 + s * 0.5),
      h * (0.50 + 0.16 * sin(time + 1.1 + s * 0.35))
    ),
    0.70 + 0.06 * cos(time + 1.0)
  );

  float b3 = 0.075 + 0.020 * sin(time * 2.0 + 2.1);
  color += float3(0.34, 0.24, 0.38) * b3 * glow(
    wuv,
    float2(
      0.32 + 0.24 * cos(time + 2.2 + s * 0.45),
      h * (0.82 - 0.14 * sin(time + 0.6 + s * 0.55))
    ),
    0.60
  );

  float veil = 0.5 + 0.5 * sin((wuv.x * 1.4 - wuv.y * 0.9) * 2.6 + time);
  color += float3(0.42, 0.48, 0.58) * (0.032 * veil * veil);

  float2 centered = (xy / size - 0.5) * float2(1.0, 0.78);
  color *= 1.0 - 0.34 * smoothstep(0.30, 0.86, length(centered));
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
