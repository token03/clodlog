import { t } from "elysia";

export const legalitySchema = t.Union([
  t.Literal("unlimited"),
  t.Literal("expanded"),
  t.Literal("standard"),
]);

export const viewSchema = t.Union([t.Literal("simple"), t.Literal("detailed")]);

export const paginationSchema = {
  page: t.Optional(t.Numeric({ minimum: 1, default: 1 })),
  pageSize: t.Optional(t.Numeric({ minimum: 1, maximum: 100, default: 30 })),
};

export const cardFilters = {
  q: t.Optional(t.String()),
  setId: t.Optional(t.String()),
  set_id: t.Optional(t.String()),
  supertype: t.Optional(t.String()),
  subtype: t.Optional(t.String()),
  type: t.Optional(t.String()),
  rarity: t.Optional(t.String()),
  regulationMark: t.Optional(t.String()),
  legality: t.Optional(legalitySchema),
  view: t.Optional(viewSchema),
};

export const idParamsSchema = t.Object({ id: t.String() });

export const notFound = (set: { status?: number | string }, entity: string) => {
  set.status = 404;
  return { message: `${entity} not found` };
};
