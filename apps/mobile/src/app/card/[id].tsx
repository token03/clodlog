import { useLocalSearchParams } from 'expo-router';
import { CardDetailScreen } from '../../screens/CardDetailScreen';

export default function CardDetailRoute() {
  const { id, thumb } = useLocalSearchParams<{
    id?: string | string[];
    thumb?: string | string[];
  }>();
  const cardId = Array.isArray(id) ? id[0] : id;
  const previewUri = Array.isArray(thumb) ? thumb[0] : thumb;

  return <CardDetailScreen cardId={cardId ?? 'unknown-card-id'} previewUri={previewUri} />;
}
