import { SetListQuery } from "@clodlog/shared";
import { api } from "./api";

export const getSets = async () => {
    const { data, error } = await api.sets.get({});

    if (error) {
        console.error("Error fetching sets:", error);
        throw error;
    }

    return data;
}

export const getSetsBySeries = async () => {
    const { data, error } = await api.sets.series.get();

    if (error) {
        console.error("Error fetching sets by series:", error);
        throw error;
    }

    return data;
}

export const getSetById = async (id: string) => {
    const { data, error } = await api.sets({ id }).get();

    if (error) throw error;
    return data;
};