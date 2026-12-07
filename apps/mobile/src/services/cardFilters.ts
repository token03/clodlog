import { getRarityRank } from './rarity';
import { normalizeText } from './text';

/** The filterable facts of one card, decoded from its search index row */
export interface CardFacets {
  kind: 'P' | 'T' | 'E';
  subtypes: readonly string[];
  /** Energy type codes, see {@link ENERGY_TYPES} */
  types: string;
  hp: number;
  weaknesses: string;
  resistances: string;
  /** -1 when the card has no retreat cost */
  retreat: number;
  regulationMark: string;
  legal: number;
  has: number;
  rarity: string;
  series: string;
  numbering: Numbering;
  setId: string;
  setName: string;
  setCode: string;
}

export type FacetKey =
  | 'kind'
  | 'type'
  | 'stage'
  | 'mechanic'
  | 'trainer'
  | 'energy'
  | 'hp'
  | 'retreat'
  | 'weakness'
  | 'resistance'
  | 'has'
  | 'rarity'
  | 'format'
  | 'mark'
  | 'series'
  | 'set'
  | 'numbering';

/** Values picked per facet: a card must match one value of every facet that has any */
export type CardFilters = Readonly<Partial<Record<FacetKey, readonly string[]>>>;

export const NO_FILTERS: CardFilters = {};

export interface FilterOption {
  value: string;
  label: string;
  color?: string;
  /** Series a set belongs to, for narrowing the set list to picked series */
  group?: string;
  /** Normalized words a typed set search matches against */
  keywords?: string;
}

export const ENERGY_TYPES: readonly FilterOption[] = [
  { value: 'G', label: 'Grass', color: '#78C850' },
  { value: 'R', label: 'Fire', color: '#F5793A' },
  { value: 'W', label: 'Water', color: '#4FA8F0' },
  { value: 'L', label: 'Lightning', color: '#F6CE3C' },
  { value: 'P', label: 'Psychic', color: '#B97FE0' },
  { value: 'F', label: 'Fighting', color: '#C9773E' },
  { value: 'D', label: 'Darkness', color: '#4E6E88' },
  { value: 'M', label: 'Metal', color: '#A3ADBA' },
  { value: 'Y', label: 'Fairy', color: '#EE8FC2' },
  { value: 'N', label: 'Dragon', color: '#C2A33A' },
  { value: 'C', label: 'Colorless', color: '#E4DFD3' },
];

/** Bits of {@link CardFacets.legal}, matching apps/pipeline/build_search_index.py */
export const LEGAL_BITS: Record<string, number> = { standard: 1, expanded: 2 };
/** Bits of {@link CardFacets.has}, matching apps/pipeline/build_search_index.py */
export const HAS_BITS: Record<string, number> = {
  ability: 1,
  ruleBox: 2,
  ancientTrait: 4,
  flavor: 8,
};

export type Numbering = 'main' | 'secret' | 'subset';

/**
 * Where a card sits in its set's numbering: past the printed total for secret rares, or in a
 * lettered subset such as Trainer Gallery (TG05) or Galarian Gallery (GG12)
 */
export function numberingOf(number: string, printedTotal: number): Numbering {
  if (/^[a-z]+\d/i.test(number)) return 'subset';
  const leading = Number.parseInt(number, 10);
  return printedTotal > 0 && leading > printedTotal ? 'secret' : 'main';
}

function hpInBucket(hp: number, bucket: string): boolean {
  const [min, max] = bucket.split('-').map(Number);
  return hp >= min! && (max === undefined || hp <= max);
}

