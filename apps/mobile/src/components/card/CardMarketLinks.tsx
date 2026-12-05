import { useMemo } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import {
  buildCardExternalLinks,
  type CardLinkInput,
  type CardLinkTarget,
} from '../../services/links';
import { EbayLogo, PriceChartingLogo, TcgplayerLogo } from '../../ui/BrandLogos';

function renderBrandLogo(id: CardLinkTarget['id']) {
  switch (id) {
    case 'tcgplayer':
      return <TcgplayerLogo height={13} />;
    case 'pricecharting':
      return <PriceChartingLogo height={16} />;
    case 'ebay':
      return <EbayLogo height={13} />;
  }
}

export function CardMarketLinks({
  name,
  number,
  setName,
  tcgplayerProductId,
  market = 'en',
}: CardLinkInput) {
  const links = useMemo(
    () => buildCardExternalLinks({ name, number, setName, tcgplayerProductId, market }),
    [name, number, setName, tcgplayerProductId, market]
  );

  const handleOpen = (url: string) => {
    Linking.openURL(url).catch((err) => {
      console.warn('Failed to open external link:', url, err);
    });
  };

  return (
    <View style={styles.row}>
      {links.map((link) => (
        <Pressable
          key={link.id}
          onPress={() => handleOpen(link.url)}
          hitSlop={4}
          accessibilityRole="link"
          accessibilityLabel={`Open on ${link.label}`}
          style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]}
        >
          {renderBrandLogo(link.id)}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  btn: {
    width: 38,
    height: 32,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPressed: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    opacity: 0.8,
  },
});
