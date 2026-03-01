import { useLocalSearchParams } from 'expo-router';
import { CardDetailScreen } from '../../screens/CardDetailScreen';

export default function CardDetailRoute() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const cardId = Array.isArray(id) ? id[0] : id;

  return <CardDetailScreen cardId={cardId ?? 'unknown-card-id'} />;
}
