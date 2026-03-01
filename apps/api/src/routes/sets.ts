import { Elysia } from "elysia";
import type { PokemonDataStore } from "../data-store";
import { idParamsSchema, notFound } from "./schemas";

type NotFoundContext = Parameters<typeof notFound>[0];

export const createSetsRoutes = (dataStore: PokemonDataStore) => {
  const listSets = () => {
    return { data: dataStore.listSets() };
  }

  const listSetsBySeries = () => {
    return { data: Object.fromEntries(dataStore.setsBySeries.entries()) };
  }

  const getSet = ({ params, set }: { params: { id: string }; set: NotFoundContext }) => {
    const record = dataStore.getSet(params.id);
    return record ? { data: record } : notFound(set, "Set");
  };

  return new Elysia({ prefix: "/sets" })
    .get("/", listSets, {})
    .get("/series", listSetsBySeries, {})
    .get("/:id", getSet, { params: idParamsSchema });
};
