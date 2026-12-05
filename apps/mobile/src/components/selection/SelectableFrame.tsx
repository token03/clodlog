import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSelection } from './CardSelection';
import { SelectionMark } from './SelectionMark';

const SELECTED_SCALE = 0.9;

/** Shrinks a selected card and shows its check while a selection is active */
export function SelectableFrame({
  cardId,
  style,
  children,
}: {
  cardId: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const active = useSelection((s) => s.active);
  const selected = useSelection((s) => s.ids.has(cardId));

  return (
    <Animated.View
      style={[
        style,
        {
          transform: [{ scale: selected ? SELECTED_SCALE : 1 }],
          transitionProperty: 'transform',
          transitionDuration: 160,
          transitionTimingFunction: 'ease-out',
        },
      ]}
    >
      {children}
      {active ? <SelectionMark selected={selected} /> : null}
    </Animated.View>
  );
}
