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
  const [selection, setSelection] = useState(new Set<string>());
  const selectedIds = gifts.filter(gift => selection.has(gift.id)).map(gift => gift.id);
  const disabled = selectedIds.length === 0;

  const toggle = (id: string) => setSelection(previous => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  return (
    <>
      {gifts.map(gift => {
        const checked = selection.has(gift.id);
        return (
          <GiftCard
            key={gift.id}
            gift={gift}
            saved={isSaved(gift)}
            onSave={() => onSave(gift)}
            onOpen={() => onOpen(gift)}
            actions={(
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
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => {
          onRemove(selectedIds);
          setSelection(new Set());
        }}
        style={[s.remove, disabled && s.removeDisabled]}
      >
        <Trash2 size={18} color={disabled ? c.muted : c.danger} />
        <Text style={[s.label, disabled && s.labelDisabled]}>
          {disabled ? '선택한 선물 삭제' : `선택한 선물 ${selectedIds.length}개 삭제`}
        </Text>
      </Pressable>
    </>
  );
}

const s = StyleSheet.create({
  selection: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  checkbox: { width: 22, height: 22, borderWidth: 1.5, borderColor: c.muted, borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
  checked: { backgroundColor: c.primary, borderColor: c.primary },
  remove: { marginHorizontal: 16, marginTop: 8, minHeight: 48, borderWidth: 1, borderColor: c.danger, borderRadius: 12, backgroundColor: c.white, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  removeDisabled: { borderColor: c.border, backgroundColor: c.segment },
  label: { color: c.danger, fontFamily: f.bold, fontSize: 14 },
  labelDisabled: { color: c.muted },
});
