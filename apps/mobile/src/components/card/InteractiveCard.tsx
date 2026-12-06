import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import {
  BlurMask,
  Canvas,
  ColorShader,
  ImageShader,
  RoundedRect,
  Shader,
  rect,
  type SkImage,
} from '@shopify/react-native-skia';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSkiaImage } from '../../ui/useSkiaImage';
import { getHoloPresetIndex, type HoloPresetId } from './holoPresets';
import { getHoloRuntimeEffect } from './holoShader';

const CARD_ASPECT_RATIO = 1024 / 733;
const CORNER_RADIUS_RATIO = 0.048;
const SHADOW_PAD = 44;
const DEFAULT_GLOW_RGB: readonly [number, number, number] = [0.49, 0.83, 0.99];

const PRESS_SPRING = {
  damping: 14,
  stiffness: 320,
  mass: 0.42,
};

const RELEASE_SPRING = {
  damping: 9.5,
  stiffness: 145,
  mass: 0.55,
};

const LIFT_SPRING = {
  damping: 12,
  stiffness: 260,
  mass: 0.45,
};

const VARIANT_SWAP_SPRING = {
  damping: 11,
  stiffness: 185,
  mass: 0.52,
};

interface ResolvedTextures {
  front: SkImage | null;
  foil: SkImage | null;
  etch: SkImage | null;
}

export interface InteractiveCardProps {
  cardKey?: string;
  frontSource: string;
  foilSource?: string | null;
  etchSource?: string | null;
  placeholderUri?: string | null;
  preset?: HoloPresetId;
  glowRgb?: readonly [number, number, number];
  width?: number;
  freeInspect?: boolean;
  sharedTiltX?: SharedValue<number>;
  sharedTiltY?: SharedValue<number>;
  effectsReady: boolean;
}

