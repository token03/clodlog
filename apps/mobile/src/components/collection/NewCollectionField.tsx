import { useState, type ComponentRef, type Ref } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import type { CollectionIconName, CollectionKind } from '../../stores/collectionStore';
import { hapticSelect } from '../../ui/haptics';
import { colors, radii } from '../../ui/theme';
import { CollectionIcon, IconPicker, PICKABLE_ICONS } from './CollectionIcon';
import { KindIcon } from './KindIcon';

interface NewCollectionFieldProps {
  onCreate: (name: string, kind: CollectionKind, icon: CollectionIconName) => void;
  ref?: Ref<ComponentRef<typeof TextInput>>;
}

/** Name a new collection; the leading icon opens the icon choices, the trailing one flips owned and wishlist */
export function NewCollectionField({ onCreate, ref }: NewCollectionFieldProps) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CollectionKind>('owned');
  const [icon, setIcon] = useState<CollectionIconName>(PICKABLE_ICONS[0]!);
  const [picking, setPicking] = useState(false);

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreate(trimmed, kind, icon);
    setName('');
    setPicking(false);
  };

  const flipKind = () => {
    hapticSelect();
    setKind((current) => (current === 'owned' ? 'wishlist' : 'owned'));
  };

  const togglePicking = () => {
    hapticSelect();
    setPicking((current) => !current);
  };

  return (
    <View>
      <View style={styles.field}>
        <Pressable
          onPress={togglePicking}
          hitSlop={8}
          accessibilityLabel="Choose icon"
          style={[styles.iconButton, picking && styles.iconButtonOpen]}
        >
          <CollectionIcon name={icon} size={17} />
        </Pressable>
        <TextInput
          ref={ref}
          value={name}
          onChangeText={setName}
          onSubmitEditing={submit}
          placeholder="New collection"
          placeholderTextColor={colors.textMuted}
          returnKeyType="done"
          autoCorrect={false}
          style={styles.input}
        />
        <Pressable
          onPress={flipKind}
          hitSlop={10}
          accessibilityLabel={kind === 'owned' ? 'Owned collection' : 'Wishlist'}
          style={styles.kind}
        >
          <KindIcon kind={kind} size={17} />
        </Pressable>
      </View>
      {picking ? <IconPicker value={icon} onChange={setIcon} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 46,
    paddingLeft: 6,
    gap: 6,
    borderRadius: radii.md,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
  },
  iconButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
  },
  iconButtonOpen: {
    backgroundColor: colors.surfaceActive,
  },
  input: {
    flex: 1,
    fontSize: 15,
    color: colors.text,
    paddingVertical: 0,
  },
  kind: {
    width: 44,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
