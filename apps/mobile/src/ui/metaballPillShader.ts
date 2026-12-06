import { Skia, type SkRuntimeEffect } from '@shopify/react-native-skia';

export interface PillSegment {
  x: number;
  width: number;
}

export const METABALL_SPRING = {
  damping: 14,
  stiffness: 260,
  mass: 0.7,
};

const METABALL_K = 24;
const METABALL_GAP = 9;

/**
 * Two horizontal capsules blended with a polynomial smooth-minimum SDF so the
 * active pill stretches, pinches into a liquid neck, and merges into the next
 * segment instead of shrinking in place. One fragment pass, no loops.
 */
const METABALL_PILL_SOURCE = `
uniform float2 size;
uniform float4 blobA;
uniform float4 blobB;
uniform float smoothK;

float sdCapsuleX(float2 p, float cx, float halfBody, float r) {
  float dx = max(abs(p.x - cx) - halfBody, 0.0);
  return length(float2(dx, p.y)) - r;
}

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

half4 main(float2 xy) {
  float2 p = float2(xy.x, xy.y - size.y * 0.5);

  float d;
  if (blobA.w < 0.5 && blobB.w < 0.5) {
    return half4(0.0);
  } else if (blobB.w < 0.5) {
    d = sdCapsuleX(p, blobA.x, blobA.y, blobA.z);
  } else if (blobA.w < 0.5) {
    d = sdCapsuleX(p, blobB.x, blobB.y, blobB.z);
  } else {
    float dA = sdCapsuleX(p, blobA.x, blobA.y, blobA.z);
    float dB = sdCapsuleX(p, blobB.x, blobB.y, blobB.z);
    d = smoothK > 0.001 ? smin(dA, dB, smoothK) : min(dA, dB);
  }

  float mask = 1.0 - smoothstep(-0.75, 0.75, d);
  if (mask <= 0.001) return half4(0.0);

  float rim = smoothstep(-2.4, -0.35, d) * (1.0 - smoothstep(-0.35, 0.5, d));
  float topBias = clamp(0.5 - p.y / max(size.y, 1.0), 0.0, 1.0);
  float alpha = mask * (0.155 + rim * (0.05 + 0.09 * topBias));

  half3 tint = half3(0.973, 0.980, 0.988);
  return half4(tint * half(alpha), half(alpha));
}
`;

let effect: SkRuntimeEffect | null = null;

export function getMetaballPillEffect(): SkRuntimeEffect {
  if (!effect) {
    effect = Skia.RuntimeEffect.Make(METABALL_PILL_SOURCE);
    if (!effect) throw new Error('Metaball pill shader failed to compile');
  }
  return effect;
}

export function buildMetaballUniforms(
  width: number,
  height: number,
  radius: number,
  segments: readonly PillSegment[],
  position: number,
  offset: number,
  reduceMotion: boolean
) {
  'worklet';
  const count = segments.length;
  if (width <= 0 || count === 0) {
    return {
      size: [width, height],
      blobA: [0, 0, 0, 0],
      blobB: [0, 0, 0, 0],
      smoothK: 0,
    };
  }

  const clamped = Math.min(Math.max(position, 0), count - 1);
  const over = position - clamped;
  const from = Math.floor(clamped);
  const to = Math.min(from + 1, count - 1);
  const a = segments[from];
  const b = segments[to];
  if (!a || !b) {
    return {
      size: [width, height],
      blobA: [0, 0, 0, 0],
      blobB: [0, 0, 0, 0],
      smoothK: 0,
    };
  }

  const t = clamped - from;
  const aCenter = a.x + a.width / 2;
  const bCenter = b.x + b.width / 2;
  const aHalfBody = Math.max(a.width / 2 - radius, 0);
  const bHalfBody = Math.max(b.width / 2 - radius, 0);

  if (t <= 0.001 || t >= 0.999) {
    const atEnd = t >= 0.999;
    const center = atEnd ? bCenter : aCenter;
    const halfBody = atEnd ? bHalfBody : aHalfBody;
    if (reduceMotion || Math.abs(over) <= 0.001) {
      return {
        size: [width, height],
        blobA: [center - offset, halfBody, radius, 1],
        blobB: [0, 0, 0, 0],
        smoothK: 0,
      };
    }

    const dir = over > 0 ? 1 : -1;
    const slosh = Math.min(Math.abs(over) * 4.5, 1);
    const shift = dir * 4.25 * slosh;
    const squishedHalfBody = Math.max(halfBody - 6.75 * slosh, 0);
    return {
      size: [width, height],
      blobA: [center + shift - offset, squishedHalfBody, radius, 1],
      blobB: [0, 0, 0, 0],
      smoothK: 0,
    };
  }

  if (reduceMotion) {
    const cx = aCenter + (bCenter - aCenter) * t - offset;
    const halfBody = aHalfBody + (bHalfBody - aHalfBody) * t;
    return {
      size: [width, height],
      blobA: [cx, halfBody, radius, 1],
      blobB: [0, 0, 0, 0],
      smoothK: 0,
    };
  }

  const sinT = Math.sin(Math.PI * t);
  const halfBodyA = aHalfBody * Math.pow(1 - t, 2.3);
  const halfBodyB = bHalfBody * Math.pow(t, 2.3);
  const rA = radius * Math.pow(1 - t, 0.2);
  const rB = radius * Math.pow(t, 0.2);

  const aEnd = bCenter - bHalfBody;
  const bStart = aCenter + aHalfBody;
  const baseA = aCenter + (aEnd - aCenter) * t;
  const baseB = bStart + (bCenter - bStart) * t;

  const currentSep = baseB - baseA;
  const targetSep = halfBodyA + rA + halfBodyB + rB + METABALL_GAP;
  const extra = (targetSep - currentSep) * 0.5 * sinT;

  return {
    size: [width, height],
    blobA: [baseA - extra - offset, halfBodyA, rA, 1],
    blobB: [baseB + extra - offset, halfBodyB, rB, 1],
    smoothK: METABALL_K * sinT,
  };
}
