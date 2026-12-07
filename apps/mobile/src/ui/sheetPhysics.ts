/**
 * Sheet motion tuned to the platform sheets: critically damped so a released sheet never
 * bounces past its rest, carrying the finger's velocity so the hand-off is seamless.
 */
export const SHEET_SPRING = {
  stiffness: 320,
  damping: 36,
  mass: 1,
};

const UIKIT_DECELERATION_RATE = 0.998;

/** Where a release at this velocity would coast to, as UIKit projects scroll and sheet flings */
export function projectedDistance(velocity: number): number {
  'worklet';
  return ((velocity / 1000) * UIKIT_DECELERATION_RATE) / (1 - UIKIT_DECELERATION_RATE);
}

/** UIKit's rubber band: resistance grows with distance and never travels past `limit` */
function rubberBand(overshoot: number, limit: number): number {
  'worklet';
  return (1 - 1 / ((overshoot * 0.55) / limit + 1)) * limit;
}

/** Follows the finger inside [min, max] and stretches with growing resistance beyond either end */
export function rubberBandClamp(value: number, min: number, max: number, limit: number): number {
  'worklet';
  if (value < min) return min - rubberBand(min - value, limit);
  if (value > max) return max + rubberBand(value - max, limit);
  return value;
}
