export type HoloPresetId =
  | 'standard'
  | 'sv_holo'
  | 'reverse'
  | 'cosmos'
  | 'sun_pillar'
  | 'sv_ultra'
  | 'radiant'
  | 'rainbow_etched'
  | 'ace_foil'
  | 'gold_scodix';

const PRESET_INDEX: Record<HoloPresetId, number> = {
  standard: 0,
  sv_holo: 1,
  reverse: 2,
  cosmos: 3,
  sun_pillar: 4,
  sv_ultra: 5,
  radiant: 6,
  rainbow_etched: 7,
  ace_foil: 8,
  gold_scodix: 9,
};

export function getHoloPresetIndex(id: HoloPresetId): number {
  return PRESET_INDEX[id];
}

export interface CardGlowTheme {
  rgb: readonly [number, number, number];
}

const TYPE_GLOW_MAP: Record<string, CardGlowTheme> = {
  fire: { rgb: [0.98, 0.44, 0.26] },
  water: { rgb: [0.22, 0.74, 0.97] },
  grass: { rgb: [0.29, 0.87, 0.5] },
  lightning: { rgb: [0.98, 0.8, 0.08] },
  psychic: { rgb: [0.75, 0.52, 0.99] },
  fighting: { rgb: [0.88, 0.48, 0.22] },
  darkness: { rgb: [0.39, 0.4, 0.95] },
  metal: { rgb: [0.58, 0.64, 0.72] },
  dragon: { rgb: [0.92, 0.7, 0.03] },
  fairy: { rgb: [0.96, 0.45, 0.71] },
  colorless: { rgb: [0.8, 0.84, 0.88] },
  ace: { rgb: [0.96, 0.25, 0.62] },
  gold: { rgb: [0.96, 0.77, 0.32] },
};

const DEFAULT_GLOW: CardGlowTheme = { rgb: [0.49, 0.83, 0.99] };

export function resolveCardGlow(meta: {
  types?: string[];
  preset?: HoloPresetId;
}): CardGlowTheme {
  if (meta.preset === 'ace_foil') return TYPE_GLOW_MAP.ace!;
  if (meta.preset === 'gold_scodix') return TYPE_GLOW_MAP.gold!;
  const primary = meta.types?.[0]?.toLowerCase();
  if (primary && TYPE_GLOW_MAP[primary]) {
    return TYPE_GLOW_MAP[primary]!;
  }
  return DEFAULT_GLOW;
}

export interface FoilMetadata {
  foilType?: string | null;
  foilMask?: string | null;
  variant?: string | null;
  rarity?: string | null;
  subtypes?: string[];
  supertype?: string | null;
  setId?: string | null;
  series?: string | null;
  hasFoilMap?: boolean;
  hasEtchMap?: boolean;
}

function isModernSvOrMegaEra(setId: string, series: string): boolean {
  if (series.includes('scarlet') || series.includes('violet') || series.includes('mega')) {
    return true;
  }
  return /^(sv|rsv|zsv|me)\d|^sv[a-z]|^me[a-z]/i.test(setId);
}

function isClassicCosmosEra(setId: string, series: string): boolean {
  if (
    series.includes('base') ||
    series.includes('gym') ||
    series.includes('neo') ||
    series.includes('e-card') ||
    series.includes('ex') ||
    series.includes('diamond') ||
    series.includes('platinum') ||
    series.includes('heartgold') ||
    series.includes('black & white') ||
    series.includes('xy') ||
    series.includes('sun & moon') ||
    series.includes('sword & shield')
  ) {
    return true;
  }
  return /^(base|gym|neo|ecard|ex|dp|pl|hgss|col|bw|xy|sm|swsh|cel|det|pgo)/i.test(setId);
}

