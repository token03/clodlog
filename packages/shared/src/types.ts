export type LegalityStatus = "Legal" | "Banned";

export interface Legalities {
  unlimited: LegalityStatus;
  expanded?: LegalityStatus;
  standard?: LegalityStatus;
}

export interface CardSet {
  id: string;
  name: string;
  series: string;
  printedTotal: number;
  total: number;
  legalities: Legalities;
  ptcgoCode?: string;
  releaseDate: string;
  updatedAt: string;
  images: {
    symbol: string;
    logo: string;
  };
}

export type CardSupertype = "Pokémon" | "Trainer" | "Energy";

export interface CardImage {
  small: string;
  large: string;
}

export interface CardAssetVariant {
  variant: string;
  foilType: string | null;
  foilMask: string | null;
  front: string;
  thumb: string;
  foil: string | null;
  etch: string | null;
}

export interface Attack {
  name: string;
  cost: string[];
  convertedEnergyCost: number;
  text: string;
  damage?: string;
}

export interface Ability {
  type: string;
  name: string;
  text: string;
}

export interface WeaknessOrResistance {
  type: string;
  value: string;
}

export interface AncientTrait {
  name: string;
  text: string;
}

export interface Card {
  id: string;
  name: string;
  supertype: CardSupertype;
  number: string;
  legalities: Legalities;
  images: CardImage;

  subtypes?: string[];
  rarity?: string;
  artist?: string;
  hp?: string;
  attacks?: Attack[];
  types?: string[];
  weaknesses?: WeaknessOrResistance[];
  resistances?: WeaknessOrResistance[];
  retreatCost?: string[];
  convertedRetreatCost?: number;
  flavorText?: string;
  regulationMark?: string;
  evolvesFrom?: string;
  evolvesTo?: string[];
  rules?: string[];
  abilities?: Ability[];
  level?: string;
  ancientTrait?: AncientTrait;
  nationalPokedexNumbers?: number[];
  variants?: CardAssetVariant[];
}

export interface DeckCard {
  id: string;
  name: string;
  count: number;
  rarity?: string;
}

export interface Deck {
  id: string;
  name: string;
  types: string[];
  cards: DeckCard[];
}
