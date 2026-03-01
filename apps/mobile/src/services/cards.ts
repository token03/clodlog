import { api } from "./api";

export const searchCards = async (query: { q: string; view?: 'simple' | 'detailed' }) => {
    const { data, error } = await api.cards.search.get({ query });

    if (error) throw error;
    return data;
};

export const getCardDetail = async (id: string, view: 'simple' | 'detailed' = 'simple') => {
    const { data, error } = await api.cards({ id }).get({
        query: { view }
    });

    if (error) throw error;
    return data;
};