export function resolveHoloPreset(meta: FoilMetadata): HoloPresetId {
  const foilType = (meta.foilType ?? '').toUpperCase();
  const foilMask = (meta.foilMask ?? '').toUpperCase();
  const variant = (meta.variant ?? '').toLowerCase();
  const rarity = (meta.rarity ?? '').toLowerCase().trim();
  const subtypes = (meta.subtypes ?? []).map((s) => s.toLowerCase());
  const setId = (meta.setId ?? '').toLowerCase();
  const series = (meta.series ?? '').toLowerCase();

  // Tier 1: Exact Malie TCGL foil metadata (SV & Mega eras)
  if (foilType === 'ACE_FOIL') return 'ace_foil';
  if (foilType === 'SV_ULTRA_SCODIX' || foilType === 'ULTRA_GOLD_RAINBOW') return 'gold_scodix';
  if (foilType === 'RGB') return 'rainbow_etched';
  if (foilType === 'RAINBOW') {
    return foilMask === 'ETCHED' ? 'rainbow_etched' : 'sun_pillar';
  }
  if (foilType === 'SV_ULTRA') {
    if (rarity.includes('hyper')) return 'gold_scodix';
    return 'sv_ultra';
  }
  if (foilType === 'SUN_PILLAR') {
    if (foilMask === 'ETCHED') return 'sv_ultra';
    return 'sun_pillar';
  }
  if (foilType === 'FLAT_SILVER' || foilMask === 'REVERSE') return 'reverse';
  if (foilType === 'SV_HOLO' || foilType === 'PIKACHU') return 'sv_holo';

  // Variant code fallback (Poké Ball / Master Ball / Reverse)
  if (variant === 'mph' || variant === 'sph') return 'rainbow_etched';
  if (variant === 'ph') return 'reverse';

  // Tier 2: Universal metadata rules covering all 45 pokemon-tcg-data rarities & eras
  if (rarity.includes('ace spec') || rarity === 'rare ace' || subtypes.includes('ace spec')) {
    return 'ace_foil';
  }

  if (rarity.includes('radiant') || subtypes.includes('radiant')) {
    return 'radiant';
  }

  if (rarity.includes('rainbow') || rarity.includes('amazing rare')) {
    return 'rainbow_etched';
  }

  if (
    rarity.includes('hyper rare') ||
    rarity.includes('mega hyper') ||
    rarity.includes('rare secret') ||
    rarity.includes('gold') ||
    rarity.includes('black white rare')
  ) {
    return 'gold_scodix';
  }

  if (
    rarity.includes('special illustration') ||
    rarity.includes('mega_attack') ||
    rarity.includes('shiny ultra') ||
    rarity.includes('rare shiny gx') ||
    rarity.includes('rare ultra') ||
    rarity === 'ultra rare' ||
    rarity.includes('vmax') ||
    rarity.includes('vstar') ||
    rarity.includes('futuristic') ||
    subtypes.includes('vmax') ||
    subtypes.includes('vstar')
  ) {
    return 'sv_ultra';
  }

  if (
    rarity.includes('illustration rare') ||
    rarity.includes('double rare') ||
    rarity.includes('trainer gallery') ||
    rarity.includes('rare holo v') ||
    rarity.includes('holo rare v') ||
    rarity.includes('rare holo gx') ||
    rarity.includes('rare holo ex') ||
    rarity.includes('rare break') ||
    rarity.includes('rare prism') ||
    rarity.includes('shiny rare') ||
    rarity.includes('rare shiny') ||
    rarity === 'legend' ||
    subtypes.includes('v') ||
    subtypes.includes('gx') ||
    subtypes.includes('ex') ||
    subtypes.includes('tera')
  ) {
    return meta.hasEtchMap ? 'sv_ultra' : 'sun_pillar';
  }

  if (
    rarity.includes('rare holo') ||
    rarity.includes('rare prime') ||
    rarity.includes('rare shining') ||
    rarity.includes('classic collection') ||
    rarity.includes('pikachu rare') ||
    rarity === 'promo'
  ) {
    return isClassicCosmosEra(setId, series) ? 'cosmos' : 'sv_holo';
  }

  // Scarlet & Violet and Mega sets make standard "Rare" guaranteed holo
  if (rarity === 'rare' && isModernSvOrMegaEra(setId, series)) {
    return 'sv_holo';
  }

  // Texture-presence tiebreaker when legacy metadata omits rarity
  if (meta.hasEtchMap) return 'sv_ultra';
  if (meta.hasFoilMap) return isClassicCosmosEra(setId, series) ? 'cosmos' : 'sv_holo';

  return 'standard';
}