export function InteractiveCard({
  cardKey,
  frontSource,
  foilSource = null,
  etchSource = null,
  placeholderUri = null,
  preset = 'sv_ultra',
  glowRgb = DEFAULT_GLOW_RGB,
  width = 300,
  freeInspect = false,
  sharedTiltX,
  sharedTiltY,
  effectsReady,
}: InteractiveCardProps) {
  const height = Math.round(width * CARD_ASPECT_RATIO);
  const cornerRadius = Math.round(width * CORNER_RADIUS_RATIO);
  const cardRect = useMemo(() => rect(0, 0, width, height), [width, height]);
  const effect = useMemo(() => (effectsReady ? getHoloRuntimeEffect() : null), [effectsReady]);

  const frontImage = useSkiaImage(effectsReady ? frontSource : null);
  const foilImage = useSkiaImage(effectsReady ? foilSource : null);
  const etchImage = useSkiaImage(effectsReady ? etchSource : null);

  const [textures, setTextures] = useState<ResolvedTextures>({
    front: frontImage,
    foil: foilImage,
    etch: etchImage,
  });

  useEffect(() => {
    if (!frontImage) return;
    setTextures({
      front: frontImage,
      foil: foilSource ? foilImage : null,
      etch: etchSource ? etchImage : null,
    });
  }, [frontImage, foilImage, etchImage, foilSource, etchSource]);

  const activeFront = frontImage ?? textures.front;
  const activeFoil = foilSource ? foilImage ?? textures.foil : null;
  const activeEtch = etchSource ? etchImage ?? textures.etch : null;

  const presetIndex = getHoloPresetIndex(preset);
  const hasFoilMap = activeFoil ? 1 : 0;
  const hasEtchMap = activeEtch ? 1 : 0;
  const glowR = glowRgb[0];
  const glowG = glowRgb[1];
  const glowB = glowRgb[2];

  const widthSV = useSharedValue(width);
  const heightSV = useSharedValue(height);
  const hasFoilSV = useSharedValue(hasFoilMap);
  const hasEtchSV = useSharedValue(hasEtchMap);
  const presetIdSV = useSharedValue(presetIndex);
  const glowRSV = useSharedValue(glowR);
  const glowGSV = useSharedValue(glowG);
  const glowBSV = useSharedValue(glowB);

  useEffect(() => {
    widthSV.value = width;
    heightSV.value = height;
    hasFoilSV.value = hasFoilMap;
    hasEtchSV.value = hasEtchMap;
    presetIdSV.value = presetIndex;
    glowRSV.value = glowR;
    glowGSV.value = glowG;
    glowBSV.value = glowB;
  }, [
    width,
    height,
    hasFoilMap,
    hasEtchMap,
    presetIndex,
    glowR,
    glowG,
    glowB,
    widthSV,
    heightSV,
    hasFoilSV,
    hasEtchSV,
    presetIdSV,
    glowRSV,
    glowGSV,
    glowBSV,
  ]);

  const internalTouchX = useSharedValue(0);
  const internalTouchY = useSharedValue(0);
  const touchX = sharedTiltX ?? internalTouchX;
  const touchY = sharedTiltY ?? internalTouchY;
  const lift = useSharedValue(0);
  const entranceScale = useSharedValue(1);
  const canvasOpacity = useSharedValue(0);
  const shadowMountOpacity = useSharedValue(0);
  const prevCardKey = useRef(cardKey);

  useEffect(() => {
    if (!effectsReady) return;
    let f1 = 0;
    let f2 = 0;
    f1 = requestAnimationFrame(() => {
      f2 = requestAnimationFrame(() => {
        shadowMountOpacity.value = withTiming(1, {
          duration: 160,
          easing: Easing.out(Easing.cubic),
        });
      });
    });
    return () => {
      cancelAnimationFrame(f1);
      cancelAnimationFrame(f2);
    };
  }, [effectsReady, shadowMountOpacity]);

  const shaderReady = Boolean(activeFront && effect);
  useEffect(() => {
    if (!shaderReady) return;
    let f1 = 0;
    let f2 = 0;
    f1 = requestAnimationFrame(() => {
      f2 = requestAnimationFrame(() => {
        canvasOpacity.value = withTiming(1, {
          duration: 110,
          easing: Easing.out(Easing.quad),
        });
      });
    });
    return () => {
      cancelAnimationFrame(f1);
      cancelAnimationFrame(f2);
    };
  }, [shaderReady, canvasOpacity]);

  useEffect(() => {
    if (!cardKey || prevCardKey.current === cardKey) return;
    prevCardKey.current = cardKey;
    entranceScale.value = withSequence(
      withSpring(0.955, { damping: 20, stiffness: 360, mass: 0.45 }),
      withSpring(1, VARIANT_SWAP_SPRING)
    );
    touchX.value = withSequence(
      withSpring(0.36, PRESS_SPRING),
      withSpring(0, RELEASE_SPRING)
    );
    touchY.value = withSequence(
      withSpring(-0.2, PRESS_SPRING),
      withSpring(0, RELEASE_SPRING)
    );
  }, [cardKey, entranceScale, touchX, touchY]);

  const uniforms = useDerivedValue(() => {
    const rawTx = touchX.value;
    const rawTy = touchY.value;
    const rawMag = Math.min(1, Math.hypot(rawTx, rawTy));
    const restBlend = Math.max(0, 1 - rawMag * 2.2);
    const tx = Math.max(-1, Math.min(1, rawTx + 0.22 * restBlend));
    const ty = Math.max(-1, Math.min(1, rawTy - 0.16 * restBlend));
    const mag = Math.min(1, Math.hypot(tx, ty));
    const pointerX = Math.max(0.04, Math.min(0.96, 0.5 + tx * 0.46));
    const pointerY = Math.max(0.04, Math.min(0.96, 0.5 + ty * 0.46));
    const intensity = 0.62 + mag * 0.26;

    return {
      resolution: [widthSV.value, heightSV.value],
      pointer: [pointerX, pointerY],
      tilt: [tx, ty],
      cardGlow: [glowRSV.value, glowGSV.value, glowBSV.value],
      intensity,
      hasFoilMap: hasFoilSV.value,
      hasEtchMap: hasEtchSV.value,
      presetId: presetIdSV.value,
    };
  });

  const inspectGesture = useMemo(() => {
    const startTilt = (x: number, y: number) => {
      'worklet';
      lift.value = withSpring(1, LIFT_SPRING);
      touchX.value = withSpring(
        Math.max(-1, Math.min(1, (x / width - 0.5) * 2.25)),
        PRESS_SPRING
      );
      touchY.value = withSpring(
        Math.max(-1, Math.min(1, (y / height - 0.5) * 2.25)),
        PRESS_SPRING
      );
    };

    const updateTilt = (x: number, y: number) => {
      'worklet';
      touchX.value = Math.max(-1, Math.min(1, (x / width - 0.5) * 2.25));
      touchY.value = Math.max(-1, Math.min(1, (y / height - 0.5) * 2.25));
    };

    const releaseTilt = (velocityX: number, velocityY: number) => {
      'worklet';
      lift.value = withSpring(0, RELEASE_SPRING);
      const vx = Math.max(-4, Math.min(4, (velocityX / width) * 0.9));
      const vy = Math.max(-4, Math.min(4, (velocityY / height) * 0.9));
      touchX.value = withSpring(0, { ...RELEASE_SPRING, velocity: vx });
      touchY.value = withSpring(0, { ...RELEASE_SPRING, velocity: vy });
    };

    if (freeInspect) {
      return Gesture.Pan()
        .minDistance(0)
        .onBegin((e) => startTilt(e.x, e.y))
        .onUpdate((e) => updateTilt(e.x, e.y))
        .onEnd((e) => releaseTilt(e.velocityX, e.velocityY))
        .onFinalize((e, success) => {
          if (!success && lift.value > 0.01) releaseTilt(e.velocityX, e.velocityY);
        });
    }

    const horizontalTilt = Gesture.Pan()
      .activeOffsetX([-8, 8])
      .failOffsetY([-10, 10])
      .onStart((e) => startTilt(e.x, e.y))
      .onUpdate((e) => updateTilt(e.x, e.y))
      .onEnd((e) => releaseTilt(e.velocityX, e.velocityY))
      .onFinalize((e, success) => {
        if (!success && lift.value > 0.01) releaseTilt(e.velocityX, e.velocityY);
      });

    const holdTilt = Gesture.Pan()
      .activateAfterLongPress(140)
      .failOffsetY([-10, 10])
      .onStart((e) => startTilt(e.x, e.y))
      .onUpdate((e) => updateTilt(e.x, e.y))
      .onEnd((e) => releaseTilt(e.velocityX, e.velocityY))
      .onFinalize((e, success) => {
        if (!success && lift.value > 0.01) releaseTilt(e.velocityX, e.velocityY);
      });

    return Gesture.Race(horizontalTilt, holdTilt);
  }, [width, height, lift, touchX, touchY, freeInspect]);

  const shadowAnimatedStyle = useAnimatedStyle(() => {
    const tx = touchX.value;
    const ty = touchY.value;
    const liftVal = lift.value;
    const scale =
      interpolate(liftVal, [0, 1], [0.96, 1.015], Extrapolation.CLAMP) * entranceScale.value;
    const opacity = interpolate(liftVal, [0, 1], [0.85, 0.68], Extrapolation.CLAMP);

    return {
      opacity: opacity * shadowMountOpacity.value,
      transform: [
        { translateX: -tx * 18 },
        { translateY: 16 + liftVal * 8 - ty * 14 },
        { scale },
      ],
    };
  });

  const canvasFadeStyle = useAnimatedStyle(() => ({
    opacity: canvasOpacity.value,
  }));

  const frontAnimatedStyle = useAnimatedStyle(() => {
    const tx = touchX.value;
    const ty = touchY.value;
    const rotY = tx * 22;
    const rotX = -ty * 19;
    const dragScale = interpolate(lift.value, [0, 1], [1, 1.055], Extrapolation.CLAMP);

    return {
      transform: [
        { perspective: 850 },
        { translateX: tx * 6 },
        { translateY: ty * 6 },
        { scale: dragScale * entranceScale.value },
        { rotateX: `${rotX}deg` },
        { rotateY: `${rotY}deg` },
      ],
    };
  });

  const shadowWidth = width + SHADOW_PAD * 2;
  const shadowHeight = height + SHADOW_PAD * 2;

  return (
    <GestureDetector gesture={inspectGesture}>
      <View style={[styles.stage, { width, height }]}>
        {effectsReady ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.shadowLayer,
              { width: shadowWidth, height: shadowHeight },
              shadowAnimatedStyle,
            ]}
          >
            <Canvas style={{ width: shadowWidth, height: shadowHeight }}>
              <RoundedRect
                x={SHADOW_PAD}
                y={SHADOW_PAD}
                width={width}
                height={height}
                r={cornerRadius}
                color="rgba(0, 0, 0, 0.54)"
              >
                <BlurMask blur={20} style="normal" />
              </RoundedRect>
            </Canvas>
          </Animated.View>
        ) : null}

        <Animated.View
          style={[
            styles.cardFace,
            { width, height, borderRadius: cornerRadius },
            frontAnimatedStyle,
          ]}
        >
          {placeholderUri ? (
            <ExpoImage
              source={placeholderUri}
              style={[
                StyleSheet.absoluteFill,
                styles.fallbackImage,
                { borderRadius: cornerRadius },
              ]}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          ) : null}

          {activeFront && effect ? (
            <Animated.View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, canvasFadeStyle]}
            >
              <Canvas style={{ width, height }}>
                <RoundedRect x={0} y={0} width={width} height={height} r={cornerRadius}>
                  <Shader source={effect} uniforms={uniforms}>
                    <ImageShader
                      image={activeFront}
                      fit="cover"
                      rect={cardRect}
                      tx="clamp"
                      ty="clamp"
                    />
                    {activeFoil ? (
                      <ImageShader
                        image={activeFoil}
                        fit="cover"
                        rect={cardRect}
                        tx="clamp"
                        ty="clamp"
                      />
                    ) : (
                      <ColorShader color="#000000" />
                    )}
                    {activeEtch ? (
                      <ImageShader
                        image={activeEtch}
                        fit="cover"
                        rect={cardRect}
                        tx="clamp"
                        ty="clamp"
                      />
                    ) : (
                      <ColorShader color="#000000" />
                    )}
                  </Shader>
                </RoundedRect>
              </Canvas>
            </Animated.View>
          ) : null}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  stage: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shadowLayer: {
    position: 'absolute',
  },
  cardFace: {
    position: 'absolute',
    overflow: 'visible',
  },
  fallbackImage: {
    overflow: 'hidden',
  },
});
