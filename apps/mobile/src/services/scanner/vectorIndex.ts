import { resolveAssetUrl } from '../cards';
import { ensureCachedScannerFile } from './assetCache';
import {
  EMB_DIM,
  SCANNER_ASSET_VERSION,
  type CardScanMatch,
  type CardVectorIndex,
  type ScannerCardMeta,
  type ScannerCardTuple,
} from './types';

const INDEX_MAGIC = 'CSI1';
const SIGN_WORDS_MAX = 8;
const SHORTLIST_TARGET = 384;

const POPCNT16 = new Uint8Array(65536);
for (let i = 1; i < 65536; i++) {
  POPCNT16[i] = POPCNT16[i >> 1]! + (i & 1);
}

const NAME_STOP_WORDS = new Set([
  'the',
  'of',
  'and',
  'to',
  'a',
  'in',
  's',
]);

export function normalizeNumberToken(raw: string): string {
  const lower = raw.toLowerCase().trim().replace(/\s+/g, '');
  const m = /^([a-z]*)0*(\d+)([a-z]*)$/.exec(lower);
  if (!m) return lower;
  return `${m[1]}${m[2]}${m[3]}`;
}

export function tokenizeCardName(name: string): string[] {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !NAME_STOP_WORDS.has(t));
}

interface ParsedIndex {
  count: number;
  embDim: number;
  signWords: number;
  vectors: Int8Array;
  signBits: Uint32Array;
  hamDistScratch: Uint16Array;
  hamHistScratch: Int32Array;
  cards: ScannerCardMeta[];
  byFraction: Map<string, number[]>;
  byPromo: Map<string, number[]>;
  byNumber: Map<string, number[]>;
}

function pushMap(map: Map<string, number[]>, key: string, idx: number): void {
  if (!key) return;
  const list = map.get(key);
  if (list) list.push(idx);
  else map.set(key, [idx]);
}

function parseIndex(indexBytes: Uint8Array, tuples: ScannerCardTuple[]): ParsedIndex {
  if (indexBytes.byteLength < 12) {
    throw new Error('Scanner index binary truncated');
  }
  const view = new DataView(indexBytes.buffer, indexBytes.byteOffset, indexBytes.byteLength);
  const magic =
    String.fromCharCode(indexBytes[0]!) +
    String.fromCharCode(indexBytes[1]!) +
    String.fromCharCode(indexBytes[2]!) +
    String.fromCharCode(indexBytes[3]!);
  if (magic !== INDEX_MAGIC) {
    throw new Error(`Invalid scanner index magic: ${magic}`);
  }

  const count = view.getUint32(4, true);
  const embDim = view.getUint32(8, true);
  const expectedBytes = 12 + count * embDim;
  if (indexBytes.byteLength < expectedBytes) {
    throw new Error(`Scanner index size mismatch: got ${indexBytes.byteLength}, need ${expectedBytes}`);
  }
  if (tuples.length !== count) {
    throw new Error(`Scanner cards.json length (${tuples.length}) != index count (${count})`);
  }

  const vectors = new Int8Array(
    indexBytes.buffer,
    indexBytes.byteOffset + 12,
    count * embDim
  );

  const byFraction = new Map<string, number[]>();
  const byPromo = new Map<string, number[]>();
  const byNumber = new Map<string, number[]>();
  const cards: ScannerCardMeta[] = new Array(count);

  for (let i = 0; i < count; i++) {
    const t = tuples[i]!;
    const rawNumber = t[3] ?? '';
    const rawTotal = t[4] ?? '';
    const normNumber = normalizeNumberToken(rawNumber);
    const normTotal = normalizeNumberToken(rawTotal);

    cards[i] = {
      id: t[0],
      thumb: resolveAssetUrl(t[1]) ?? t[1],
      name: t[2] ?? '',
      normNameTokens: tokenizeCardName(t[2] ?? ''),
      number: rawNumber,
      normNumber,
      printedTotal: rawTotal,
      normTotal,
      hp: t[5] ?? '',
      ptcgoCode: (t[6] ?? '').toLowerCase(),
    };

    if (normNumber && normTotal) {
      pushMap(byFraction, `${normNumber}/${normTotal}`, i);
    }
    if (normNumber) {
      pushMap(byNumber, normNumber, i);
      if (/^[a-z]{1,4}\d+/.test(normNumber)) {
        pushMap(byPromo, normNumber, i);
      }
    }
  }

  const signWords = Math.ceil(embDim / 32);
  const signBits = new Uint32Array(count * signWords);
  for (let i = 0; i < count; i++) {
    const vOff = i * embDim;
    const sOff = i * signWords;
    for (let w = 0; w < signWords; w++) {
      let bits = 0;
      const base = w * 32;
      const end = Math.min(embDim, base + 32);
      for (let j = base; j < end; j++) {
        if (vectors[vOff + j]! >= 0) {
          bits |= 1 << (j - base);
        }
      }
      signBits[sOff + w] = bits >>> 0;
    }
  }

  return {
    count,
    embDim,
    signWords,
    vectors,
    signBits,
    hamDistScratch: new Uint16Array(count),
    hamHistScratch: new Int32Array(embDim + 1),
    cards,
    byFraction,
    byPromo,
    byNumber,
  };
}

