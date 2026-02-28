import { Elysia } from "elysia";
import type { PokemonDataStore } from "../data-store";
import { idParamsSchema, notFound, setListQuerySchema } from "./schemas";

type NotFoundContext = Parameters<typeof notFound>[0];
type SetListQuery = Parameters<PokemonDataStore["listSets"]>[0];

export const createSetsRoutes = (dataStore: PokemonDataStore) => {
  const listSets = ({ query }: { query: SetListQuery }) => dataStore.listSets(query);

  const getSet = ({ params, set }: { params: { id: string }; set: NotFoundContext }) => {
    const record = dataStore.getSet(params.id);
    return record ? { data: record } : notFound(set, "Set");
  };

  return new Elysia({ prefix: "/sets" })
    .get("/", listSets, { query: setListQuerySchema })
    .get("/:id", getSet, { params: idParamsSchema });
};
