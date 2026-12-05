import { memo, useCallback } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { colors } from '../../ui/theme';
import { useSelectablePress, useSelection } from '../selection/CardSelection';
import { SelectionMark } from '../selection/SelectionMark';
import { POCKET_RADIUS, type BinderCard, type Frame } from './binderLayout';

interface PocketOverlayProps {
  card: BinderCard;
  frame: Frame;
  onOpen: (cardId: string, uri: string) => void;
}

/** Invisible touch target over a drawn pocket; carries press and selection feedback */
export const PocketOverlay = memo(function PocketOverlay({ card, frame, onOpen }: PocketOverlayProps) {
  const open = useCallback(() => onOpen(card.id, card.imageUri), [card, onOpen]);
  const press = useSelectablePress(card.id, open);
  const active = useSelection((s) => s.active);
  const selected = useSelection((s) => s.ids.has(card.id));

  return (
    <Pressable
      {...press}
      style={({ pressed }) => [
        styles.pocket,
        frame,
        selected && styles.selected,
        pressed && styles.pressed,
      ]}
    >
      {active ? <SelectionMark selected={selected} /> : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  pocket: {
    position: 'absolute',
    borderRadius: POCKET_RADIUS,
  },
  selected: {
    borderWidth: 2,
    borderColor: colors.text,
    backgroundColor: 'rgba(6, 7, 11, 0.28)',
  },
  pressed: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
});
