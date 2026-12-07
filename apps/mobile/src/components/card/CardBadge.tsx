import { memo } from 'react';
import { StyleSheet, Text } from 'react-native';
import { formatPrice } from '../../services/prices';
import { useCardPrimaryCollection } from '../../stores/collectionStore';
import { GlassPanel } from '../../ui/LiquidGlass';
import { colors, fonts, radii } from '../../ui/theme';
import { CollectionIcon } from '../collection/CollectionIcon';

interface CardBadgeProps {
  cardId: string;
  priceCents?: number | null;
  showSaved: boolean;
}

/** Unified bottom-right smoked-glass pill showing the card's first collection icon and price */
export const CardBadge = memo(function CardBadge({
  cardId,
  priceCents,
  showSaved,
}: CardBadgeProps) {
  const visibleBadge = useCardPrimaryCollection(showSaved ? cardId : undefined);
  const priceLabel = formatPrice(priceCents, true);

  if (!visibleBadge && !priceLabel) return null;

  const iconOnly = Boolean(visibleBadge && !priceLabel);

  return (
    <GlassPanel
      radius={radii.pill}
      style={styles.chip}
      contentStyle={[styles.fill, iconOnly && styles.iconOnly]}
    >
      {visibleBadge ? (
        <CollectionIcon name={visibleBadge.icon} color={visibleBadge.color} size={11.5} />
      ) : null}
      {priceLabel ? (
        <Text style={styles.label} numberOfLines={1}>
          {priceLabel}
        </Text>
      ) : null}
    </GlassPanel>
  );
});

const styles = StyleSheet.create({
  chip: {
    position: 'absolute',
    right: 4,
    bottom: 4,
  },
  fill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    backgroundColor: 'rgba(8, 10, 16, 0.56)',
  },
  iconOnly: {
    width: 20,
    height: 20,
    paddingHorizontal: 0,
    paddingVertical: 0,
    justifyContent: 'center',
  },
  label: {
    fontSize: 11,
    lineHeight: 13,
    fontFamily: fonts.semibold,
    color: colors.text,
    includeFontPadding: false,
    textShadowColor: 'rgba(0, 0, 0, 0.35)',
    textShadowOffset: { width: 0, height: 0.5 },
    textShadowRadius: 1.5,
  },
});
