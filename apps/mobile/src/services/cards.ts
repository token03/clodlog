import { api } from "./api";

export const getCardsBySetId = async (setId: string) => {
    const { data, error } = await api.cards.get({ 
        query: { setId } 
    });

    if (error) throw error;
    return data;
};

export const getCardDetail = async (id: string) => {
    const { data, error } = await api.cards({ id }).get();

    if (error) throw error;
    return data;
};