function dotProductInt8(
  q: ArrayLike<number>,
  vectors: Int8Array,
  offset: number,
  dim: number
): number {
  let dot = 0;
  let j = 0;
  const limit = dim - 3;
  for (; j < limit; j += 4) {
    dot +=
      q[j]! * vectors[offset + j]! +
      q[j + 1]! * vectors[offset + j + 1]! +
      q[j + 2]! * vectors[offset + j + 2]! +
      q[j + 3]! * vectors[offset + j + 3]!;
  }
  for (; j < dim; j++) {
    dot += q[j]! * vectors[offset + j]!;
  }
  return dot / 127.0;
}

export function createVectorIndex(assetVersion = SCANNER_ASSET_VERSION): CardVectorIndex {
  let parsed: ParsedIndex | null = null;
  let loadPromise: Promise<void> | null = null;

  return {
    get count() {
      return parsed?.count ?? 0;
    },
    get embeddingDim() {
      return parsed?.embDim ?? EMB_DIM;
    },
    get cards() {
      return parsed?.cards ?? [];
    },

    preload(): Promise<void> {
      if (parsed) return Promise.resolve();
      if (!loadPromise) {
        loadPromise = Promise.all([
          ensureCachedScannerFile('/data/scanner/index.bin', 'index.bin', assetVersion),
          ensureCachedScannerFile('/data/scanner/cards.json', 'cards.json', assetVersion),
        ])
          .then(async ([idxFile, cardsFile]) => {
            const [bytes, cardsText] = await Promise.all([idxFile.bytes(), cardsFile.text()]);
            const tuples = JSON.parse(cardsText) as ScannerCardTuple[];
            parsed = parseIndex(bytes, tuples);
          })
          .catch((err) => {
            loadPromise = null;
            throw err;
          });
      }
      return loadPromise;
    },

    search(embedding: ArrayLike<number>, topK = 24): CardScanMatch[] {
      if (!parsed) {
        throw new Error('Scanner vector index not loaded; call preload() first');
      }
      const {
        count,
        embDim,
        signWords,
        vectors,
        signBits,
        hamDistScratch,
        hamHistScratch,
        cards,
      } = parsed;
      const k = Math.min(topK, count);
      const topIdx = new Int32Array(k).fill(-1);
      const topScore = new Float32Array(k).fill(-2);

      // Fast 1-bit sign Hamming prefilter (O(N) counting sort, ~15ms vs ~320ms brute force)
      const usePrefilter = count > SHORTLIST_TARGET * 2 && signWords === 6 && signWords <= SIGN_WORDS_MAX;
      let maxHamDist = embDim;

      if (usePrefilter) {
        let q0 = 0;
        let q1 = 0;
        let q2 = 0;
        let q3 = 0;
        let q4 = 0;
        let q5 = 0;
        for (let b = 0; b < 32; b++) {
          const bit = 1 << b;
          if (embedding[b]! >= 0) q0 |= bit;
          if (embedding[32 + b]! >= 0) q1 |= bit;
          if (embedding[64 + b]! >= 0) q2 |= bit;
          if (embedding[96 + b]! >= 0) q3 |= bit;
          if (embedding[128 + b]! >= 0) q4 |= bit;
          if (embedding[160 + b]! >= 0) q5 |= bit;
        }
        q0 >>>= 0;
        q1 >>>= 0;
        q2 >>>= 0;
        q3 >>>= 0;
        q4 >>>= 0;
        q5 >>>= 0;

        hamHistScratch.fill(0);
        for (let i = 0, sOff = 0; i < count; i++, sOff += 6) {
          const x0 = (signBits[sOff]! ^ q0) >>> 0;
          const x1 = (signBits[sOff + 1]! ^ q1) >>> 0;
          const x2 = (signBits[sOff + 2]! ^ q2) >>> 0;
          const x3 = (signBits[sOff + 3]! ^ q3) >>> 0;
          const x4 = (signBits[sOff + 4]! ^ q4) >>> 0;
          const x5 = (signBits[sOff + 5]! ^ q5) >>> 0;
          const d =
            POPCNT16[x0 & 0xffff]! + POPCNT16[x0 >>> 16]! +
            POPCNT16[x1 & 0xffff]! + POPCNT16[x1 >>> 16]! +
            POPCNT16[x2 & 0xffff]! + POPCNT16[x2 >>> 16]! +
            POPCNT16[x3 & 0xffff]! + POPCNT16[x3 >>> 16]! +
            POPCNT16[x4 & 0xffff]! + POPCNT16[x4 >>> 16]! +
            POPCNT16[x5 & 0xffff]! + POPCNT16[x5 >>> 16]!;
          hamDistScratch[i] = d;
          hamHistScratch[d] = hamHistScratch[d]! + 1;
        }

        let accum = 0;
        for (let d = 0; d <= embDim; d++) {
          accum += hamHistScratch[d]!;
          if (accum >= SHORTLIST_TARGET) {
            maxHamDist = d;
            break;
          }
        }
      }

      for (let i = 0; i < count; i++) {
        if (usePrefilter && hamDistScratch[i]! > maxHamDist) continue;
        const sim = dotProductInt8(embedding, vectors, i * embDim, embDim);
        if (sim <= topScore[k - 1]!) continue;

        let pos = k - 1;
        while (pos > 0 && sim > topScore[pos - 1]!) {
          topScore[pos] = topScore[pos - 1]!;
          topIdx[pos] = topIdx[pos - 1]!;
          pos--;
        }
        topScore[pos] = sim;
        topIdx[pos] = i;
      }

      const out: CardScanMatch[] = [];
      for (let r = 0; r < k; r++) {
        const idx = topIdx[r]!;
        if (idx < 0) break;
        const meta = cards[idx]!;
        const score = topScore[r]!;
        out.push({
          cardId: meta.id,
          thumb: meta.thumb,
          name: meta.name,
          number: meta.number,
          score,
          visualScore: score,
          ocrBoost: 0,
        });
      }
      return out;
    },

    scoreIndices(embedding: ArrayLike<number>, indices: Iterable<number>): CardScanMatch[] {
      if (!parsed) return [];
      const { embDim, vectors, cards } = parsed;
      const out: CardScanMatch[] = [];
      for (const idx of indices) {
        const meta = cards[idx];
        if (!meta) continue;
        const sim = dotProductInt8(embedding, vectors, idx * embDim, embDim);
        out.push({
          cardId: meta.id,
          thumb: meta.thumb,
          name: meta.name,
          number: meta.number,
          score: sim,
          visualScore: sim,
          ocrBoost: 0,
        });
      }
      return out;
    },

    lookupByFraction(fractionKey: string): readonly number[] | undefined {
      return parsed?.byFraction.get(fractionKey);
    },

    lookupByPromo(promoKey: string): readonly number[] | undefined {
      return parsed?.byPromo.get(promoKey);
    },

    lookupByNumber(numberKey: string): readonly number[] | undefined {
      return parsed?.byNumber.get(numberKey);
    },
  };
}
