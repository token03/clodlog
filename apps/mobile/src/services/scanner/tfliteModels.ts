import { Platform } from 'react-native';
import {
  loadTensorflowModel,
  type TensorflowModelDelegate,
  type TfliteModel,
} from 'react-native-fast-tflite';
import { ensureCachedScannerFile } from './assetCache';
import {
  DET_ANCHORS,
  DET_H,
  DET_ROWS,
  DET_W,
  EMB_DIM,
  EMB_H,
  EMB_W,
  SCANNER_ASSET_VERSION,
  type LoadedScannerModels,
} from './types';

function preferredDelegates(): TensorflowModelDelegate[] {
  // Android TFLite GPU delegate defaults to FP16 on Adreno, which degrades MobileNetV3 Hardswish/norm accuracy.
  // XNNPACK FP32 NEON runs in ~55-75ms with exact FP32 precision across all Android SoCs.
  if (Platform.OS === 'ios') return ['core-ml'];
  return [];
}

function validateModelContract(
  model: TfliteModel,
  label: string,
  expectedInH: number,
  expectedInW: number,
  expectedOutLen: number
): void {
  const input = model.inputs[0];
  const output = model.outputs[0];
  if (!input || !output) {
    throw new Error(`Invalid ${label} TFLite model: missing input or output tensor`);
  }
  const inShape = input.shape;
  if (
    inShape.length !== 4 ||
    inShape[1] !== expectedInH ||
    inShape[2] !== expectedInW ||
    inShape[3] !== 3
  ) {
    throw new Error(
      `${label} input shape mismatch: expected [1,${expectedInH},${expectedInW},3], got [${inShape.join(',')}]`
    );
  }
  const outLen = output.shape.reduce((acc, d) => acc * d, 1);
  if (outLen !== expectedOutLen) {
    throw new Error(
      `${label} output length mismatch: expected ${expectedOutLen}, got ${outLen}`
    );
  }
}

async function loadModelWithFallback(
  fileUri: string,
  label: string,
  expectedInH: number,
  expectedInW: number,
  expectedOutLen: number,
  forceCpu: boolean
): Promise<{ model: TfliteModel; delegateLabel: string }> {
  const delegates = forceCpu ? [] : preferredDelegates();

  if (delegates.length > 0) {
    try {
      const model = await loadTensorflowModel({ url: fileUri }, delegates);
      validateModelContract(model, label, expectedInH, expectedInW, expectedOutLen);
      return { model, delegateLabel: delegates.join('+') };
    } catch (err) {
      if (typeof __DEV__ !== 'undefined' && __DEV__) {
        console.warn(`[scanner] ${label} ${delegates.join('+')} unavailable, using XNNPACK CPU:`, err);
      }
    }
  }

  const cpuModel = await loadTensorflowModel({ url: fileUri }, []);
  validateModelContract(cpuModel, label, expectedInH, expectedInW, expectedOutLen);
  return { model: cpuModel, delegateLabel: 'xnnpack-cpu' };
}

let cachedModels: LoadedScannerModels | null = null;
let loadPromise: Promise<LoadedScannerModels> | null = null;

export function loadScannerModels(
  assetVersion = SCANNER_ASSET_VERSION,
  forceCpu = false
): Promise<LoadedScannerModels> {
  if (cachedModels && !forceCpu) {
    return Promise.resolve(cachedModels);
  }
  if (!forceCpu && loadPromise) {
    return loadPromise;
  }

  const task = (async () => {
    const [detFile, embFile] = await Promise.all([
      ensureCachedScannerFile('/data/scanner/detector.tflite', 'detector.tflite', assetVersion),
      ensureCachedScannerFile('/data/scanner/embedder.tflite', 'embedder.tflite', assetVersion),
    ]);

    const [det, emb] = await Promise.all([
      loadModelWithFallback(detFile.uri, 'detector', DET_H, DET_W, DET_ROWS * DET_ANCHORS, forceCpu),
      loadModelWithFallback(embFile.uri, 'embedder', EMB_H, EMB_W, EMB_DIM, forceCpu),
    ]);

    const loaded: LoadedScannerModels = {
      detector: det.model,
      embedder: emb.model,
      delegateLabel: det.delegateLabel === emb.delegateLabel
        ? det.delegateLabel
        : `det:${det.delegateLabel}/emb:${emb.delegateLabel}`,
    };

    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      console.log(`[scanner] LiteRT models ready (${loaded.delegateLabel})`);
    }
    cachedModels = loaded;
    return loaded;
  })().catch((err) => {
    loadPromise = null;
    throw err;
  });

  if (!forceCpu) {
    loadPromise = task;
  }
  return task;
}
