import { useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Canvas, Fill, Shader } from '@shopify/react-native-skia';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import type { Collection } from '../../stores/collectionStore';
import { HUD_SLOT } from '../../ui/HudMorph';
import { LiquidGlass } from '../../ui/LiquidGlass';
import {
  buildMetaballUniforms,
  getMetaballPillEffect,
  METABALL_SPRING,
  type PillSegment,
} from '../../ui/metaballPillShader';
import { colors, fonts, radii } from '../../ui/theme';
import { CollectionIcon } from './CollectionIcon';

export const HEADER_HEIGHT = HUD_SLOT;
const INSET = 5;
const PILL_RADIUS = (HEADER_HEIGHT - INSET * 2) / 2;
const MAX_NAME_WIDTH = 150;

interface CollectionHeaderProps {
  collections: Collection[];
  /** Fractional index of the visible collection, tracking the pager */
  position: SharedValue<number>;
  currentIndex: number;
  onSelect: (index: number) => void;
  onOpenList: () => void;
}

/**
 * A glass capsule of collection segments, built like the tab bar. The highlight follows the
 * pager as a Skia SDF metaball, stretching and pinching into a liquid bridge between segments.
 * Segments share the width when they fit; once they overflow, the row scrolls to keep the
 * current one in view.
 */
export function CollectionHeader({
  collections,
  position,
  currentIndex,
  onSelect,
  onOpenList,
}: CollectionHeaderProps) {
  const [railWidth, setRailWidth] = useState(0);
  const railWidthSv = useSharedValue(0);
  const measured = useRef<PillSegment[]>([]);
  const segments = useSharedValue<PillSegment[]>([]);
  const contentWidth = useSharedValue(0);
  const springPos = useSharedValue(currentIndex);
  const reduceMotion = useReducedMotion();
  const count = collections.length;
  const metaballEffect = getMetaballPillEffect();

  useAnimatedReaction(
    () => position.value,
    (next) => {
      springPos.value = reduceMotion ? next : withSpring(next, METABALL_SPRING);
    }
  );

  const measureSegment = (index: number, segment: PillSegment) => {
    measured.current[index] = segment;
    segments.value = measured.current.slice(0, count);
  };

  const trackOffset = useDerivedValue(() => {
    const laid = segments.value;
    const clamped = Math.min(Math.max(position.value, 0), count - 1);
    const from = Math.floor(clamped);
    const to = Math.min(from + 1, count - 1);
    const a = laid[from];
    const b = laid[to];
    if (!a || !b) return 0;
    const t = clamped - from;
    const aCenter = a.x + a.width / 2;
    const bCenter = b.x + b.width / 2;
    const center = aCenter + (bCenter - aCenter) * t;
    const maxOffset = Math.max(contentWidth.value - railWidthSv.value, 0);
    return Math.min(Math.max(center - railWidthSv.value / 2, 0), maxOffset);
  });

  const trackStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -trackOffset.value }],
  }));

  const leftFadeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(trackOffset.value, [0, 14], [0, 1], Extrapolation.CLAMP),
  }));

  const rightFadeStyle = useAnimatedStyle(() => {
    const remaining = Math.max(contentWidth.value - railWidthSv.value - trackOffset.value, 0);
    return {
      opacity: interpolate(remaining, [0, 14], [0, 1], Extrapolation.CLAMP),
    };
  });

  const pillUniforms = useDerivedValue(() =>
    buildMetaballUniforms(
      railWidthSv.value,
      HEADER_HEIGHT,
      PILL_RADIUS,
      segments.value,
      reduceMotion ? position.value : springPos.value,
      trackOffset.value,
      reduceMotion
    )
  );

  return (
    <View style={styles.row}>
      <View style={styles.capsule}>
        <LiquidGlass interactive radius={radii.pill} contentStyle={styles.rail}>
          <View
            style={styles.clip}
            onLayout={(e) => {
              const w = e.nativeEvent.layout.width;
              railWidthSv.value = w;
              setRailWidth(w);
            }}
          >
            {railWidth > 0 ? (
              <>
                <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
                  <Fill>
                    <Shader source={metaballEffect} uniforms={pillUniforms} />
                  </Fill>
                </Canvas>
                <Animated.View
                  style={[styles.track, { minWidth: railWidth }, trackStyle]}
                  onLayout={(e) => {
                    contentWidth.value = e.nativeEvent.layout.width;
                  }}
                >
                  {collections.map((collection, index) => (
                    <SegmentItem
                      key={collection.id}
                      index={index}
                      position={position}
                      onMeasure={measureSegment}
                    >
                      <Pressable
                        onPress={() => (index === currentIndex ? onOpenList() : onSelect(index))}
                        accessibilityLabel={collection.name}
                        accessibilityState={{ selected: index === currentIndex }}
                        style={styles.segmentPress}
                      >
                        <CollectionIcon name={collection.icon} color={collection.color} size={14} />
                        <Text numberOfLines={1} style={styles.name}>
                          {collection.name}
                        </Text>
                      </Pressable>
                    </SegmentItem>
                  ))}
                </Animated.View>
                <Animated.View pointerEvents="none" style={[styles.edgeFade, styles.edgeFadeLeft, leftFadeStyle]}>
                  <LinearGradient
                    colors={['rgba(10, 12, 18, 0.72)', 'rgba(10, 12, 18, 0)']}
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                    style={StyleSheet.absoluteFill}
                  />
                </Animated.View>
                <Animated.View pointerEvents="none" style={[styles.edgeFade, styles.edgeFadeRight, rightFadeStyle]}>
                  <LinearGradient
                    colors={['rgba(10, 12, 18, 0)', 'rgba(10, 12, 18, 0.72)']}
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                    style={StyleSheet.absoluteFill}
                  />
                </Animated.View>
              </>
            ) : null}
          </View>
        </LiquidGlass>
      </View>

    </View>
  );
}

function SegmentItem({
  index,
  position,
  onMeasure,
  children,
}: {
  index: number;
  position: SharedValue<number>;
  onMeasure: (index: number, segment: PillSegment) => void;
  children: ReactNode;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(Math.abs(index - position.value), [0, 1], [1, 0.55], Extrapolation.CLAMP),
  }));

  return (
    <Animated.View
      style={[styles.segment, style]}
      onLayout={(e) => onMeasure(index, { x: e.nativeEvent.layout.x, width: e.nativeEvent.layout.width })}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: {
    height: HEADER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
  },
  capsule: {
    flex: 1,
  },
  rail: {
    height: HUD_SLOT,
  },
  clip: {
    flex: 1,
    overflow: 'hidden',
    borderRadius: radii.pill,
  },
  track: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    flexDirection: 'row',
    paddingHorizontal: INSET,
  },
  segment: {
    height: '100%',
    flexGrow: 1,
    flexShrink: 0,
  },
  segmentPress: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
  },
  name: {
    maxWidth: MAX_NAME_WIDTH,
    fontSize: 14,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  edgeFade: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 22,
  },
  edgeFadeLeft: {
    left: 0,
  },
  edgeFadeRight: {
    right: 0,
  },
});
