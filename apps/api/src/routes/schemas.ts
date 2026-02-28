import { t } from "elysia";

export const legalitySchema = t.Union([
  t.Literal("unlimited"),
  t.Literal("expanded"),
  t.Literal("standard"),
]);

export const viewSchema = t.Union([t.Literal("simple"), t.Literal("detailed")]);

const paginationBaseSchema = t.Object({
  page: t.Numeric({ minimum: 1, default: 1 }),
  pageSize: t.Numeric({ minimum: 1, maximum: 100, default: 30 }),
});

const cardFiltersBaseSchema = t.Object({
  q: t.String(),
  setId: t.String(),
  set_id: t.String(),
  supertype: t.String(),
  subtype: t.String(),
  type: t.String(),
  rarity: t.String(),
  regulationMark: t.String(),
  legality: legalitySchema,
  view: viewSchema,
});

const deckFiltersBaseSchema = t.Object({
  q: t.String(),
  setId: t.String(),
  set_id: t.String(),
  type: t.String(),
});

const setFiltersBaseSchema = t.Object({
  q: t.String(),
  series: t.String(),
  legality: legalitySchema,
});

export const paginationSchema = t.Partial(paginationBaseSchema);
export const cardFiltersSchema = t.Partial(cardFiltersBaseSchema);

export const cardListQuerySchema = t.Intersect([cardFiltersSchema, paginationSchema]);

export const cardSearchQuerySchema = t.Intersect([
  cardFiltersSchema,
  t.Partial(
    t.Object({
      page: t.Numeric({ minimum: 1, default: 1 }),
      pageSize: t.Numeric({ minimum: 1, maximum: 50, default: 20 }),
      limit: t.Numeric({ minimum: 1, maximum: 50 }),
    })
  ),
]);

export const cardDetailQuerySchema = t.Partial(t.Object({ view: viewSchema }));
export const deckListQuerySchema = t.Intersect([t.Partial(deckFiltersBaseSchema), paginationSchema]);
export const setListQuerySchema = t.Intersect([t.Partial(setFiltersBaseSchema), paginationSchema]);

export const idParamsSchema = t.Object({ id: t.String() });

export const notFound = (set: { status?: number | string }, entity: string) => {
  set.status = 404;
  return { message: `${entity} not found` };
};
