import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { CollectionIconName } from '../../stores/collectionStore';
import { hapticSelect, hapticTap } from '../../ui/haptics';
import { TrashIcon } from '../../ui/Icons';
import { colors, fonts, radii } from '../../ui/theme';
import { CollectionIcon, DEFAULT_ICON_COLORS, IconPicker, PICKABLE_ICONS } from './CollectionIcon';
import { hexToRgba } from './CollectionTile';

const DISARM_MS = 2400;

interface CollectionFormProps {
  initialName?: string;
  initialIcon?: CollectionIconName;
  initialColor?: string;
  submitLabel: string;
  autoFocus?: boolean;
  onSubmit: (values: { name: string; icon: CollectionIconName; color: string }) => void;
  onCancel?: () => void;
  onDelete?: () => void;
}

/** Focused glassmorphic form for creating or editing a custom collection */
export function CollectionForm({
  initialName = '',
  initialIcon = PICKABLE_ICONS[0]!,
  initialColor,
  submitLabel,
  autoFocus = false,
  onSubmit,
  onCancel,
  onDelete,
}: CollectionFormProps) {
  const [name, setName] = useState(initialName);
  const [icon, setIcon] = useState<CollectionIconName>(initialIcon);
  const [color, setColor] = useState<string>(initialColor ?? DEFAULT_ICON_COLORS[initialIcon]);
  const [armedDelete, setArmedDelete] = useState(false);

  useEffect(() => {
    if (!armedDelete) return;
    const timer = setTimeout(() => setArmedDelete(false), DISARM_MS);
    return () => clearTimeout(timer);
  }, [armedDelete]);

  const trimmed = name.trim();
  const canSubmit = trimmed.length > 0;

  const submit = () => {
    if (!canSubmit) return;
    hapticSelect();
    onSubmit({ name: trimmed, icon, color });
  };

  const handleDelete = () => {
    if (!onDelete) return;
    hapticTap();
    if (armedDelete) onDelete();
    else setArmedDelete(true);
  };

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.nameField,
          {
            backgroundColor: hexToRgba(color, 0.1),
            borderColor: hexToRgba(color, 0.28),
          },
        ]}
      >
        <CollectionIcon name={icon} color={color} size={20} />
        <TextInput
          value={name}
          onChangeText={setName}
          onSubmitEditing={submit}
          autoFocus={autoFocus}
          placeholder="List name"
          placeholderTextColor={colors.textMuted}
          returnKeyType="done"
          autoCorrect={false}
          style={styles.input}
        />
      </View>

      <View style={styles.pickerCard}>
        <IconPicker
          value={icon}
          color={color}
          onChange={(nextIcon, nextColor) => {
            setIcon(nextIcon);
            setColor(nextColor);
          }}
        />
      </View>

      <View style={styles.footer}>
        {onDelete ? (
          <Pressable
            onPress={handleDelete}
            accessibilityLabel={armedDelete ? 'Confirm delete' : 'Delete list'}
            style={[styles.deleteBtn, armedDelete && styles.deleteBtnArmed]}
          >
            <TrashIcon color={armedDelete ? colors.text : colors.textSecondary} size={15} />
            {armedDelete ? <Text style={styles.deleteArmedText}>Tap to delete</Text> : null}
          </Pressable>
        ) : onCancel ? (
          <Pressable
            onPress={() => {
              hapticTap();
              onCancel();
            }}
            style={styles.cancelBtn}
          >
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        ) : (
          <View />
        )}

        <Pressable
          onPress={submit}
          disabled={!canSubmit}
          style={[styles.submitBtn, !canSubmit && styles.submitBtnDisabled]}
        >
          <Text style={styles.submitText}>{submitLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
    paddingBottom: 4,
  },
  nameField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    height: 50,
    paddingHorizontal: 14,
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    fontSize: 15.5,
    fontFamily: fonts.semibold,
    color: colors.text,
    paddingVertical: 0,
  },
  pickerCard: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.md,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  cancelBtn: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 14,
    fontFamily: fonts.semibold,
    color: colors.textSecondary,
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minWidth: 40,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
  },
  deleteBtnArmed: {
    backgroundColor: colors.danger,
  },
  deleteArmedText: {
    fontSize: 13,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  submitBtn: {
    height: 40,
    paddingHorizontal: 22,
    borderRadius: radii.pill,
    backgroundColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnDisabled: {
    opacity: 0.32,
  },
  submitText: {
    fontSize: 14,
    fontFamily: fonts.bold,
    color: colors.bg,
  },
});
