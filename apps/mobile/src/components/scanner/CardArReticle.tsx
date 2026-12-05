import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import {
  BlurMask,
  Canvas,
  Circle,
  FillType,
  Group,
  LinearGradient,
  Path,
  Rect,
  Skia,
  vec,
} from '@shopify/react-native-skia';
import {
  Easing,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

export interface AnimatedQuadValues {
  tlX: SharedValue<number>;
  tlY: SharedValue<number>;
  trX: SharedValue<number>;
  trY: SharedValue<number>;
  brX: SharedValue<number>;
  brY: SharedValue<number>;
  blX: SharedValue<number>;
  blY: SharedValue<number>;
}

export interface CardArReticleProps {
  width: number;
  height: number;
  quad: AnimatedQuadValues;
  /** 0 = idle center reticle, 1 = actively tracking detected card */
  tracking: SharedValue<number>;
  /** 0..1 consensus progress toward lock */
  progress: SharedValue<number>;
  /** 0 -> 1 animation fired on match lock (shimmer + emerald snap) */
  lockAnim: SharedValue<number>;
}

function buildQuadPaths(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  inwardInset: number
) {
  'worklet';
  const cx = (x0 + x1 + x2 + x3) * 0.25;
  const cy = (y0 + y1 + y2 + y3) * 0.25;

  const shift = (x: number, y: number): [number, number] => {
    if (inwardInset === 0) return [x, y];
    const dx = cx - x;
    const dy = cy - y;
    const len = Math.hypot(dx, dy) || 1;
    return [x + (dx / len) * inwardInset, y + (dy / len) * inwardInset];
  };

  const [tlX, tlY] = shift(x0, y0);
  const [trX, trY] = shift(x1, y1);
  const [brX, brY] = shift(x2, y2);
  const [blX, blY] = shift(x3, y3);

  const corners: [number, number][] = [
    [tlX, tlY],
    [trX, trY],
    [brX, brY],
    [blX, blY],
  ];

  const brackets = Skia.PathBuilder.Make();
  const quadBuilder = Skia.PathBuilder.Make();

  for (let i = 0; i < 4; i++) {
    const prev = corners[(i + 3) % 4]!;
    const curr = corners[i]!;
    const next = corners[(i + 1) % 4]!;

    const vx1 = prev[0] - curr[0];
    const vy1 = prev[1] - curr[1];
    const d1 = Math.hypot(vx1, vy1) || 1;
    const ux1 = vx1 / d1;
    const uy1 = vy1 / d1;

    const vx2 = next[0] - curr[0];
    const vy2 = next[1] - curr[1];
    const d2 = Math.hypot(vx2, vy2) || 1;
    const ux2 = vx2 / d2;
    const uy2 = vy2 / d2;

    const minEdge = Math.min(d1, d2);
    const arm = Math.min(28, minEdge * 0.21);
    const rad = Math.min(13, arm * 0.5);

    const ax = curr[0] + ux1 * arm;
    const ay = curr[1] + uy1 * arm;
    const bx = curr[0] + ux1 * rad;
    const by = curr[1] + uy1 * rad;
    const dx = curr[0] + ux2 * rad;
    const dy = curr[1] + uy2 * rad;
    const ex = curr[0] + ux2 * arm;
    const ey = curr[1] + uy2 * arm;

    brackets.moveTo(ax, ay).lineTo(bx, by).quadTo(curr[0], curr[1], dx, dy).lineTo(ex, ey);

    if (i === 0) {
      quadBuilder.moveTo(bx, by);
    } else {
      quadBuilder.lineTo(bx, by);
    }
    quadBuilder.quadTo(curr[0], curr[1], dx, dy);
  }
  quadBuilder.close();

  return {
    bracketsPath: brackets.detach(),
    quadPath: quadBuilder.detach(),
    minX: Math.min(tlX, trX, brX, blX),
    maxX: Math.max(tlX, trX, brX, blX),
    minY: Math.min(tlY, trY, brY, blY),
    maxY: Math.max(tlY, trY, brY, blY),
  };
}

/**
 * 120Hz GPU Skia AR corner reticle (Google Lens style):
 * - Smoothly spring-morphs 4 curved corners from idle center reticle onto the card's 3D quad
 * - Spotlight-dims outside the tracked card using EvenOdd fill
 * - Fires a crisp inward corner hug + emerald glow + diagonal glass shimmer on match lock
 */
export function CardArReticle({
  width,
  height,
  quad,
  tracking,
  progress,
  lockAnim,
}: CardArReticleProps) {
  const breathe = useSharedValue(0);
  const canvasW = useSharedValue(width);
  const canvasH = useSharedValue(height);

  useEffect(() => {
    canvasW.value = width;
    canvasH.value = height;
  }, [width, height, canvasW, canvasH]);

  useEffect(() => {
    breathe.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 1500, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      false
    );
  }, [breathe]);

  const geometry = useDerivedValue(() => {
    const idleBreathInset = (1 - tracking.value) * (breathe.value * -4);
    const lockHugInset = lockAnim.value * 5.5;
    return buildQuadPaths(
      quad.tlX.value,
      quad.tlY.value,
      quad.trX.value,
      quad.trY.value,
      quad.brX.value,
      quad.brY.value,
      quad.blX.value,
      quad.blY.value,
      idleBreathInset + lockHugInset
    );
  });

  const bracketsPath = useDerivedValue(() => geometry.value.bracketsPath);
  const quadPath = useDerivedValue(() => geometry.value.quadPath);

  const vignettePath = useDerivedValue(() => {
    return Skia.PathBuilder.Make()
      .addRect(Skia.XYWHRect(0, 0, canvasW.value, canvasH.value))
      .addPath(geometry.value.quadPath)
      .setFillType(FillType.EvenOdd)
      .detach();
  });

  const vignetteOpacity = useDerivedValue(() => {
    return tracking.value * 0.34 + lockAnim.value * 0.12;
  });

  const perimeterOpacity = useDerivedValue(() => {
    return tracking.value * 0.32 + lockAnim.value * 0.25;
  });

  const bracketColor = useDerivedValue(() => {
    const t = Math.min(1, lockAnim.value * 1.35 + progress.value * 0.42);
    const r = Math.round(248 + (52 - 248) * t);
    const g = Math.round(250 + (211 - 250) * t);
    const b = Math.round(252 + (153 - 252) * t);
    const a = Math.min(1, tracking.value * 0.96 + lockAnim.value * 0.04);
    return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
  });

  const glowOpacity = useDerivedValue(() => {
    return tracking.value * (0.42 + progress.value * 0.22) + lockAnim.value * 0.48;
  });

  const lockFillOpacity = useDerivedValue(() => {
    return lockAnim.value * 0.16;
  });

  const shimmerStart = useDerivedValue(() => {
    const { minX, maxX, minY, maxY } = geometry.value;
    const span = Math.max(80, maxX - minX + (maxY - minY));
    const offset = -span * 0.35 + lockAnim.value * span * 1.45;
    return vec(minX + offset - 60, minY + offset - 60);
  });

  const shimmerEnd = useDerivedValue(() => {
    const { minX, maxX, minY, maxY } = geometry.value;
    const span = Math.max(80, maxX - minX + (maxY - minY));
    const offset = -span * 0.35 + lockAnim.value * span * 1.45;
    return vec(minX + offset + 60, minY + offset + 60);
  });

  const aimCx = useDerivedValue(() => canvasW.value * 0.5);
  const aimCy = useDerivedValue(() => canvasH.value * 0.5);
  const aimOpacity = useDerivedValue(() => {
    const idle = Math.max(0, 1 - tracking.value * 1.4);
    return idle * (0.34 + breathe.value * 0.16);
  });

  const shimmerOpacity = useDerivedValue(() => {
    const t = lockAnim.value;
    if (t <= 0.01 || t >= 0.99) return 0;
    return Math.sin(t * Math.PI) * 0.65;
  });

  return (
    <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Path path={vignettePath} color="#040509" opacity={vignetteOpacity} />

      <Group clip={quadPath}>
        <Rect x={0} y={0} width={width} height={height} color="#34D399" opacity={lockFillOpacity} />
        <Rect x={0} y={0} width={width} height={height} opacity={shimmerOpacity}>
          <LinearGradient
            start={shimmerStart}
            end={shimmerEnd}
            colors={[
              'rgba(255, 255, 255, 0)',
              'rgba(167, 243, 208, 0.55)',
              'rgba(255, 255, 255, 0.92)',
              'rgba(167, 243, 208, 0.55)',
              'rgba(255, 255, 255, 0)',
            ]}
          />
        </Rect>
      </Group>

      <Path
        path={quadPath}
        style="stroke"
        strokeWidth={1.1}
        color={bracketColor}
        opacity={perimeterOpacity}
      />

      <Path
        path={bracketsPath}
        style="stroke"
        strokeWidth={5.5}
        strokeCap="round"
        strokeJoin="round"
        color={bracketColor}
        opacity={glowOpacity}
      >
        <BlurMask blur={7} style="normal" />
      </Path>

      <Path
        path={bracketsPath}
        style="stroke"
        strokeWidth={3.1}
        strokeCap="round"
        strokeJoin="round"
        color={bracketColor}
      />

      {/* Subtle center aim pip while idle (fades out the instant a card is tracked) */}
      <Circle
        cx={aimCx}
        cy={aimCy}
        r={11}
        style="stroke"
        strokeWidth={1.25}
        color="#FFFFFF"
        opacity={aimOpacity}
      />
      <Circle cx={aimCx} cy={aimCy} r={2.2} color="#FFFFFF" opacity={aimOpacity} />
    </Canvas>
  );
}
