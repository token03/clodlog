import type { TfliteModel } from 'react-native-fast-tflite';

export const SCANNER_ASSET_VERSION = 'v13b-mnv4-fp16';

export const DET_W = 288;
export const DET_H = 384;
export const DET_ROWS = 17;
export const DET_ANCHORS = 2268;
export const SRC_W = 768;
export const SRC_H = 1024;
export const EMB_W = 160;
export const EMB_H = 224;
export const EMB_DIM = 192;

export interface Point2D {
  x: number;
  y: number;
}

/** Four corners in normalized [0, 1] resizer coordinates: [TL, TR, BR, BL]. */
export type CardQuad = [Point2D, Point2D, Point2D, Point2D];

export type ScannerCardTuple = [
  id: string,
  thumb: string,
  name: string,
  number: string,
  printedTotal: string,
  hp: string,
  ptcgoCode: string,
];

export interface ScannerCardMeta {
  id: string;
  thumb: string;
  name: string;
  normNameTokens: string[];
  number: string;
  normNumber: string;
  printedTotal: string;
  normTotal: string;
  hp: string;
  ptcgoCode: string;
}

export interface CardScanMatch {
  cardId: string;
  thumb: string;
  name: string;
  number: string;
  score: number;
  visualScore: number;
  ocrBoost: number;
  ocrReason?: string;
}

export interface LiveFramePayload {
  present: number;
  corners: number[] | null;
  cameraCorners: number[] | null;
  embedding: number[] | null;
  ocrText: string;
  frameUprightWidth: number;
  frameUprightHeight: number;
  inferenceMs: number;
}

export interface LoadedScannerModels {
  detector: TfliteModel;
  embedder: TfliteModel;
  delegateLabel: string;
}

export interface CardVectorIndex {
  readonly count: number;
  readonly embeddingDim: number;
  readonly cards: readonly ScannerCardMeta[];
  preload(): Promise<void>;
  search(embedding: ArrayLike<number>, topK?: number): CardScanMatch[];
  scoreIndices(embedding: ArrayLike<number>, indices: Iterable<number>): CardScanMatch[];
  lookupByFraction(fractionKey: string): readonly number[] | undefined;
  lookupByPromo(promoKey: string): readonly number[] | undefined;
  lookupByNumber(numberKey: string): readonly number[] | undefined;
}
