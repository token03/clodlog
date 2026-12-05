import { memo } from 'react';
import { StyleSheet } from 'react-native';
import { useCardMark } from '../../stores/collectionStore';
import { GlassPanel } from '../../ui/LiquidGlass';
import { radii } from '../../ui/theme';
import { KindIcon } from './KindIcon';

/** Corner glass dot marking a card already owned or wanted */
export const SavedBadge = memo(function SavedBadge({ cardId }: { cardId: string }) {
  const mark = useCardMark(cardId);
  if (!mark) return null;

  return (
    <GlassPanel radius={radii.pill} style={styles.badge} contentStyle={styles.fill}>
      <KindIcon kind={mark} size={12} />
    </GlassPanel>
  );
});

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    left: 4,
    top: 4,
  },
  fill: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8, 10, 16, 0.34)',
  },
});
