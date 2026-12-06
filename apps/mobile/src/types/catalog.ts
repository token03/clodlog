import type { Card, CardAssetVariant } from '@clodlog/shared';

export interface CardSummary {
  id: string;
  name: string;
  supertype: string;
  subtypes: string[];
  hp?: string;
  types: string[];
  number: string;
  rarity?: string;
  setId: string;
  /** Asset path of the primary variant's thumbnail */
  thumb: string;
  /** Absent on search results, which only carry the thumbnail */
  variants?: CardAssetVariant[];
}

export interface CardRecord extends Omit<Card, 'set' | 'variants'> {
  setId: string;
  /** Primary variant first; every card has at least one */
  variants: CardAssetVariant[];
}

export interface VariantPriceSeries {
  /** TCGplayer productId */
  p: number;
  /** Latest market price in integer USD cents */
  m: number;
  /** Sparse chronological change-points: [dayOffsetFromEpoch, cents] */
  h: [number, number][];
}

export type CardVariantPriceMap = Record<string, VariantPriceSeries>;

export interface JpCardPriceMeta {
  /** Japanese card number, e.g. 201/165 */
  n: string;
  /** Japanese set code or name, e.g. SV2a */
  g: string;
  /** Japanese listing title */
  name?: string;
}

export interface SetPriceSidecar {
  setId: string;
  groupId: number;
  epoch: string;
  updated: string;
  cards: Record<string, CardVariantPriceMap>;
  jpCards?: Record<string, CardVariantPriceMap>;
  jpMeta?: Record<string, JpCardPriceMeta>;
}

export interface LatestPricesIndex {
  updated: string;
  cardCount: number;
  /** cardId -> { variantKey -> marketPriceCents } */
  cards: Record<string, Record<string, number>>;
}
