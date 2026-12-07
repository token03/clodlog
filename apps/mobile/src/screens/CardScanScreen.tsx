import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  Camera,
  useCameraDevice,
  useCameraPermission,
  useFrameOutput,
  type CameraRef,
  type Frame,
} from 'react-native-vision-camera';
import {
  createResizer,
  type GPUFrame,
  type Resizer,
} from 'react-native-vision-camera-resizer';
import { useTextRecognition } from 'react-native-vision-camera-ocr-plus';
import { scheduleOnRN } from 'react-native-worklets';
import { Image as ExpoImage } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { CardArReticle, type AnimatedQuadValues } from '../components/scanner/CardArReticle';
import {
  DET_ANCHORS,
  DET_H,
  DET_W,
  EMB_H,
  EMB_W,
  SRC_H,
  SRC_W,
  TemporalConsensusTracker,
  cardVectorIndex,
  cornersArrayToScreenQuad,
  decodeYoloPoseTopCard,
  fuseVisualAndOcr,
  preloadScannerEngine,
  resizerPointToRawFramePoint,
  validateQuad,
  warpCardToFloat32Rgb,
  type CardScanMatch,
  type LiveFramePayload,
  type LoadedScannerModels,
} from '../services/scanner';
import { hapticSuccess, hapticTap } from '../ui/haptics';
import { CloseIcon, FlashIcon, ScanFrameIcon } from '../ui/Icons';
import { LiquidGlass } from '../ui/LiquidGlass';
import { colors, fonts, radii } from '../ui/theme';

const CARD_ASPECT_RATIO = 1024 / 733;
const FRAME_INTERVAL_MS = 75;
const DETECT_THRESHOLD = 0.36;
const RETICLE_CONF_THRESHOLD = 0.46;
const RETICLE_VISUAL_THRESHOLD = 0.56;
const REQUIRED_STABLE_FRAMES = 1;
const MISS_HIDE_FRAMES = 3;
const IS_ANDROID = Platform.OS === 'android';

const QUAD_SPRING = {
  damping: 22,
  stiffness: 260,
  mass: 0.55,
};

function computeIdleQuadCoords(
  screenWidth: number,
  screenHeight: number,
  topInset: number
): number[] {
  const frameWidth = Math.min(Math.round(screenWidth * 0.70), 284);
  const frameHeight = Math.round(frameWidth * CARD_ASPECT_RATIO);
  const left = Math.round((screenWidth - frameWidth) * 0.5);
  const top = Math.max(topInset + 72, Math.round((screenHeight - frameHeight) * 0.44));
  const right = left + frameWidth;
  const bottom = top + frameHeight;
  return [left, top, right, top, right, bottom, left, bottom];
}

