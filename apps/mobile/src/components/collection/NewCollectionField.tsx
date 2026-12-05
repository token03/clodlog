import { useState, type ComponentRef, type Ref } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import type { CollectionKind } from '../../stores/collectionStore';
import { hapticSelect } from '../../ui/haptics';
import { PlusIcon } from '../../ui/Icons';
import { colors, radii } from '../../ui/theme';
import { KindIcon } from './KindIcon';

interface NewCollectionFieldProps {
  onCreate: (name: string, kind: CollectionKind) => void;
  ref?: Ref<ComponentRef<typeof TextInput>>;
}

/** Name a new collection; the trailing icon flips it between owned and wishlist */
export function NewCollectionField({ onCreate, ref }: NewCollectionFieldProps) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CollectionKind>('owned');

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreate(trimmed, kind);
    setName('');
  };

  const flipKind = () => {
    hapticSelect();
    setKind((current) => (current === 'owned' ? 'wishlist' : 'owned'));
  };

  return (
    <View style={styles.field}>
      <PlusIcon color={colors.textSecondary} size={17} />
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
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 46,
    paddingLeft: 14,
    gap: 10,
    borderRadius: radii.md,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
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
