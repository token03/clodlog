import type { CardSet } from '@clodlog/shared';
import type { JpCardPriceMeta } from '../types/catalog';

export interface CardLinkTarget {
  id: 'tcgplayer' | 'pricecharting' | 'ebay';
  label: string;
  url: string;
}

export type CardLinkInput = {
  name: string;
  tcgplayerProductId: number | null;
} & (
  | { market: 'en'; number: string; set: CardSet | undefined }
  | { market: 'jp'; jp: JpCardPriceMeta }
);

/** eBay's "CCG Individual Cards" category */
const EBAY_SINGLES_CATEGORY = 183454;
/** Sword & Shield onward print zero-padded collector numbers, e.g. 001/202 */
const PADDED_NUMBERS_SINCE = '2020/02/07';

/**
 * PriceCharting set slugs that don't follow from the set's name. Promos share one set there,
 * and galleries and shiny vaults live inside their parent set; null means PriceCharting has
 * no such set.
 */
const PRICECHARTING_SETS: Record<string, string | null> = {
  base1: 'base-set',
  basep: 'promo',
  np: 'promo',
  dpp: 'promo',
  hsp: 'promo',
  bwp: 'promo',
  xyp: 'promo',
  smp: 'promo',
  swshp: 'promo',
  svp: 'promo',
  ecard1: 'expedition',
  ex4: 'team-magma-&-team-aqua',
  ex6: 'fire-red-&-leaf-green',
  tk1a: 'ex-latias-&-latios',
  tk1b: 'ex-latias-&-latios',
  tk2a: null,
  tk2b: null,
  ru1: 'rumble',
  hgss2: 'unleashed',
  hgss3: 'undaunted',
  hgss4: 'triumphant',
  mcd11: 'mcdonalds-2011',
  mcd12: 'mcdonalds-2012',
  mcd14: 'mcdonalds-2014',
  mcd15: 'mcdonalds-2015',
  mcd16: 'mcdonalds-2016',
  mcd17: 'mcdonalds-2017',
  mcd18: 'mcdonalds-2018',
  mcd19: 'mcdonalds-2019',
  mcd21: 'mcdonalds-2021',
  mcd22: 'mcdonalds-2022',
  xy0: null,
  sma: 'hidden-fates',
  swsh45sv: 'shining-fates',
  fut20: null,
  cel25c: 'celebrations',
  swsh9tg: 'brilliant-stars',
  swsh10tg: 'astral-radiance',
  swsh11tg: 'lost-origin',
  swsh12tg: 'silver-tempest',
  swsh12pt5gg: 'crown-zenith',
  pgo: 'go',
  sve: 'scarlet-&-violet-energy',
  sv3pt5: 'scarlet-&-violet-151',
  me55c: '30th-celebration',
};

/** Characters PriceCharting keeps in a slug; names with anything else go through search */
const SLUG_SAFE = /^[a-z0-9 '&-]+$/;

function plainLower(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/’/g, "'")
    .toLowerCase();
}

function slug(text: string): string {
  return text.trim().split(/\s+/).join('-');
}

function priceChartingSetSlug(set: CardSet): string | null {
  if (set.id in PRICECHARTING_SETS) return PRICECHARTING_SETS[set.id]!;
  return slug(plainLower(set.name).replace(/:/g, '').replace(/—/g, ' '));
}

function priceChartingCardSlug(name: string, number: string): string | null {
  const text = `${plainLower(name).replace(/[.♀♂]/g, '')} ${number.toLowerCase()}`;
  return SLUG_SAFE.test(text) ? slug(text) : null;
}

function priceChartingSearch(query: string): string {
  return `https://www.pricecharting.com/search-products?q=${encodeURIComponent(query)}&type=prices`;
}

function priceChartingUrl(input: CardLinkInput): string {
  if (input.market === 'jp') {
    const number = input.jp.n.split('/')[0]!.replace(/^0+(?=\d)/, '');
    return priceChartingSearch(`Japanese ${input.name} ${number} ${input.jp.g}`);
  }
  const setSlug = input.set ? priceChartingSetSlug(input.set) : null;
  const cardSlug = priceChartingCardSlug(input.name, input.number);
  if (setSlug && cardSlug) {
    return `https://www.pricecharting.com/game/pokemon-${encodeURIComponent(setSlug)}/${encodeURIComponent(cardSlug)}`;
  }
  return priceChartingSearch([input.name, input.number, input.set?.name].filter(Boolean).join(' '));
}

/** The collector number as printed on the card, e.g. 125/197 or 001/198 */
function printedNumber(number: string, set: CardSet | undefined): string {
  if (!set || !/^\d+$/.test(number) || set.printedTotal <= 0) return number;
  const total = String(set.printedTotal);
  const padded = set.releaseDate >= PADDED_NUMBERS_SINCE ? number.padStart(total.length, '0') : number;
  return `${padded}/${total}`;
}

function ebayUrl(input: CardLinkInput): string {
  const query =
    input.market === 'jp'
      ? `Pokemon Japanese ${input.name} ${input.jp.n}`
      : `Pokemon ${input.name} ${printedNumber(input.number, input.set)}`;
  return `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(query)}&_sacat=${EBAY_SINGLES_CATEGORY}&LH_Sold=1&LH_Complete=1`;
}

function tcgplayerUrl(input: CardLinkInput): string {
  if (input.tcgplayerProductId) return `https://www.tcgplayer.com/product/${input.tcgplayerProductId}`;
  const productLine = input.market === 'jp' ? 'pokemon-japan' : 'pokemon';
  const query =
    input.market === 'jp' ? `${input.name} ${input.jp.n}` : `${input.name} ${input.number} ${input.set?.name ?? ''}`;
  return `https://www.tcgplayer.com/search/${productLine}/product?productLineName=${productLine}&q=${encodeURIComponent(query.trim())}&view=grid`;
}

export function buildCardExternalLinks(input: CardLinkInput): CardLinkTarget[] {
  return [
    { id: 'tcgplayer', label: 'TCGplayer', url: tcgplayerUrl(input) },
    { id: 'pricecharting', label: 'PriceCharting', url: priceChartingUrl(input) },
    { id: 'ebay', label: 'eBay', url: ebayUrl(input) },
  ];
}