export function CardScanScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [viewSize, setViewSize] = useState({ width: windowWidth, height: windowHeight });
  const screenWidth = viewSize.width;
  const screenHeight = viewSize.height;
  const { hasPermission, canRequestPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice('back');
  const cameraRef = useRef<CameraRef>(null);

  const ocrHandle = useTextRecognition({
    language: 'latin',
    frameSkipThreshold: 1,
    useLightweightMode: true,
  });
  const ocrRecognizer = ocrHandle.recognizer;

  const idleQuad = useMemo(
    () => computeIdleQuadCoords(screenWidth, screenHeight, insets.top),
    [screenWidth, screenHeight, insets.top]
  );

  // 120Hz UI-thread AR corner reticle state (8 scalar SharedValues -> true native springs, 0 re-renders)
  const tlX = useSharedValue(idleQuad[0]!);
  const tlY = useSharedValue(idleQuad[1]!);
  const trX = useSharedValue(idleQuad[2]!);
  const trY = useSharedValue(idleQuad[3]!);
  const brX = useSharedValue(idleQuad[4]!);
  const brY = useSharedValue(idleQuad[5]!);
  const blX = useSharedValue(idleQuad[6]!);
  const blY = useSharedValue(idleQuad[7]!);
  const quad = useMemo<AnimatedQuadValues>(
    () => ({ tlX, tlY, trX, trY, brX, brY, blX, blY }),
    [tlX, tlY, trX, trY, brX, brY, blX, blY]
  );
  const tracking = useSharedValue(0);
  const progress = useSharedValue(0);
  const lockAnim = useSharedValue(0);

  const springQuadTo = useCallback(
    (coords: readonly number[], springConfig: typeof QUAD_SPRING) => {
      tlX.value = withSpring(coords[0]!, springConfig);
      tlY.value = withSpring(coords[1]!, springConfig);
      trX.value = withSpring(coords[2]!, springConfig);
      trY.value = withSpring(coords[3]!, springConfig);
      brX.value = withSpring(coords[4]!, springConfig);
      brY.value = withSpring(coords[5]!, springConfig);
      blX.value = withSpring(coords[6]!, springConfig);
      blY.value = withSpring(coords[7]!, springConfig);
    },
    [tlX, tlY, trX, trY, brX, brY, blX, blY]
  );

  const mountedRef = useRef(true);
  const lockedRef = useRef(false);
  const fallbackAttemptedRef = useRef(false);
  const isTrackingRef = useRef(false);
  const stableHitsRef = useRef(0);
  const missStreakRef = useRef(0);
  const lastQuadRef = useRef<number[] | null>(null);
  const lastOpenedRef = useRef<string | null>(null);
  const trackerRef = useRef(new TemporalConsensusTracker());
  const screenDimsRef = useRef({ width: screenWidth, height: screenHeight, idleQuad });
  screenDimsRef.current = { width: screenWidth, height: screenHeight, idleQuad };

  const [cameraReady, setCameraReady] = useState(false);
  const [models, setModels] = useState<LoadedScannerModels | null>(null);
  const delegateLabelRef = useRef<string>('');
  delegateLabelRef.current = models?.delegateLabel ?? '';
  const [resizers, setResizers] = useState<{ det: Resizer; src: Resizer } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [locked, setLocked] = useState(false);
  const [focused, setFocused] = useState(true);
  const [candidates, setCandidates] = useState<CardScanMatch[]>([]);

  const resumeScanning = useCallback(() => {
    lockedRef.current = false;
    isTrackingRef.current = false;
    stableHitsRef.current = 0;
    missStreakRef.current = 0;
    lastQuadRef.current = null;
    trackerRef.current.reset();
    tracking.value = 0;
    progress.value = 0;
    lockAnim.value = 0;
    const [x0, y0, x1, y1, x2, y2, x3, y3] = screenDimsRef.current.idleQuad;
    tlX.value = x0!;
    tlY.value = y0!;
    trX.value = x1!;
    trY.value = y1!;
    brX.value = x2!;
    brY.value = y2!;
    blX.value = x3!;
    blY.value = y3!;
    setCandidates([]);
    setLocked(false);
  }, [tracking, progress, lockAnim, tlX, tlY, trX, trY, brX, brY, blX, blY]);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      if (lockedRef.current) resumeScanning();
      return () => setFocused(false);
    }, [resumeScanning])
  );

  // Keep idle reticle aligned on layout/orientation updates while not tracking
  useEffect(() => {
    if (tracking.value < 0.1 && !lockedRef.current) {
      tlX.value = idleQuad[0]!;
      tlY.value = idleQuad[1]!;
      trX.value = idleQuad[2]!;
      trY.value = idleQuad[3]!;
      brX.value = idleQuad[4]!;
      brY.value = idleQuad[5]!;
      blX.value = idleQuad[6]!;
      blY.value = idleQuad[7]!;
    }
  }, [idleQuad, tlX, tlY, trX, trY, brX, brY, blX, blY, tracking]);

  // Load LiteRT TFLite models + vector index (cached locally on disk after first launch)
  useEffect(() => {
    mountedRef.current = true;
    void preloadScannerEngine(false)
      .then(({ models: loaded }) => {
        if (mountedRef.current) {
          setModels(loaded);
          setLoadError(null);
        }
      })
      .catch((err) => {
        if (mountedRef.current) {
          setLoadError(err instanceof Error ? err.message : 'Scanner models unavailable');
        }
      });

    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Create GPU resizers once and cleanly dispose their texture pools on unmount
  useEffect(() => {
    let canceled = false;
    let det: Resizer | null = null;
    let src: Resizer | null = null;

    void Promise.all([
      createResizer({
        width: DET_W,
        height: DET_H,
        channelOrder: 'rgb',
        dataType: 'float32',
        scaleMode: 'cover',
        pixelLayout: 'interleaved',
      }),
      createResizer({
        width: SRC_W,
        height: SRC_H,
        channelOrder: 'rgb',
        dataType: 'uint8',
        scaleMode: 'cover',
        pixelLayout: 'interleaved',
      }),
    ])
      .then(([d, s]) => {
        if (canceled) {
          d.dispose();
          s.dispose();
          return;
        }
        det = d;
        src = s;
        setResizers({ det: d, src: s });
      })
      .catch((err) => {
        if (!canceled) {
          setLoadError(err instanceof Error ? err.message : 'GPU frame resizer unavailable');
        }
      });

    return () => {
      canceled = true;
      try {
        det?.dispose();
      } catch {
        // Active GPUFrame may still be finishing on the camera thread; Nitro GC releases it safely
      }
      try {
        src?.dispose();
      } catch {
        // Active GPUFrame may still be finishing on the camera thread; Nitro GC releases it safely
      }
    };
  }, []);

  // Shut down ML Kit native executor thread on unmount
  useEffect(() => {
    return () => {
      ocrRecognizer.dispose();
    };
  }, [ocrRecognizer]);

  useEffect(() => {
    if (!hasPermission && canRequestPermission) {
      void requestPermission();
    }
  }, [hasPermission, canRequestPermission, requestPermission]);

  const openMatch = useCallback(
    (match: CardScanMatch) => {
      if (lockedRef.current) return;
      lockedRef.current = true;
      lastOpenedRef.current = match.cardId;
      setLocked(true);
      tracking.value = withTiming(1, { duration: 100 });
      progress.value = withTiming(1, { duration: 100 });
      lockAnim.value = withTiming(1, {
        duration: 230,
        easing: Easing.out(Easing.cubic),
      });
      hapticSuccess();
      setTimeout(() => {
        if (!mountedRef.current) return;
        router.push({
          pathname: '/card/[id]',
          params: { id: match.cardId, thumb: match.thumb },
        });
      }, 240);
    },
    [router, tracking, progress, lockAnim]
  );

  const handleClose = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }, [router]);

  const handleWorkletError = useCallback((message: string) => {
    if (!mountedRef.current || lockedRef.current) return;
    if (message.includes('Resizer')) {
      if (typeof __DEV__ !== 'undefined' && __DEV__) {
        console.warn('[scanner] GPU resizer frame error:', message);
      }
      setLoadError(message);
      return;
    }
    if (!fallbackAttemptedRef.current && delegateLabelRef.current !== 'xnnpack-cpu') {
      fallbackAttemptedRef.current = true;
      if (typeof __DEV__ !== 'undefined' && __DEV__) {
        console.warn('[scanner] GPU worklet invoke error, switching to XNNPACK CPU:', message);
      }
      void preloadScannerEngine(true)
        .then(({ models: cpuModels }) => {
          if (mountedRef.current) {
            setModels(cpuModels);
          }
        })
        .catch((err) => {
          if (mountedRef.current) {
            setLoadError(err instanceof Error ? err.message : message);
          }
        });
      return;
    }
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      console.warn('[scanner] LiteRT worklet invoke error:', message);
    }
    setLoadError(message);
  }, []);

  const handleLiveFrame = useCallback(
    (payload: LiveFramePayload) => {
      if (!mountedRef.current || lockedRef.current) return;

      const { width: sw, height: sh } = screenDimsRef.current;

      if (payload.present < DETECT_THRESHOLD || !payload.corners || !payload.embedding) {
        lastOpenedRef.current = null;
        stableHitsRef.current = 0;
        missStreakRef.current += 1;
        if (missStreakRef.current >= MISS_HIDE_FRAMES) {
          isTrackingRef.current = false;
          lastQuadRef.current = null;
          tracking.value = withTiming(0, { duration: 180 });
          progress.value = withTiming(0, { duration: 160 });
        }
        const miss = trackerRef.current.recordMiss();
        if (miss.candidates.length === 0) {
          setCandidates((prev) => (prev.length === 0 ? prev : []));
        }
        return;
      }

      const tSearch = performance.now();
      const visualMatches = cardVectorIndex.search(payload.embedding, 24);
      const fused = payload.ocrText
        ? fuseVisualAndOcr(visualMatches, payload.embedding, payload.ocrText, cardVectorIndex)
        : visualMatches;
      const searchMs = performance.now() - tSearch;

      const consensus = trackerRef.current.push(fused);
      const top = fused[0];
      const looksLikeCard = Boolean(
        consensus.lockedMatch ||
          payload.present >= RETICLE_CONF_THRESHOLD ||
          (top && top.visualScore >= RETICLE_VISUAL_THRESHOLD)
      );

      if (looksLikeCard) {
        missStreakRef.current = 0;
        let nextCoords: number[] | null = null;
        const cam = cameraRef.current;
        if (cam && payload.cameraCorners && payload.cameraCorners.length === 8) {
          try {
            const p0 = cam.convertCameraPointToViewPoint({
              x: payload.cameraCorners[0]!,
              y: payload.cameraCorners[1]!,
            });
            const p1 = cam.convertCameraPointToViewPoint({
              x: payload.cameraCorners[2]!,
              y: payload.cameraCorners[3]!,
            });
            const p2 = cam.convertCameraPointToViewPoint({
              x: payload.cameraCorners[4]!,
              y: payload.cameraCorners[5]!,
            });
            const p3 = cam.convertCameraPointToViewPoint({
              x: payload.cameraCorners[6]!,
              y: payload.cameraCorners[7]!,
            });
            nextCoords = [p0.x, p0.y, p1.x, p1.y, p2.x, p2.y, p3.x, p3.y];
          } catch {
            // Fall back to geometric mapping until PreviewView layout matrix is ready
          }
        }
        if (!nextCoords) {
          const [tl, tr, br, bl] = cornersArrayToScreenQuad(
            payload.corners,
            payload.frameUprightWidth,
            payload.frameUprightHeight,
            DET_W,
            DET_H,
            sw,
            sh
          );
          nextCoords = [tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y];
        }

        const prevCoords = lastQuadRef.current;
        let jumpPx = 0;
        if (prevCoords) {
          for (let i = 0; i < 8; i += 2) {
            jumpPx += Math.hypot(
              nextCoords[i]! - prevCoords[i]!,
              nextCoords[i + 1]! - prevCoords[i + 1]!
            );
          }
          jumpPx *= 0.25;
        }
        lastQuadRef.current = nextCoords;

        if (prevCoords && jumpPx < sw * 0.22) {
          stableHitsRef.current += 1;
        } else {
          stableHitsRef.current = 1;
        }

        if (consensus.lockedMatch || stableHitsRef.current >= REQUIRED_STABLE_FRAMES) {
          if (!isTrackingRef.current) {
            isTrackingRef.current = true;
            const cx = (nextCoords[0]! + nextCoords[2]! + nextCoords[4]! + nextCoords[6]!) * 0.25;
            const cy = (nextCoords[1]! + nextCoords[3]! + nextCoords[5]! + nextCoords[7]!) * 0.25;
            const expand = 1.07;
            tlX.value = cx + (nextCoords[0]! - cx) * expand;
            tlY.value = cy + (nextCoords[1]! - cy) * expand;
            trX.value = cx + (nextCoords[2]! - cx) * expand;
            trY.value = cy + (nextCoords[3]! - cy) * expand;
            brX.value = cx + (nextCoords[4]! - cx) * expand;
            brY.value = cy + (nextCoords[5]! - cy) * expand;
            blX.value = cx + (nextCoords[6]! - cx) * expand;
            blY.value = cy + (nextCoords[7]! - cy) * expand;
          }
          tracking.value = withTiming(1, { duration: 150 });
          springQuadTo(nextCoords, QUAD_SPRING);
        }
      } else {
        stableHitsRef.current = 0;
        missStreakRef.current += 1;
        if (missStreakRef.current >= MISS_HIDE_FRAMES) {
          isTrackingRef.current = false;
          lastQuadRef.current = null;
          tracking.value = withTiming(0, { duration: 180 });
        }
      }

      progress.value = withTiming(consensus.progress, { duration: 120 });
      setCandidates((prev) => {
        if (
          prev.length === consensus.candidates.length &&
          prev.every((p, i) => p.cardId === consensus.candidates[i]?.cardId)
        ) {
          return prev;
        }
        return consensus.candidates;
      });

      if (typeof __DEV__ !== 'undefined' && __DEV__ && top) {
        const margin = fused[1] ? top.score - fused[1].score : top.score;
        console.log(
          `[scan-live] top=${top.cardId} p=${payload.present.toFixed(2)} v=${top.visualScore.toFixed(3)} ` +
            `ocr=+${top.ocrBoost.toFixed(2)}${top.ocrReason ? `(${top.ocrReason})` : ''} ` +
            `m=${margin.toFixed(3)} inf=${payload.inferenceMs}ms idx=${searchMs.toFixed(1)}ms`
        );
      }

      if (consensus.lockedMatch && consensus.lockedMatch.cardId !== lastOpenedRef.current) {
        openMatch(consensus.lockedMatch);
      }
    },
    [openMatch, springQuadTo, tracking, progress, tlX, tlY, trX, trY, brX, brY, blX, blY]
  );

  const detModel = models?.detector;
  const embModel = models?.embedder;
  const detResizer = resizers?.det;
  const srcResizer = resizers?.src;
  const engineReady = Boolean(detModel && embModel && detResizer && srcResizer);

  const onFrame = useCallback(
    (frame: Frame) => {
      'worklet';
      if (!engineReady || locked || !detResizer || !srcResizer || !detModel || !embModel) {
        frame.dispose();
        return;
      }

      const now = Date.now();
      const gate = globalThis as { __clodlogLastFrameMs?: number };
      if (gate.__clodlogLastFrameMs && now - gate.__clodlogLastFrameMs < FRAME_INTERVAL_MS) {
        frame.dispose();
        return;
      }
      gate.__clodlogLastFrameMs = now;

      let detGpu: GPUFrame | null = null;
      let srcGpu: GPUFrame | null = null;
      let frameDisposed = false;
      const releaseFrame = () => {
        if (!frameDisposed) {
          frameDisposed = true;
          frame.dispose();
        }
      };

      let stage = 'det';
      try {
        const orientation = frame.orientation;
        const isMirrored = frame.isMirrored;
        const rawW = frame.width;
        const rawH = frame.height;
        const isSideways = orientation === 'left' || orientation === 'right';
        // VisionCamera Android maps 90°->LEFT / 270°->RIGHT while Resizer maps LEFT->270° / RIGHT->90° (180° flipped)
        const needsAndroidFlip180 = IS_ANDROID && isSideways;
        const uprightW = isSideways ? rawH : rawW;
        const uprightH = isSideways ? rawW : rawH;

        const scratch = globalThis as {
          __clodlogDetFlipF32?: Float32Array<ArrayBuffer>;
          __clodlogWarpF32?: Float32Array<ArrayBuffer>;
          __clodlogHomH?: Float64Array<ArrayBuffer>;
          __clodlogTrackCx?: number;
          __clodlogTrackCy?: number;
          __clodlogTrackMiss?: number;
        };

        // 1. Vulkan/Metal GPU resize to 144x192 float32 NHWC -> detector.tflite
        detGpu = detResizer.resize(frame);
        let detInputBuf: ArrayBuffer = detGpu.getPixelBuffer();
        if (needsAndroidFlip180) {
          const detPixels = DET_W * DET_H;
          const detLen = detPixels * 3;
          let detFlip = scratch.__clodlogDetFlipF32;
          if (!detFlip || detFlip.length !== detLen) {
            detFlip = new Float32Array(new ArrayBuffer(detLen * 4));
            scratch.__clodlogDetFlipF32 = detFlip;
          }
          const detRaw = new Float32Array(detInputBuf);
          for (let p = 0, q = detPixels - 1; p < detPixels; p++, q--) {
            const si = q * 3;
            const di = p * 3;
            detFlip[di] = detRaw[si]!;
            detFlip[di + 1] = detRaw[si + 1]!;
            detFlip[di + 2] = detRaw[si + 2]!;
          }
          detInputBuf = detFlip.buffer;
        }
        const detOutBufs = detModel.runSync([detInputBuf]);
        detGpu.dispose();
        detGpu = null;

        const detOut = new Float32Array(detOutBufs[0]!);
        const prevCx = scratch.__clodlogTrackCx ?? -1;
        const prevCy = scratch.__clodlogTrackCy ?? -1;
        const decoded = decodeYoloPoseTopCard(
          detOut,
          DET_W,
          DET_H,
          DET_ANCHORS,
          DETECT_THRESHOLD,
          prevCx,
          prevCy
        );
        const present = decoded.conf;

        let corners: number[] | null = null;
        let cameraCorners: number[] | null = null;
        let embedding: number[] | null = null;
        let ocrText = '';

        if (decoded.corners && validateQuad(decoded.corners)) {
          scratch.__clodlogTrackCx = decoded.cx;
          scratch.__clodlogTrackCy = decoded.cy;
          scratch.__clodlogTrackMiss = 0;
          const c = decoded.corners;
          corners = c;

          // Project the 4 corners through CameraX/AVFoundation's native sensor transform for exact AR alignment
          try {
            const camCoords: number[] = new Array(8);
            for (let i = 0; i < 4; i++) {
              const rawPt = resizerPointToRawFramePoint(
                c[i * 2]!,
                c[i * 2 + 1]!,
                DET_W,
                DET_H,
                rawW,
                rawH,
                orientation,
                isMirrored,
                IS_ANDROID
              );
              const camPt = frame.convertFramePointToCameraPoint(rawPt);
              camCoords[i * 2] = camPt.x;
              camCoords[i * 2 + 1] = camPt.y;
            }
            cameraCorners = camCoords;
          } catch {
            // Fall back to geometric mapping if frame lacks sensor transform
          }

          // 2. Non-blocking ML Kit OCR on native hardware buffer (iOS YUV; Android uses flattened crop below)
          if (!IS_ANDROID && frame.hasNativeBuffer) {
            const nb = frame.getNativeBuffer();
            try {
              const ocrRes = ocrRecognizer.scanFrame(nb.pointer, orientation);
              if (ocrRes && ocrRes.resultText) {
                ocrText = ocrRes.resultText;
              }
            } catch {
              // Ignore transient OCR errors on frames with glare
            } finally {
              nb.release();
            }
          }

          // 3. GPU resize upright 768x1024 RGB uint8, then immediately return camera frame
          srcGpu = srcResizer.resize(frame);
          releaseFrame();

          const srcRgb = new Uint8Array(srcGpu.getPixelBuffer());
          let warpF32 = scratch.__clodlogWarpF32;
          if (!warpF32 || warpF32.length !== EMB_W * EMB_H * 3) {
            warpF32 = new Float32Array(new ArrayBuffer(EMB_W * EMB_H * 3 * 4));
            scratch.__clodlogWarpF32 = warpF32;
          }
          let scratchH = scratch.__clodlogHomH;
          if (!scratchH) {
            scratchH = new Float64Array(new ArrayBuffer(9 * 8));
            scratch.__clodlogHomH = scratchH;
          }

          // If srcRgb is 180°-rotated on Android, invert the quad coords to sample upright with zero copy
          const warpCorners = needsAndroidFlip180
            ? [
                1 - c[0]!, 1 - c[1]!,
                1 - c[2]!, 1 - c[3]!,
                1 - c[4]!, 1 - c[5]!,
                1 - c[6]!, 1 - c[7]!,
              ]
            : c;

          const warped = warpCardToFloat32Rgb(
            srcRgb,
            SRC_W,
            SRC_H,
            warpCorners,
            EMB_W,
            EMB_H,
            warpF32,
            scratchH
          );
          srcGpu.dispose();
          srcGpu = null;

          if (warped) {
            // 4. Embedder on perspective-flattened 224x160 card
            stage = 'emb';
            const embOutBufs = embModel.runSync([warpF32.buffer]);
            const embView = new Float32Array(embOutBufs[0]!);
            const embArr: number[] = new Array(embView.length);
            for (let i = 0; i < embView.length; i++) {
              embArr[i] = embView[i]!;
            }
            embedding = embArr;
          }
        } else {
          const misses = (scratch.__clodlogTrackMiss ?? 0) + 1;
          scratch.__clodlogTrackMiss = misses;
          if (misses >= 3) {
            scratch.__clodlogTrackCx = -1;
            scratch.__clodlogTrackCy = -1;
          }
        }

        releaseFrame();
        scheduleOnRN(handleLiveFrame, {
          present,
          corners,
          cameraCorners,
          embedding,
          ocrText,
          frameUprightWidth: uprightW,
          frameUprightHeight: uprightH,
          inferenceMs: Date.now() - now,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        scheduleOnRN(handleWorkletError, `[${stage}] ${msg}`);
      } finally {
        if (detGpu) detGpu.dispose();
        if (srcGpu) srcGpu.dispose();
        releaseFrame();
      }
    },
    [
      engineReady,
      locked,
      detResizer,
      srcResizer,
      detModel,
      embModel,
      ocrRecognizer,
      handleLiveFrame,
      handleWorkletError,
    ]
  );

  const frameOutput = useFrameOutput({
    pixelFormat: Platform.OS === 'android' ? 'native' : 'yuv',
    targetResolution: { width: 1280, height: 960 },
    dropFramesWhileBusy: true,
    onFrame,
    onFrameDropped: () => {},
  });
  const outputs = useMemo(() => [frameOutput], [frameOutput]);

  const topBarTop = insets.top + 8;
  const bottomInset = Math.max(insets.bottom + 20, 28);

  if (!hasPermission) {
    return (
      <View style={styles.root}>
        <View style={styles.permissionCenter}>
          <ScanFrameIcon color={colors.textSecondary} size={32} />
          <Text style={styles.permissionTitle}>Camera access needed</Text>
          <Pressable onPress={() => void requestPermission()} style={styles.permissionBtn}>
            <Text style={styles.permissionBtnText}>Allow Camera</Text>
          </Pressable>
        </View>
        <View style={[styles.topBar, { top: topBarTop }]}>
          <Pressable onPress={handleClose} hitSlop={8} accessibilityLabel="Close scanner">
            <LiquidGlass interactive radius={radii.pill} contentStyle={styles.circleBtn}>
              <CloseIcon color={colors.text} size={17} />
            </LiquidGlass>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View
      style={styles.root}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width > 0 && height > 0) {
          setViewSize((prev) =>
            prev.width === width && prev.height === height ? prev : { width, height }
          );
        }
      }}
    >
      {device ? (
        <Camera
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          device={device}
          outputs={outputs}
          isActive={focused && !locked}
          resizeMode="cover"
          torchMode={cameraReady && device.hasTorch ? (torchOn ? 'on' : 'off') : undefined}
          allowHapticsAndSystemSoundsPlayback
          enableNativeTapToFocusGesture
          onPreviewStarted={() => setCameraReady(true)}
          onPreviewStopped={() => setCameraReady(false)}
        />
      ) : null}

      {/* 120Hz GPU Skia AR corner markers (idle reticle -> spring-tracks card -> emerald lock shimmer) */}
      <CardArReticle
        width={screenWidth}
        height={screenHeight}
        quad={quad}
        tracking={tracking}
        progress={progress}
        lockAnim={lockAnim}
      />

      {/* Top controls */}
      <View pointerEvents="box-none" style={[styles.topBar, { top: topBarTop }]}>
        <Pressable onPress={handleClose} hitSlop={8} accessibilityLabel="Close scanner">
          <LiquidGlass interactive radius={radii.pill} contentStyle={styles.circleBtn}>
            <CloseIcon color={colors.text} size={17} />
          </LiquidGlass>
        </Pressable>

        <Pressable
          onPress={() => {
            hapticTap();
            setTorchOn((v) => !v);
          }}
          hitSlop={8}
          accessibilityLabel={torchOn ? 'Turn flash off' : 'Turn flash on'}
        >
          <LiquidGlass
            interactive
            active={torchOn}
            radius={radii.pill}
            contentStyle={styles.circleBtn}
          >
            <FlashIcon
              color={torchOn ? colors.text : colors.textSecondary}
              size={18}
              filled={torchOn}
            />
          </LiquidGlass>
        </Pressable>
      </View>

      {/* Bottom live candidate strip & status */}
      <View pointerEvents="box-none" style={[styles.bottomZone, { bottom: bottomInset }]}>
        {loadError ? (
          <Text style={styles.statusText}>{loadError}</Text>
        ) : !engineReady ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors.textSecondary} />
            <Text style={styles.statusText}>Preparing GPU scanner</Text>
          </View>
        ) : null}

        {candidates.length > 0 && !locked ? (
          <Animated.View
            entering={FadeIn.duration(140)}
            exiting={FadeOut.duration(100)}
            style={styles.candidateStrip}
          >
            {candidates.map((item) => (
              <Pressable
                key={item.cardId}
                onPress={() => openMatch(item)}
                style={({ pressed }) => [styles.candidateTile, pressed && styles.candidatePressed]}
              >
                <ExpoImage
                  source={item.thumb}
                  style={styles.candidateThumb}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
              </Pressable>
            ))}
          </Animated.View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#040509',
  },
  topBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 20,
  },
  circleBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomZone: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    gap: 12,
    zIndex: 20,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusText: {
    fontSize: 12.5,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },
  candidateStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(8, 10, 16, 0.78)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
  },
  candidateTile: {
    borderRadius: 6,
    overflow: 'hidden',
  },
  candidatePressed: {
    opacity: 0.72,
    transform: [{ scale: 0.95 }],
  },
  candidateThumb: {
    width: 50,
    height: 70,
  },
  permissionCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingHorizontal: 32,
  },
  permissionTitle: {
    fontSize: 16,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  permissionBtn: {
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorderActive,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  permissionBtnText: {
    fontSize: 14,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
});
