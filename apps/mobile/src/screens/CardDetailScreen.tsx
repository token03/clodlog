import { H3, Paragraph, YStack } from 'tamagui';

interface CardDetailScreenProps {
  cardId: string;
}

export function CardDetailScreen({ cardId }: CardDetailScreenProps) {
  return (
    <YStack f={1} ai="center" jc="center" gap="$2" p="$4" bc="$background">
      <H3>Card Detail</H3>
      <Paragraph>{cardId}</Paragraph>
    </YStack>
  );
}
