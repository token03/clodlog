import { useMemo } from 'react';
import {
  membershipIndex,
  useCollectionStore,
  type CollectionKind,
  type SaveableCard,
} from '../../stores/collectionStore';
import { hapticSuccess } from '../../ui/haptics';
import { CardsIcon } from '../../ui/Icons';
import { usePresentSheet } from '../../ui/SheetHost';
import { useSelection, type SelectionAction } from '../selection/CardSelection';
import { CollectionPickerSheet } from './CollectionPickerSheet';
import { KindIcon, KIND_TINT } from './KindIcon';

const MARKS: readonly { kind: CollectionKind; label: string }[] = [
  { kind: 'owned', label: 'Own' },
  { kind: 'wishlist', label: 'Want' },
];

function markIcon(kind: CollectionKind): SelectionAction['Icon'] {
  return function MarkIcon({ color, size, filled }) {
    return <KindIcon kind={kind} size={size} tinted={filled} color={color} />;
  };
}

const MARK_ICONS: Record<CollectionKind, SelectionAction['Icon']> = {
  owned: markIcon('owned'),
  wishlist: markIcon('wishlist'),
};

/** Own, want, and file into collections, for the current selection */
export function useSaveActions(resolve: (ids: ReadonlySet<string>) => SaveableCard[]): SelectionAction[] {
  const ids = useSelection((s) => s.ids);
  const clear = useSelection((s) => s.clear);
  const collections = useCollectionStore((s) => s.collections);
  const markCards = useCollectionStore((s) => s.markCards);
  const presentSheet = usePresentSheet();

  return useMemo(() => {
    const index = membershipIndex(collections);
    const marks = MARKS.map(({ kind, label }) => {
      const flag = kind === 'owned' ? 'owned' : 'wanted';
      const allMarked = ids.size > 0 && [...ids].every((id) => index.get(id)?.[flag]);
      return {
        key: kind,
        label,
        Icon: MARK_ICONS[kind],
        tint: KIND_TINT[kind],
        active: allMarked,
        onPress: () => {
          markCards(resolve(ids), kind, !allMarked);
          hapticSuccess();
          clear();
        },
      };
    });
    const file: SelectionAction = {
      key: 'collections',
      label: 'Collections',
      Icon: CardsIcon,
      onPress: () => {
        const cards = resolve(ids);
        presentSheet((close) => (
          <CollectionPickerSheet
            cards={cards}
            onClose={() => {
              close();
              clear();
            }}
          />
        ));
      },
    };
    return [...marks, file];
  }, [clear, collections, ids, markCards, presentSheet, resolve]);
}
