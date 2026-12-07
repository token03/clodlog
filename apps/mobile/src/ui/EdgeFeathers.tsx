import { StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

interface EdgeFeathersProps {
  topHeight?: number;
  bottomHeight?: number;
  /** Chrome hide progress; the bottom feather thins as the bar slides away */
  hideProgress?: SharedValue<number>;
}

const TOP_COLORS = ['rgba(6, 7, 11, 0.72)', 'rgba(6, 7, 11, 0)'] as const;
const BOTTOM_COLORS = ['rgba(6, 7, 11, 0)', 'rgba(6, 7, 11, 0.78)'] as const;

export function EdgeFeathers({ topHeight, bottomHeight, hideProgress }: EdgeFeathersProps) {
  const bottomStyle = useAnimatedStyle(() => ({
    opacity: 1 - (hideProgress?.value ?? 0) * 0.72,
  }));

  return (
    <>
      {topHeight ? (
        <LinearGradient
          pointerEvents="none"
          colors={TOP_COLORS}
          style={[styles.top, { height: topHeight }]}
        />
      ) : null}
      {bottomHeight ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.bottom, { height: bottomHeight }, bottomStyle]}
        >
          <LinearGradient colors={BOTTOM_COLORS} style={StyleSheet.absoluteFill} />
        </Animated.View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  bottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
});
