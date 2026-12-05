import type { CardScanMatch, CardVectorIndex, ScannerCardMeta } from './types';
import { normalizeNumberToken } from './vectorIndex';

export interface ParsedCardOcr {
  fractions: Set<string>;
  numbers: Set<string>;
  promos: Set<string>;
  hps: Set<string>;
  words: Set<string>;
  rawLower: string;
}

const OCR_NOISE_WORDS = new Set([
  'basic',
  'stage',
  'evolves',
  'from',
  'pokemon',
  'weakness',
  'resistance',
  'retreat',
  'illus',
  'ability',
  'trainer',
  'supporter',
  'item',
  'stadium',
  'energy',
  'damage',
  'during',
  'your',
  'turn',
  'discard',
  'attach',
  'bench',
  'active',
  'opponent',
  'prize',
  'cards',
  'card',
  'rule',
  'when',
  'this',
  'knocked',
  'takes',
  'more',
  'hp',
  'no',
  'ht',
  'wt',
  'lbs',
]);

function fixNumericOcr(raw: string): string {
  return raw
    .replace(/[OoQq]/g, '0')
    .replace(/[Il|]/g, '1')
    .replace(/[Ss]/g, '5')
    .replace(/[Bb]/g, '8');
}

export function parseCardOcrText(rawText: string): ParsedCardOcr | null {
  const trimmed = rawText.trim();
  if (trimmed.length < 2) return null;

  const fractions = new Set<string>();
  const numbers = new Set<string>();
  const promos = new Set<string>();
  const hps = new Set<string>();
  const words = new Set<string>();

  // 1. Collector number fractions: 199/165, 045/198, TG15/TG30, GG05/GG70, SV049/SV122
  const fracRe = /([A-Za-z]{0,3}[0-9OoIl|]{1,4}[A-Za-z]?)\s*\/\s*([A-Za-z]{0,3}[0-9OoIl|]{1,4})/g;
  let m: RegExpExecArray | null;
  while ((m = fracRe.exec(trimmed)) !== null) {
    const rawNum = m[1]!;
    const rawTot = m[2]!;
    // Fix O/I/l only inside the numeric core, keeping alpha prefixes like TG/GG/SV intact
    const cleanPart = (part: string): string => {
      const pm = /^([A-Za-z]{0,3})([0-9OoIl|]+)([A-Za-z]?)$/.exec(part);
      if (!pm) return normalizeNumberToken(part);
      return normalizeNumberToken(`${pm[1]}${fixNumericOcr(pm[2]!)}${pm[3]}`);
    };
    const n = cleanPart(rawNum);
    const t = cleanPart(rawTot);
    if (n && t) {
      fractions.add(`${n}/${t}`);
      numbers.add(n);
    }
  }

  // 2. Promo codes: SWSH260, SVP 085, SM210, XY123, BW50, HGSS01, DP01, MEP 012
  const promoRe = /\b(SWSH|SVP|SM|XY|BW|HGSS|DP|MEP|TG|GG|SV|RC|SH)\s*[-#]?\s*([0-9OoIl|]{1,4})\b/gi;
  while ((m = promoRe.exec(trimmed)) !== null) {
    const code = normalizeNumberToken(`${m[1]}${fixNumericOcr(m[2]!)}`);
    if (code) {
      promos.add(code);
      numbers.add(code);
    }
  }

  // 3. HP readings: "HP 330", "330 HP", "HP70"
  const hpRe = /\b(?:HP\s*([0-9OoIl|]{2,3})|([0-9OoIl|]{2,3})\s*HP)\b/gi;
  while ((m = hpRe.exec(trimmed)) !== null) {
    const val = fixNumericOcr(m[1] ?? m[2] ?? '').replace(/^0+/, '');
    if (/^\d{2,3}$/.test(val)) {
      hps.add(val);
    }
  }

  // 4. Clean word tokens for card name & set code matching
  const normalized = trimmed
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  for (const token of normalized.split(/\s+/)) {
    if (token.length >= 2 && !OCR_NOISE_WORDS.has(token)) {
      words.add(token);
    }
  }

  if (fractions.size === 0 && promos.size === 0 && hps.size === 0 && words.size === 0) {
    return null;
  }

  return { fractions, numbers, promos, hps, words, rawLower: normalized };
}

const NAME_SUFFIX_TOKENS = new Set(['ex', 'gx', 'vmax', 'vstar', 'v', 'lv', 'tag', 'team']);

function scoreCardOcrAgreement(
  meta: ScannerCardMeta,
  ocr: ParsedCardOcr
): { boost: number; reason?: string; verified: boolean } {
  let boost = 0;
  let reason: string | undefined;
  let hasExactId = false;
  let hasSetCode = false;
  let hasFullCoreName = false;
  let hasHp = false;

  const matchesSetCode = Boolean(
    meta.ptcgoCode &&
      (ocr.words.has(meta.ptcgoCode) ||
        (meta.ptcgoCode.length >= 3 && ocr.rawLower.includes(meta.ptcgoCode)))
  );

  // Collector number + printed total exact match (strongest signal — resolves identical-art reprints & MUR golds!)
  if (meta.normNumber && meta.normTotal && ocr.fractions.has(`${meta.normNumber}/${meta.normTotal}`)) {
    hasExactId = true;
    boost += 0.18;
    reason = `${meta.number}/${meta.printedTotal}`;
    if (matchesSetCode) {
      hasSetCode = true;
      boost += 0.04;
    }
  } else if (meta.normNumber && ocr.promos.has(meta.normNumber)) {
    hasExactId = true;
    boost += 0.18;
    reason = meta.number;
  } else if (meta.normNumber && matchesSetCode && ocr.numbers.has(meta.normNumber)) {
    hasSetCode = true;
    boost += 0.14;
    reason = `${meta.ptcgoCode.toUpperCase()} ${meta.number}`;
  }

  // Card name token agreement (ignores stylized foil badges like "ex"/"GX"/"V" that OCR often skips)
  if (meta.normNameTokens.length > 0) {
    const coreTokens = meta.normNameTokens.filter((t) => !NAME_SUFFIX_TOKENS.has(t));
    const checkTokens = coreTokens.length > 0 ? coreTokens : meta.normNameTokens;
    let matched = 0;
    let longestMatch = 0;
    for (const tok of checkTokens) {
      if (ocr.words.has(tok) || (tok.length >= 5 && ocr.rawLower.includes(tok))) {
        matched++;
        if (tok.length > longestMatch) longestMatch = tok.length;
      }
    }
    if (matched === checkTokens.length && longestMatch >= 4) {
      hasFullCoreName = true;
      boost += 0.10;
      if (!reason) reason = meta.name;
    } else if (matched > 0 && longestMatch >= 5) {
      boost += 0.05;
      if (!reason) reason = meta.name;
    }
  }

  // HP confirmation
  if (meta.hp && ocr.hps.has(meta.hp)) {
    hasHp = true;
    boost += 0.03;
  }

  // Verified multi-field identity (e.g. "187/132" + "Mega Gardevoir", or "187/132" + "MEG" + "360").
  // Unambiguously identifies flat-render gold MUR / BWR cards even when visual art differs from the digital scan.
  const verified = hasExactId && (hasFullCoreName || (hasSetCode && hasHp));

  return { boost: Math.min(0.28, boost), reason, verified };
}

/**
 * Combines visual nearest neighbors with live ML Kit OCR text:
 * - Never discards visual matches when OCR is empty/noisy on glossy holos
 * - Boosts candidates whose collector number, promo code, set code, name, or HP agree with OCR
 * - Rescues exact collector-number matches from the full catalog, including verified multi-field matches
 *   for etched monochrome MUR/BWR cards whose digital catalog scans omit foil texture
 */
export function fuseVisualAndOcr(
  visualMatches: CardScanMatch[],
  embedding: ArrayLike<number>,
  ocrText: string,
  index: CardVectorIndex
): CardScanMatch[] {
  const ocr = parseCardOcrText(ocrText);
  if (!ocr) return visualMatches;

  const byId = new Map<string, CardScanMatch>();
  const cardById = new Map<string, ScannerCardMeta>();
  const allCards = index.cards;

  for (const m of visualMatches) {
    byId.set(m.cardId, m);
  }

  // Global OCR rescue: exact fraction or promo code matches across all 20.7k cards
  const rescueIndices = new Set<number>();
  for (const frac of ocr.fractions) {
    const hits = index.lookupByFraction(frac);
    if (hits && hits.length <= 24) {
      for (const idx of hits) rescueIndices.add(idx);
    }
  }
  for (const promo of ocr.promos) {
    const hits = index.lookupByPromo(promo);
    if (hits && hits.length <= 16) {
      for (const idx of hits) rescueIndices.add(idx);
    }
  }

  if (rescueIndices.size > 0) {
    const rescued = index.scoreIndices(embedding, rescueIndices);
    for (const r of rescued) {
      if (byId.has(r.cardId)) continue;
      if (r.visualScore >= 0.45) {
        byId.set(r.cardId, r);
        continue;
      }
      // Allow low-visual rescue ONLY when OCR confirms multiple independent fields (fraction + name / set + HP)
      for (const idx of rescueIndices) {
        const meta = allCards[idx];
        if (meta && meta.id === r.cardId) {
          cardById.set(meta.id, meta);
          if (scoreCardOcrAgreement(meta, ocr).verified) {
            byId.set(r.cardId, r);
          }
          break;
        }
      }
    }
  }

  // Build quick lookup of meta for any remaining candidates
  if (byId.size > cardById.size) {
    for (let i = 0; i < allCards.length; i++) {
      const c = allCards[i]!;
      if (byId.has(c.id)) {
        cardById.set(c.id, c);
        if (cardById.size === byId.size) break;
      }
    }
  }

  const reranked: CardScanMatch[] = [];
  for (const m of byId.values()) {
    const meta = cardById.get(m.cardId);
    if (!meta) {
      reranked.push(m);
      continue;
    }
    const { boost, reason, verified } = scoreCardOcrAgreement(meta, ocr);
    const score = verified ? Math.max(m.visualScore + boost, 0.88) : m.visualScore + boost;
    reranked.push({
      ...m,
      ocrBoost: score - m.visualScore,
      ocrReason: reason,
      score,
    });
  }

  reranked.sort((a, b) => b.score - a.score);
  return reranked;
}
