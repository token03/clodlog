import { memo } from 'react';
import { StyleSheet, Text } from 'react-native';
import { formatPrice } from '../../services/prices';
import { GlassPanel } from '../../ui/LiquidGlass';
import { colors, radii } from '../../ui/theme';

/** Translucent glass chip pinned to a card's bottom-right corner */
export const PriceTag = memo(function PriceTag({ cents }: { cents: number | null | undefined }) {
  const label = formatPrice(cents, true);
  if (!label) return null;

  return (
    <GlassPanel radius={radii.pill} style={styles.chip} contentStyle={styles.fill}>
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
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
    paddingHorizontal: 6,
    paddingVertical: 2,
    backgroundColor: 'rgba(8, 10, 16, 0.34)',
  },
  label: {
    fontSize: 11,
    lineHeight: 13,
    fontWeight: '600',
    color: colors.text,
    includeFontPadding: false,
    textShadowColor: 'rgba(0, 0, 0, 0.3)',
    textShadowOffset: { width: 0, height: 0.5 },
    textShadowRadius: 1.5,
  },
});
