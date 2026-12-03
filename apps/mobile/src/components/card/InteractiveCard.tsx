import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import {
  Canvas,
  ColorShader,
  ImageShader,
  RoundedRect,
  Shader,
  rect,
  useImage,
  type DataSourceParam,
  type SkImage,
} from '@shopify/react-native-skia';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated';
import { getHoloPresetIndex, type HoloPresetId } from './holoPresets';
import { getHoloRuntimeEffect } from './holoShader';

const CARD_ASPECT_RATIO = 1024 / 733;
const CORNER_RADIUS_RATIO = 0.048;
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
  frontSource: DataSourceParam;
  foilSource?: DataSourceParam;
  etchSource?: DataSourceParam;
  placeholderUri?: string | null;
  preset?: HoloPresetId;
  glowRgb?: readonly [number, number, number];
  width?: number;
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
}: InteractiveCardProps) {
  const height = Math.round(width * CARD_ASPECT_RATIO);
  const cornerRadius = Math.round(width * CORNER_RADIUS_RATIO);
  const cardRect = useMemo(() => rect(0, 0, width, height), [width, height]);
  const effect = useMemo(() => getHoloRuntimeEffect(), []);

  const frontImage = useImage(frontSource);
  const foilImage = useImage(foilSource);
  const etchImage = useImage(etchSource);
  const placeholderSkImage = useImage(placeholderUri ?? null);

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

  const activeFront = textures.front ?? frontImage ?? placeholderSkImage;
  const activeFoil = foilSource ? textures.foil ?? foilImage : null;
  const activeEtch = etchSource ? textures.etch ?? etchImage : null;

  const presetIndex = getHoloPresetIndex(preset);
  const hasFoilMap = activeFoil ? 1 : 0;
  const hasEtchMap = activeEtch ? 1 : 0;
  const glowR = glowRgb[0];
  const glowG = glowRgb[1];
  const glowB = glowRgb[2];

  const touchX = useSharedValue(0);
  const touchY = useSharedValue(0);
  const lift = useSharedValue(0);
  const entranceScale = useSharedValue(1);
  const prevCardKey = useRef(cardKey);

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
      resolution: [width, height],
      pointer: [pointerX, pointerY],
      tilt: [tx, ty],
      cardGlow: [glowR, glowG, glowB],
      intensity,
      hasFoilMap,
      hasEtchMap,
      presetId: presetIndex,
    };
  });

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(0)
        .onBegin((e) => {
          lift.value = withSpring(1, LIFT_SPRING);
          touchX.value = withSpring(
            Math.max(-1, Math.min(1, (e.x / width - 0.5) * 2.25)),
            PRESS_SPRING
          );
          touchY.value = withSpring(
            Math.max(-1, Math.min(1, (e.y / height - 0.5) * 2.25)),
            PRESS_SPRING
          );
        })
        .onUpdate((e) => {
          touchX.value = Math.max(-1, Math.min(1, (e.x / width - 0.5) * 2.25));
          touchY.value = Math.max(-1, Math.min(1, (e.y / height - 0.5) * 2.25));
        })
        .onFinalize((e) => {
          lift.value = withSpring(0, RELEASE_SPRING);
          const vx = Math.max(-4, Math.min(4, (e.velocityX / width) * 0.9));
          const vy = Math.max(-4, Math.min(4, (e.velocityY / height) * 0.9));
          touchX.value = withSpring(0, { ...RELEASE_SPRING, velocity: vx });
          touchY.value = withSpring(0, { ...RELEASE_SPRING, velocity: vy });
        }),
    [width, height, lift, touchX, touchY]
  );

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
      ...(Platform.OS === 'ios'
        ? {
            shadowOffset: {
              width: -tx * 20,
              height: 16 - ty * 14,
            },
          }
        : null),
    };
  });

  return (
    <GestureDetector gesture={panGesture}>
      <View style={[styles.stage, { width, height }]}>
        <Animated.View
          style={[
            styles.cardFace,
            Platform.OS === 'ios' ? styles.cardShadowIos : styles.cardShadowAndroid,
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
  cardFace: {
    position: 'absolute',
    overflow: 'visible',
  },
  cardShadowIos: {
    shadowColor: '#000000',
    shadowOpacity: 0.48,
    shadowRadius: 26,
  },
  cardShadowAndroid: {
    backgroundColor: '#0B0D14',
    elevation: 14,
  },
  fallbackImage: {
    overflow: 'hidden',
  },
});