const MATCHERS: Record<FacetKey, (card: CardFacets, value: string) => boolean> = {
  kind: (card, value) => card.kind === value,
  type: (card, value) => card.types.includes(value),
  stage: (card, value) => card.kind === 'P' && card.subtypes.includes(value),
  mechanic: (card, value) => card.subtypes.includes(value),
  trainer: (card, value) => card.kind === 'T' && card.subtypes.includes(value),
  energy: (card, value) => card.kind === 'E' && card.subtypes.includes(value),
  hp: (card, value) => card.hp > 0 && hpInBucket(card.hp, value),
  retreat: (card, value) => (value === '4' ? card.retreat >= 4 : card.retreat === Number(value)),
  weakness: (card, value) => card.weaknesses.includes(value),
  resistance: (card, value) => card.resistances.includes(value),
  has: (card, value) => (card.has & HAS_BITS[value]!) !== 0,
  rarity: (card, value) => card.rarity === value,
  format: (card, value) => (card.legal & LEGAL_BITS[value]!) !== 0,
  mark: (card, value) => card.regulationMark === value,
  series: (card, value) => card.series === value,
  set: (card, value) => card.setId === value,
  numbering: (card, value) => card.numbering === value,
};

export function activeFilterCount(filters: CardFilters): number {
  return Object.values(filters).reduce((sum, values) => sum + values.length, 0);
}

export function matchesFilters(card: CardFacets, filters: CardFilters): boolean {
  for (const key of Object.keys(filters) as FacetKey[]) {
    const values = filters[key]!;
    if (values.length > 0 && !values.some((value) => MATCHERS[key](card, value))) return false;
  }
  return true;
}

export function toggleFilter(filters: CardFilters, key: FacetKey, value: string): CardFilters {
  const current = filters[key] ?? [];
  const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
  const { [key]: _removed, ...rest } = filters;
  return next.length > 0 ? { ...rest, [key]: next } : rest;
}

export interface FilterSection {
  key: FacetKey;
  title: string;
  options: readonly FilterOption[];
  /** Kinds of card the section narrows; hidden once a kind it doesn't apply to is picked */
  appliesTo: readonly CardFacets['kind'][];
}

const ALL_KINDS = ['P', 'T', 'E'] as const;

function labelled(values: readonly string[], labels: Record<string, string> = {}): FilterOption[] {
  return values.map((value) => ({ value, label: labels[value] ?? value }));
}

