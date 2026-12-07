import { StyleSheet, Text, View } from 'react-native';
import type { Card } from '@clodlog/shared';
import { colors, fonts } from '../../ui/theme';

interface CardInfoProps {
  card: Partial<Card>;
}

function isPlayReminderRule(text: string): boolean {
  return /^(You may (play|attach) |This card stays in play )/i.test(text.trim());
}

export function CardInfo({ card }: CardInfoProps) {
  const hasAncientTrait = Boolean(card.ancientTrait);
  const hasAbilities = Boolean(card.abilities && card.abilities.length > 0);
  const hasAttacks = Boolean(card.attacks && card.attacks.length > 0);
  const hasRules = Boolean(card.rules && card.rules.length > 0);
  const hasFlavor = Boolean(card.flavorText);

  if (!hasAncientTrait && !hasAbilities && !hasAttacks && !hasRules && !hasFlavor) {
    return null;
  }

  const isNonPokemon = card.supertype && card.supertype !== 'Pokémon';
  const trainerLabel =
    isNonPokemon && card.subtypes && card.subtypes.length > 0
      ? card.subtypes.join(' · ')
      : isNonPokemon
        ? card.supertype
        : null;

  return (
    <View style={styles.root}>
      {isNonPokemon && hasRules ? (
        <View style={styles.section}>
          {trainerLabel ? <Text style={styles.entryTitle}>{trainerLabel}</Text> : null}
          {card.rules!.map((rule, idx) => (
            <Text
              key={`rule-${idx}`}
              style={isPlayReminderRule(rule) ? styles.ruleNote : styles.entryBody}
            >
              {rule}
            </Text>
          ))}
        </View>
      ) : null}

      {hasAncientTrait ? (
        <View style={styles.section}>
          <View style={styles.entry}>
            <Text style={styles.entryTitle}>
              {card.ancientTrait!.name} <Text style={styles.muted}>· Ancient Trait</Text>
            </Text>
            <Text style={styles.entryBody}>{card.ancientTrait!.text}</Text>
          </View>
        </View>
      ) : null}

      {hasAbilities ? (
        <View style={styles.section}>
          {card.abilities!.map((ability) => (
            <View key={ability.name} style={styles.entry}>
              <Text style={styles.entryTitle}>
                {ability.name} <Text style={styles.muted}>· {ability.type}</Text>
              </Text>
              <Text style={styles.entryBody}>{ability.text}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {hasAttacks ? (
        <View style={styles.section}>
          {card.attacks!.map((attack) => (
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

      {!isNonPokemon && hasRules ? (
        <View style={styles.section}>
          {card.rules!.map((rule, idx) => (
            <Text key={`rule-${idx}`} style={styles.ruleNote}>
              {rule}
            </Text>
          ))}
        </View>
      ) : null}

      {hasFlavor ? (
        <View style={styles.section}>
          <Text style={styles.flavor}>{card.flavorText}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {},
  section: {
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
    gap: 8,
  },
  flavor: {
    fontFamily: fonts.regular,
    fontSize: 13,
    fontStyle: 'italic',
    color: colors.textSecondary,
    lineHeight: 19,
  },
  ruleNote: {
    fontFamily: fonts.regular,
    fontSize: 12,
    color: colors.textMuted,
    lineHeight: 18,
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
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  muted: {
    fontSize: 12,
    fontFamily: fonts.regular,
    color: colors.textMuted,
  },
  damage: {
    fontSize: 15,
    fontFamily: fonts.bold,
    color: colors.text,
  },
  entryBody: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 19,
  },
});
