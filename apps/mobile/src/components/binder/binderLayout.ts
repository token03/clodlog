export interface BinderCard {
  id: string;
  imageUri: string;
}

export type BinderPocket = BinderCard | null;

export const POCKETS_PER_ROW = 3;
export const POCKET_GAP = 6;
export const PAGE_PADDING = 10;
export const SPINE_WIDTH = 22;
export const CARD_ASPECT = 733 / 1024;
export const TRACK_SPACE = 24;
export const RIM = 1;
export const PAGE_RADIUS = 16;
export const POCKET_RADIUS = 6;
export const RING_HEIGHTS = [0.18, 0.5, 0.82] as const;

const POCKETS_PER_PAGE = POCKETS_PER_ROW * POCKETS_PER_ROW;
const PAGE_GUTTER = 16;

export interface PageMetrics {
  pocketWidth: number;
  pocketHeight: number;
  pageWidth: number;
  pageHeight: number;
}

/** Fills pages of nine pockets in order; an empty binder still has one page */
export function paginate(cards: BinderCard[]): BinderPocket[][] {
  const pageCount = Math.max(1, Math.ceil(cards.length / POCKETS_PER_PAGE));
  return Array.from({ length: pageCount }, (_, page) =>
    Array.from(
      { length: POCKETS_PER_PAGE },
      (_, slot) => cards[page * POCKETS_PER_PAGE + slot] ?? null
    )
  );
}

/** Largest page that fits the available space while keeping card proportions */
export function measurePage(width: number, height: number): PageMetrics {
  const frameX = SPINE_WIDTH + PAGE_PADDING * 2 + RIM * 2 + POCKET_GAP * 2;
  const frameY = PAGE_PADDING * 2 + RIM * 2 + POCKET_GAP * 2;
  const byWidth = (width - PAGE_GUTTER * 2 - frameX) / POCKETS_PER_ROW;
  const byHeight = ((height - TRACK_SPACE - frameY) / POCKETS_PER_ROW) * CARD_ASPECT;
  const pocketWidth = Math.floor(Math.min(byWidth, byHeight));
  const pocketHeight = Math.round(pocketWidth / CARD_ASPECT);
  return {
    pocketWidth,
    pocketHeight,
    pageWidth: frameX + pocketWidth * POCKETS_PER_ROW,
    pageHeight: frameY + pocketHeight * POCKETS_PER_ROW,
  };
}

export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Pocket position inside its page, shared by the drawn page and the touch overlay */
export function pocketFrame(slot: number, metrics: PageMetrics): Frame {
  const column = slot % POCKETS_PER_ROW;
  const row = Math.floor(slot / POCKETS_PER_ROW);
  return {
    x: RIM + SPINE_WIDTH + PAGE_PADDING + column * (metrics.pocketWidth + POCKET_GAP),
    y: RIM + PAGE_PADDING + row * (metrics.pocketHeight + POCKET_GAP),
    width: metrics.pocketWidth,
    height: metrics.pocketHeight,
  };
}
