import { useMemo } from 'react';
import {
  isDefaultCollection,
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

/**
 * Own, want, and file into collections, for whatever is selected when pressed. Reads the selection
 * only through the action callbacks, so toggling cards never re-renders the calling screen.
 */
export function useSaveActions(resolve: (ids: ReadonlySet<string>) => SaveableCard[]): SelectionAction[] {
  const clear = useSelection((s) => s.clear);
  const collections = useCollectionStore((s) => s.collections);
  const markCards = useCollectionStore((s) => s.markCards);
  const presentSheet = usePresentSheet();

  return useMemo(() => {
    const index = membershipIndex(collections);
    const marks = MARKS.map(({ kind, label }) => {
      const flag = kind === 'owned' ? 'owned' : 'wanted';
      const allMarked = (ids: ReadonlySet<string>) => [...ids].every((id) => index.get(id)?.[flag]);
      return {
        key: kind,
        label,
        Icon: MARK_ICONS[kind],
        tint: KIND_TINT[kind],
        isActive: allMarked,
        onPress: (ids: ReadonlySet<string>) => {
          markCards(resolve(ids), kind, !allMarked(ids));
          hapticSuccess();
          clear();
        },
      };
    });
    const file: SelectionAction = {
      key: 'collections',
      label: 'Lists',
      Icon: CardsIcon,
      isActive: (ids) =>
        [...ids].some((id) =>
          index.get(id)?.collectionIds.some((collectionId) => !isDefaultCollection(collectionId))
        ),
      onPress: (ids) => {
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
  }, [clear, collections, markCards, presentSheet, resolve]);
}
