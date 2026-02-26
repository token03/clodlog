import type { CardSupertype, Legalities } from "./types";

export interface PaginationQuery {
  page?: number;
  pageSize?: number;
}

export interface SetListQuery extends PaginationQuery {
  q?: string;
  series?: string;
  legality?: keyof Legalities;
}

export interface CardListQuery extends PaginationQuery {
  q?: string;
  setId?: string;
  supertype?: CardSupertype;
  subtype?: string;
  type?: string;
  rarity?: string;
  regulationMark?: string;
  legality?: keyof Legalities;
}

export interface DeckListQuery extends PaginationQuery {
  q?: string;
  setId?: string;
  type?: string;
}

export interface ListResponse<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  hasNextPage: boolean;
}

export interface ItemResponse<T> {
  data: T;
}

export const queryKeys = {
  sets: (query?: SetListQuery) => ["sets", query ?? {}] as const,
  set: (id: string) => ["set", id] as const,
  cards: (query?: CardListQuery) => ["cards", query ?? {}] as const,
  card: (id: string) => ["card", id] as const,
  decks: (query?: DeckListQuery) => ["decks", query ?? {}] as const,
  deck: (id: string) => ["deck", id] as const,
};