/** Sections whose options come from the cards themselves, so new rarities and series appear on their own */
export function buildFilterSections(cards: readonly CardFacets[]): FilterSection[] {
  const rarities = new Set<string>();
  const series = new Set<string>();
  const marks = new Set<string>();
  const sets = new Map<string, FilterOption>();
  for (const card of cards) {
    if (!sets.has(card.setId)) {
      sets.set(card.setId, {
        value: card.setId,
        label: card.setName,
        group: card.series,
        keywords: normalizeText(`${card.setName} ${card.setCode} ${card.setId}`),
      });
    }
    if (card.rarity) rarities.add(card.rarity);
    if (card.series) series.add(card.series);
    if (card.regulationMark) marks.add(card.regulationMark);
  }

  return [
    {
      key: 'kind',
      title: 'Card',
      options: labelled(['P', 'T', 'E'], { P: 'Pokémon', T: 'Trainer', E: 'Energy' }),
      appliesTo: ALL_KINDS,
    },
    {
      key: 'series',
      title: 'Series',
      options: labelled([...series].reverse()),
      appliesTo: ALL_KINDS,
    },
    { key: 'set', title: 'Set', options: [...sets.values()].reverse(), appliesTo: ALL_KINDS },
    { key: 'type', title: 'Type', options: ENERGY_TYPES, appliesTo: ['P', 'E'] },
    {
      key: 'stage',
      title: 'Stage',
      options: labelled(
        [
          'Basic',
          'Stage 1',
          'Stage 2',
          'MEGA',
          'VMAX',
          'VSTAR',
          'BREAK',
          'Level-Up',
          'V-UNION',
          'LEGEND',
          'Restored',
          'Baby',
        ],
        { MEGA: 'Mega' }
      ),
      appliesTo: ['P'],
    },
    {
      key: 'numbering',
      title: 'Numbering',
      options: labelled(['main', 'secret', 'subset'], {
        main: 'Main set',
        secret: 'Secret',
        subset: 'Gallery & subsets',
      }),
      appliesTo: ALL_KINDS,
    },
    {
      key: 'mechanic',
      title: 'Is',
      options: labelled([
        'ex',
        'V',
        'GX',
        'EX',
        'Tera',
        'TAG TEAM',
        'Radiant',
        'ACE SPEC',
        'Prism Star',
        'Rapid Strike',
        'Single Strike',
        'Fusion Strike',
        'Ancient',
        'Future',
        'Ultra Beast',
        'Team Plasma',
        'Prime',
        'Star',
        'SP',
      ]),
      appliesTo: ALL_KINDS,
    },
    {
      key: 'trainer',
      title: 'Trainer',
      options: labelled(['Supporter', 'Item', 'Pokémon Tool', 'Stadium', 'Technical Machine']),
      appliesTo: ['T'],
    },
    { key: 'energy', title: 'Energy', options: labelled(['Basic', 'Special']), appliesTo: ['E'] },
    {
      key: 'hp',
      title: 'HP',
      options: labelled(['0-60', '70-100', '110-150', '160-200', '210-250', '260'], {
        '0-60': '≤ 60',
        '70-100': '70–100',
        '110-150': '110–150',
        '160-200': '160–200',
        '210-250': '210–250',
        '260': '260+',
      }),
      appliesTo: ['P'],
    },
    {
      key: 'retreat',
      title: 'Retreat',
      options: labelled(['0', '1', '2', '3', '4'], { '4': '4+' }),
      appliesTo: ['P'],
    },
    { key: 'weakness', title: 'Weakness', options: ENERGY_TYPES, appliesTo: ['P'] },
    { key: 'resistance', title: 'Resistance', options: ENERGY_TYPES, appliesTo: ['P'] },
    {
      key: 'has',
      title: 'Has',
      options: labelled(['ability', 'ruleBox', 'ancientTrait', 'flavor'], {
        ability: 'Ability',
        ruleBox: 'Rule box',
        ancientTrait: 'Ancient Trait',
        flavor: 'Flavor text',
      }),
      appliesTo: ['P'],
    },
    {
      key: 'rarity',
      title: 'Rarity',
      options: labelled([...rarities].sort((a, b) => getRarityRank(b) - getRarityRank(a))),
      appliesTo: ALL_KINDS,
    },
    {
      key: 'format',
      title: 'Format',
      options: labelled(['standard', 'expanded'], { standard: 'Standard', expanded: 'Expanded' }),
      appliesTo: ALL_KINDS,
    },
    {
      key: 'mark',
      title: 'Regulation mark',
      options: labelled([...marks].sort().reverse()),
      appliesTo: ALL_KINDS,
    },
  ];
}

/** Whether a section narrows any of the picked kinds of card; every section does before a pick */
export function sectionApplies(section: FilterSection, filters: CardFilters): boolean {
  const kinds = filters.kind ?? [];
  return (
    kinds.length === 0 ||
    section.key === 'kind' ||
    section.appliesTo.some((kind) => kinds.includes(kind))
  );
}

/** Drops picks in sections the picked kinds no longer reach, so a hidden filter never empties results */
export function withoutHiddenFilters(
  filters: CardFilters,
  sections: readonly FilterSection[]
): CardFilters {
  const kept: Partial<Record<FacetKey, readonly string[]>> = {};
  for (const section of sections) {
    const values = filters[section.key];
    if (values && sectionApplies(section, filters)) kept[section.key] = values;
  }
  return kept;
}

/** The option a picked value stands for, for labelling it outside the filter sheet */
export function findFilterOption(
  sections: readonly FilterSection[],
  key: FacetKey,
  value: string
): FilterOption | undefined {
  return sections.find((section) => section.key === key)?.options.find((o) => o.value === value);
}
