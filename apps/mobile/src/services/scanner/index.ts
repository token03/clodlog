import { loadScannerModels } from './tfliteModels';
import { SCANNER_ASSET_VERSION } from './types';
import { createVectorIndex } from './vectorIndex';

export {
  DET_ANCHORS,
  DET_H,
  DET_W,
  EMB_DIM,
  EMB_H,
  EMB_W,
  SCANNER_ASSET_VERSION,
  SRC_H,
  SRC_W,
  type CardQuad,
  type CardScanMatch,
  type CardVectorIndex,
  type LiveFramePayload,
  type LoadedScannerModels,
  type Point2D,
  type ScannerCardMeta,
} from './types';

export {
  cornersArrayToScreenQuad,
  decodeYoloPoseTopCard,
  mapResizerPointToScreen,
  resizerPointToRawFramePoint,
  solveRectToQuadHomography,
  validateQuad,
  warpCardToFloat32Rgb,
} from './homography';

export { fuseVisualAndOcr, parseCardOcrText, type ParsedCardOcr } from './ocrFusion';
export { TemporalConsensusTracker, type TemporalConsensusUpdate } from './temporalLock';
export { loadScannerModels } from './tfliteModels';
export { createVectorIndex } from './vectorIndex';

export const cardVectorIndex = createVectorIndex(SCANNER_ASSET_VERSION);

export async function preloadScannerEngine(forceCpu = false) {
  const [models] = await Promise.all([
    loadScannerModels(SCANNER_ASSET_VERSION, forceCpu),
    cardVectorIndex.preload(),
  ]);
  return { models, index: cardVectorIndex };
}
