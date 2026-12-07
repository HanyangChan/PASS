import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Check, Trash2 } from 'lucide-react-native';
import { GiftCard } from './components';
import type { Gift } from './domain';
import { colors as c, fonts as f } from './theme';
import { Text } from './Typography';

type Props = {
  gifts: Gift[];
  isSaved: (gift: Gift) => boolean;
  onSave: (gift: Gift) => void;
  onOpen: (gift: Gift) => void;
  onRemove: (ids: string[]) => void;
};

export function RecentGiftList({ gifts, isSaved, onSave, onOpen, onRemove }: Props) {
  const [selection, setSelection] = useState<Set<string> | null>(null);
  const selecting = selection !== null;
  const selectedIds = gifts.filter(gift => selection?.has(gift.id)).map(gift => gift.id);
  const disabled = selecting && selectedIds.length === 0;

  const toggle = (id: string) => setSelection(previous => {
    if (previous === null) return previous;
    const next = new Set(previous);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const pressDelete = () => {
    if (!selecting) {
      setSelection(new Set());
      return;
    }
    if (disabled) return;
    onRemove(selectedIds);
    setSelection(null);
  };

  return (
    <>
      {gifts.map(gift => {
        const checked = selection?.has(gift.id) ?? false;
        return (
          <GiftCard
            key={gift.id}
            gift={gift}
            saved={isSaved(gift)}
            onSave={() => onSave(gift)}
            onOpen={() => onOpen(gift)}
            actions={selecting && (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel={`${gift.name} 선택`}
                accessibilityState={{ checked }}
                onPress={() => toggle(gift.id)}
                style={s.selection}
              >
                <View style={[s.checkbox, checked && s.checked]}>
                  {checked && <Check size={16} color={c.white} />}
                </View>
              </Pressable>
            )}
          />
        );
      })}
      <View style={s.footer}>
        {selecting && (
          <Pressable accessibilityRole="button" onPress={() => setSelection(null)} style={s.cancel}>
            <Text style={s.cancelText}>취소</Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={pressDelete}
          style={[s.remove, disabled && s.removeDisabled]}
        >
          <Trash2 size={18} color={disabled ? c.muted : c.danger} />
          <Text style={[s.label, disabled && s.labelDisabled]}>{selecting ? '선택한 선물 삭제' : '삭제'}</Text>
        </Pressable>
      </View>
    </>
  );
}

const s = StyleSheet.create({
  selection: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  checkbox: { width: 22, height: 22, borderWidth: 1.5, borderColor: c.muted, borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
  checked: { backgroundColor: c.primary, borderColor: c.primary },
  footer: { marginHorizontal: 16, marginTop: 8, flexDirection: 'row', gap: 8 },
  cancel: { minHeight: 48, paddingHorizontal: 20, borderWidth: 1, borderColor: c.border, borderRadius: 12, backgroundColor: c.white, alignItems: 'center', justifyContent: 'center' },
  cancelText: { color: c.text, fontFamily: f.bold, fontSize: 14 },
  remove: { flex: 1, minHeight: 48, borderWidth: 1, borderColor: c.danger, borderRadius: 12, backgroundColor: c.white, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  removeDisabled: { borderColor: c.border, backgroundColor: c.segment },
  label: { color: c.danger, fontFamily: f.bold, fontSize: 14 },
  labelDisabled: { color: c.muted },
});
