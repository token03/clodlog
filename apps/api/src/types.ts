import type { Card, CardListQuery, Deck, DeckListQuery } from "@clodlog/shared";

export type CardView = "simple" | "detailed";

export interface CardQuery extends Omit<CardListQuery, "supertype"> {
  supertype?: string;
  set_id?: string;
  setId?: string;
  view?: CardView;
}

export interface CardSearchQuery extends CardQuery {
  limit?: number;
}

export interface DeckQuery extends DeckListQuery {
  set_id?: string;
  setId?: string;
}

export interface CardRecord extends Card {
  setId: string;
  searchName: string;
}

export interface DeckRecord extends Deck {
  setId: string;
  searchName: string;
}

export type CardSummary = Pick<
  Card,
  | "id"
  | "name"
  | "number"
  | "supertype"
  | "subtypes"
  | "types"
  | "rarity"
  | "regulationMark"
  | "images"
> & {
  setId: string;
};

export interface CardSearchDocument {
  id: string;
  name: string;
  number: string;
  setId: string;
  setName: string;
}