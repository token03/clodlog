import { StyleSheet, Text, View } from 'react-native';
import type { Card } from '@clodlog/shared';
import { colors } from '../../ui/theme';

interface CardInfoProps {
  card: Partial<Card> & Pick<Card, 'id' | 'name' | 'number' | 'supertype'>;
}

export function CardInfo({ card }: CardInfoProps) {
  const metaParts = [
    card.supertype,
    card.hp ? `${card.hp} HP` : null,
    card.rarity,
    `#${card.number}`,
  ].filter(Boolean);

  return (
    <View style={styles.root}>
      <View style={styles.section}>
        <Text style={styles.name}>{card.name}</Text>
        <Text style={styles.meta}>{metaParts.join(' · ')}</Text>
        {card.artist ? <Text style={styles.artist}>{card.artist}</Text> : null}
        {card.flavorText ? <Text style={styles.flavor}>{card.flavorText}</Text> : null}
      </View>

      {card.abilities && card.abilities.length > 0 ? (
        <View style={styles.section}>
          {card.abilities.map((ability) => (
            <View key={ability.name} style={styles.entry}>
              <Text style={styles.entryTitle}>
                {ability.name} <Text style={styles.muted}>· {ability.type}</Text>
              </Text>
              <Text style={styles.entryBody}>{ability.text}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {card.attacks && card.attacks.length > 0 ? (
        <View style={styles.section}>
          {card.attacks.map((attack) => (
            <View key={attack.name} style={styles.entry}>
              <View style={styles.attackHeader}>
                <Text style={styles.entryTitle}>{attack.name}</Text>
                {attack.damage ? <Text style={styles.damage}>{attack.damage}</Text> : null}
              </View>
              {attack.text ? <Text style={styles.entryBody}>{attack.text}</Text> : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    marginTop: 8,
  },
  section: {
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
    gap: 8,
  },
  name: {
    fontSize: 21,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.text,
  },
  meta: {
    fontSize: 13,
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  artist: {
    fontSize: 12,
    color: colors.textMuted,
  },
  flavor: {
    fontSize: 13,
    fontStyle: 'italic',
    color: colors.textSecondary,
    lineHeight: 19,
    marginTop: 2,
  },
  entry: {
    gap: 4,
  },
  attackHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  entryTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  muted: {
    fontSize: 12,
    fontWeight: '400',
    color: colors.textMuted,
  },
  damage: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  entryBody: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 19,
  },
});
