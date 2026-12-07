import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurTargetView, BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable, type GlassStyle } from 'expo-glass-effect';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, radii } from './theme';

type TargetView = ComponentRef<typeof View>;

interface GlassScopeValue {
  targetRef: RefObject<TargetView | null>;
  bindTarget: (node: TargetView | null) => void;
  targetVersion: number;
}

const GlassScopeContext = createContext<GlassScopeValue | null>(null);
const InsideGlassBackgroundContext = createContext(false);

export function GlassScope({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const targetRef = useRef<TargetView | null>(null);
  const [targetVersion, setTargetVersion] = useState(0);

  const bindTarget = useCallback((node: TargetView | null) => {
    if (targetRef.current !== node) {
      targetRef.current = node;
      setTargetVersion((v) => v + 1);
    }
  }, []);

  const value = useMemo(
    () => ({ targetRef, bindTarget, targetVersion }),
    [bindTarget, targetVersion]
  );

  return (
    <GlassScopeContext.Provider value={value}>
      <InsideGlassBackgroundContext.Provider value={false}>
        <View style={[styles.scope, style]}>{children}</View>
      </InsideGlassBackgroundContext.Provider>
    </GlassScopeContext.Provider>
  );
}

export function GlassBackground({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const scope = useContext(GlassScopeContext);

  if (Platform.OS === 'android' && scope) {
    return (
      <InsideGlassBackgroundContext.Provider value={true}>
        <BlurTargetView ref={scope.bindTarget} style={[styles.scope, style]}>
          {children}
        </BlurTargetView>
      </InsideGlassBackgroundContext.Provider>
    );
  }

  return (
    <InsideGlassBackgroundContext.Provider value={true}>
      <View style={[styles.scope, style]}>{children}</View>
    </InsideGlassBackgroundContext.Provider>
  );
}

export type GlassSurface = 'bar' | 'sheet';

export interface LiquidGlassProps {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  variant?: GlassStyle;
  surface?: GlassSurface;
  interactive?: boolean;
  active?: boolean;
  radius?: number;
  topRadiusOnly?: boolean;
  tintColor?: string;
  fill?: boolean;
}

const nativeIosGlassSupported = Platform.OS === 'ios' && isLiquidGlassAvailable();
const androidSdk = Platform.OS === 'android' ? Number(Platform.Version) : 0;
const androidHardwareBlurSupported = Platform.OS === 'android' && androidSdk >= 31;

// Diagonal 135° Fresnel optical edge sheen (catches top-left & bottom-right corners like cut glass)
const FRESNEL_BAR: readonly [string, string, string, string] = [
  'rgba(255, 255, 255, 0.30)',
  'rgba(255, 255, 255, 0.08)',
  'rgba(255, 255, 255, 0.05)',
  'rgba(255, 255, 255, 0.17)',
];
const FRESNEL_ACTIVE: readonly [string, string, string, string] = [
  'rgba(255, 255, 255, 0.48)',
  'rgba(255, 255, 255, 0.16)',
  'rgba(255, 255, 255, 0.10)',
  'rgba(255, 255, 255, 0.28)',
];
const FRESNEL_SHEET: readonly [string, string, string, string] = [
  'rgba(255, 255, 255, 0.34)',
  'rgba(255, 255, 255, 0.12)',
  'rgba(255, 255, 255, 0.04)',
  'rgba(255, 255, 255, 0.10)',
];

const RIM_LOCATIONS = [0, 0.35, 0.7, 1] as const;
const RIM_START = { x: 0.08, y: 0 };
const RIM_END = { x: 0.92, y: 1 };

export function GlassRim({
  colors: rimColors = FRESNEL_BAR,
  style,
  children,
}: {
  colors?: readonly [string, string, string, string];
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  return (
    <LinearGradient
      colors={rimColors}
      locations={RIM_LOCATIONS}
      start={RIM_START}
      end={RIM_END}
      style={style}
    >
      {children}
    </LinearGradient>
  );
}

/** Static glass for repeated surfaces (tiles, chips) where a live blur per instance would be too costly */
export function GlassPanel({
  radius,
  active = false,
  style,
  contentStyle,
  children,
}: {
  radius: number;
  active?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  return (
    <GlassRim
      colors={active ? FRESNEL_ACTIVE : FRESNEL_BAR}
      style={[styles.overflowHidden, styles.rimPaddingAll, { borderRadius: radius }, style]}
    >
      <View style={[styles.panelFill, { borderRadius: Math.max(radius - 1, 0) }, contentStyle]}>
        {children}
      </View>
    </GlassRim>
  );
}

function makeCornerStyle(radius: number, topRadiusOnly: boolean): ViewStyle {
  if (topRadiusOnly) {
    return {
      borderTopLeftRadius: radius,
      borderTopRightRadius: radius,
      borderBottomLeftRadius: 0,
      borderBottomRightRadius: 0,
    };
  }
  return { borderRadius: radius };
}

export function LiquidGlass({
  children,
  style,
  contentStyle,
  variant = 'regular',
  surface = 'bar',
  interactive = false,
  active = false,
  radius = radii.lg,
  topRadiusOnly = false,
  tintColor,
  fill = false,
}: LiquidGlassProps) {
  const scope = useContext(GlassScopeContext);
  const insideBackground = useContext(InsideGlassBackgroundContext);
  const isSheet = surface === 'sheet';

  const outerCorners = makeCornerStyle(radius, topRadiusOnly);
  const innerRadius = radius >= radii.pill ? radii.pill : Math.max(radius - 1, 0);
  const innerCorners = makeCornerStyle(innerRadius, topRadiusOnly);
  const rimPadding: ViewStyle = topRadiusOnly ? styles.rimPaddingTopOnly : styles.rimPaddingAll;
  const fresnelColors = active ? FRESNEL_ACTIVE : isSheet ? FRESNEL_SHEET : FRESNEL_BAR;

  const resolvedIosTint =
    tintColor ??
    (active
      ? 'rgba(255, 255, 255, 0.18)'
      : isSheet
        ? 'rgba(10, 13, 22, 0.64)'
        : 'rgba(10, 12, 18, 0.28)');

  if (nativeIosGlassSupported) {
    return (
      <GlassView
        glassEffectStyle={variant}
        isInteractive={interactive}
        tintColor={resolvedIosTint}
        colorScheme="dark"
        style={[
          styles.overflowHidden,
          outerCorners,
          active && styles.activeBorder,
          fill && styles.fill,
          style,
        ]}
      >
        <View style={[fill && styles.fill, contentStyle]}>{children}</View>
      </GlassView>
    );
  }

  if (Platform.OS === 'ios') {
    return (
      <GlassRim
        colors={fresnelColors}
        style={[styles.rimShell, styles.softShadow, outerCorners, rimPadding, fill && styles.fill, style]}
      >
        <BlurView
          tint="systemThinMaterialDark"
          intensity={isSheet ? 42 : 26}
          style={[styles.overflowHidden, innerCorners, fill && styles.fill]}
        >
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundColor:
                  tintColor ??
                  (active
                    ? 'rgba(255, 255, 255, 0.12)'
                    : isSheet
                      ? 'rgba(10, 13, 21, 0.56)'
                      : 'rgba(10, 12, 18, 0.22)'),
              },
            ]}
          />
          <View style={[fill && styles.fill, contentStyle]}>{children}</View>
        </BlurView>
      </GlassRim>
    );
  }

  // Guard: never mount a BlurView inside its own BlurTargetView (causes infinite recursive draw crash)
  const canBlurAndroid =
    androidHardwareBlurSupported &&
    !insideBackground &&
    Boolean(scope && scope.targetVersion > 0 && scope.targetRef.current);

  if (canBlurAndroid && scope) {
    const glazeColor =
      tintColor ??
      (active
        ? 'rgba(255, 255, 255, 0.12)'
        : isSheet
          ? colors.surfaceGlassSheet
          : colors.surfaceGlassBar);

    return (
      <GlassRim
        colors={fresnelColors}
        style={[styles.rimShell, styles.softShadow, outerCorners, rimPadding, fill && styles.fill, style]}
      >
        <BlurView
          key={`blur-${scope.targetVersion}`}
          blurTarget={scope.targetRef}
          blurMethod="dimezisBlurViewSdk31Plus"
          blurReductionFactor={isSheet ? 2 : 4}
          tint="dark"
          intensity={isSheet ? 24 : 18}
          style={[styles.overflowHidden, innerCorners, fill && styles.fill]}
        >
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, innerCorners, { backgroundColor: glazeColor }]}
          />
          <View style={[fill && styles.fill, contentStyle]}>{children}</View>
        </BlurView>
      </GlassRim>
    );
  }

  return (
    <GlassRim
      colors={fresnelColors}
      style={[styles.rimShell, styles.softShadow, outerCorners, rimPadding, fill && styles.fill, style]}
    >
      <View
        style={[
          styles.overflowHidden,
          innerCorners,
          fill && styles.fill,
          {
            backgroundColor: active
              ? 'rgba(36, 42, 58, 0.88)'
              : isSheet
                ? colors.surfaceSheetFallback
                : tintColor ?? colors.surface,
          },
        ]}
      >
        <View style={[fill && styles.fill, contentStyle]}>{children}</View>
      </View>
    </GlassRim>
  );
}

const styles = StyleSheet.create({
  scope: {
    flex: 1,
  },
  fill: {
    flex: 1,
  },
  overflowHidden: {
    overflow: 'hidden',
  },
  rimShell: {
    overflow: 'hidden',
  },
  rimPaddingAll: {
    padding: 1,
  },
  rimPaddingTopOnly: {
    paddingTop: 1,
    paddingHorizontal: 1,
    paddingBottom: 0,
  },
  panelFill: {
    backgroundColor: colors.surfaceGlassChip,
  },
  activeBorder: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorderActive,
  },
  softShadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 14,
    elevation: 6,
  },
});
