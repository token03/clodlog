export interface CardLinkTarget {
  id: 'tcgplayer' | 'pricecharting' | 'ebay';
  label: string;
  url: string;
}

export interface CardLinkInput {
  name: string;
  number: string;
  setName?: string | null;
  tcgplayerProductId?: number | null;
  market?: 'en' | 'jp';
}

export function buildCardExternalLinks({
  name,
  number,
  setName,
  tcgplayerProductId,
  market = 'en',
}: CardLinkInput): CardLinkTarget[] {
  const isJp = market === 'jp';
  const baseQuery = [isJp ? 'Japanese' : null, name, number, setName].filter(Boolean).join(' ');

  const tcgplayerUrl =
    tcgplayerProductId && tcgplayerProductId > 0
      ? `https://www.tcgplayer.com/product/${tcgplayerProductId}`
      : `https://www.tcgplayer.com/search/${isJp ? 'pokemon-japan' : 'pokemon'}/product?productLineName=${isJp ? 'pokemon-japan' : 'pokemon'}&q=${encodeURIComponent(baseQuery)}&view=grid`;

  const priceChartingUrl = `https://www.pricecharting.com/search-products?q=${encodeURIComponent(baseQuery)}&type=prices`;

  const ebayQuery = ['Pokemon', isJp ? 'Japanese' : null, name, number, setName]
    .filter(Boolean)
    .join(' ');
  const ebayUrl = `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(ebayQuery)}`;

  return [
    { id: 'tcgplayer', label: 'TCGplayer', url: tcgplayerUrl },
    { id: 'pricecharting', label: 'PriceCharting', url: priceChartingUrl },
    { id: 'ebay', label: 'eBay', url: ebayUrl },
  ];
}
