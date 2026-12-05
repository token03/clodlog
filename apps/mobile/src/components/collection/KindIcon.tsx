import type { CollectionKind } from '../../stores/collectionStore';
import { CheckCircleIcon, HeartIcon } from '../../ui/Icons';
import { colors } from '../../ui/theme';

export const KIND_TINT: Record<CollectionKind, string> = {
  owned: colors.owned,
  wishlist: colors.danger,
};

/** ✓ for owned collections, ♥ for wishlists; tinted when `tinted`, otherwise drawn in `color` */
export function KindIcon({
  kind,
  size = 14,
  tinted = true,
  color = colors.textMuted,
}: {
  kind: CollectionKind;
  size?: number;
  tinted?: boolean;
  color?: string;
}) {
  const fill = tinted ? KIND_TINT[kind] : color;
  return kind === 'owned' ? (
    <CheckCircleIcon color={fill} size={size + 1} filled={tinted} />
  ) : (
    <HeartIcon color={fill} size={size} filled={tinted} />
  );
}
