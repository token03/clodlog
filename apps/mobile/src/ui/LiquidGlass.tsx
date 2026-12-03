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
      <View style={[styles.scope, style]}>{children}</View>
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
  'rgba(255, 255, 255, 0.26)',
  'rgba(255, 255, 255, 0.10)',
  'rgba(255, 255, 255, 0.04)',
  'rgba(255, 255, 255, 0.12)',
];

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
          style,
        ]}
      >
        <View style={contentStyle}>{children}</View>
      </GlassView>
    );
  }

  if (Platform.OS === 'ios') {
    return (
      <LinearGradient
        colors={fresnelColors}
        locations={[0, 0.35, 0.7, 1]}
        start={{ x: 0.08, y: 0 }}
        end={{ x: 0.92, y: 1 }}
        style={[styles.rimShell, styles.softShadow, outerCorners, rimPadding, style]}
      >
        <BlurView
          tint="systemThinMaterialDark"
          intensity={isSheet ? 48 : 26}
          style={[styles.overflowHidden, innerCorners]}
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
          <View style={contentStyle}>{children}</View>
        </BlurView>
      </LinearGradient>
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
      <LinearGradient
        colors={fresnelColors}
        locations={[0, 0.35, 0.7, 1]}
        start={{ x: 0.08, y: 0 }}
        end={{ x: 0.92, y: 1 }}
        style={[styles.rimShell, styles.softShadow, outerCorners, rimPadding, style]}
      >
        <BlurView
          key={`blur-${scope.targetVersion}`}
          blurTarget={scope.targetRef}
          blurMethod="dimezisBlurViewSdk31Plus"
          blurReductionFactor={4}
          tint="dark"
          intensity={isSheet ? 30 : 18}
          style={[styles.overflowHidden, innerCorners]}
        >
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, innerCorners, { backgroundColor: glazeColor }]}
          />
          <View style={contentStyle}>{children}</View>
        </BlurView>
      </LinearGradient>
    );
  }

  return (
    <LinearGradient
      colors={fresnelColors}
      locations={[0, 0.35, 0.7, 1]}
      start={{ x: 0.08, y: 0 }}
      end={{ x: 0.92, y: 1 }}
      style={[styles.rimShell, styles.softShadow, outerCorners, rimPadding, style]}
    >
      <View
        style={[
          styles.overflowHidden,
          innerCorners,
          {
            backgroundColor:
              tintColor ??
              (active
                ? 'rgba(36, 42, 58, 0.88)'
                : isSheet
                  ? colors.surfaceSheetFallback
                  : colors.surface),
          },
        ]}
      >
        <View style={contentStyle}>{children}</View>
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  scope: {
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
