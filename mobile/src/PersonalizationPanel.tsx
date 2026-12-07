import React, { useState } from 'react';
import { Pressable, View, StyleSheet } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { Text, TextInput } from './Typography';
import type { Gift } from './domain';
import type { usePersonalization } from './usePersonalization';
import { activeFacts, deleteFact, deleteGift, deletePerson, editFactValue, flipFact, recordGift, setGiftOutcome, type MemoryFact } from './services/personalization';
import { conditionLabel } from './services/conditionLabels';
import { AVOID_TAGS, confidence, RECALL_CONFIDENCE } from '../../lib/memory.mjs';
import { colors as c } from './theme';
import { SectionHeader } from './components';

const SOURCE: Record<MemoryFact['source_type'], string> = { self_stated: '본인이 말함', stated_by_giver: '직접 말씀하셨어요', observed_outcome: '선물 반응으로 알았어요', inferred: '짐작했어요' };
const KIND: Record<MemoryFact['kind'], string> = { preference: '취향', excluded_category: '빼는 선물', allergy: '알레르기', profile: '정보' };
const level = (fact: MemoryFact) => { const p = confidence(fact); return p >= 0.8 ? '확실해요' : p >= 0.5 ? '아마 그래요' : '잘 모르겠어요'; };
function describe(fact: MemoryFact) {
  const label = conditionLabel(fact.value);
  if (fact.kind === 'allergy') return `${label} 알레르기가 있어요.`;
  if (fact.kind === 'excluded_category') return `${label} 선물은 빼요.`;
  if (fact.kind === 'profile') return `${label}에 해당해요.`;
  if (AVOID_TAGS.includes(fact.value)) return `${label} 조건을 기억했어요.`;
  const name = label.replace(/ 선호$/, '');
  const last = name.charCodeAt(name.length - 1);
  const objectParticle = last >= 0xac00 && last <= 0xd7a3 && (last - 0xac00) % 28 ? '을' : '를';
  return `${name}${objectParticle} ${fact.polarity > 0 ? '좋아해요.' : '싫어해요.'}`;
}

function recommendationEffect(fact: MemoryFact) {
  if (fact.kind === 'allergy') return '이 재료가 든 선물을 추천에서 제외해요.';
  if (fact.kind === 'excluded_category') return '이 종류의 선물을 추천에서 제외해요.';
  if (fact.kind === 'profile') return '받는 분에게 어울리는 선물을 고를 때 참고해요.';
  if (AVOID_TAGS.includes(fact.value) && fact.polarity > 0) return '다음 선물 추천에 이 조건을 적용해요.';
  if (confidence(fact) <= RECALL_CONFIDENCE) return '취향을 더 확인한 뒤 추천에 반영해요.';
  return fact.polarity > 0 ? '이 취향에 맞는 선물을 먼저 살펴봐요.' : '이 종류의 선물은 추천 순위를 낮춰요.';
}

type Props = { store: ReturnType<typeof usePersonalization>; saved: Gift[]; disabled: boolean };
// 받는 사람별로 기억한 사실(출처·신뢰도)과 선물 기록을 보여주고, 고치고 지울 수 있게 한다.
export function PersonalizationPanel({ store, saved, disabled: chatPending }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null);
  const { data } = store;
  const disabled = !store.ready || store.busy || chatPending;
  const now = () => new Date().toISOString();
  // `name` tells screen readers which fact or gift a repeated "삭제" acts on.
  const action = (label: string, onPress: () => void, hint?: string, name?: string) => (
    <Pressable key={label} accessibilityRole="button" accessibilityLabel={name ?? label} accessibilityHint={hint} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={styles.action}>
      <Text style={[styles.actionText, disabled && { color: c.muted }]}>{label}</Text>
    </Pressable>
  );
  return <View>
    {store.ready && <SectionHeader title={`받는 분 ${data.persons.length}명`} />}
    <View style={styles.panel}>
    <Text style={styles.text}>다음 선물 추천에 활용되는 정보예요.</Text>
    {!!store.error && <View><Text accessibilityRole="alert" style={styles.text}>{store.error}</Text>{!store.ready && <Pressable accessibilityRole="button" onPress={store.retry} style={styles.action}><Text style={styles.actionText}>다시 불러오기</Text></Pressable>}</View>}
    {!store.ready && !store.error && <Text style={styles.text}>기억한 정보를 불러오고 있어요.</Text>}
    {store.ready && !data.persons.length && (
      <Text style={styles.text}>아직 기억한 정보가 없어요. 대화에서 “엄마는 커피를 좋아하시고 땅콩 알레르기가 있어요”처럼 받는 분의 취향이나 알레르기를 알려주세요.</Text>
    )}
    {data.persons.map(person => {
      const facts = activeFacts(data, person.id);
      const gifts = data.giftEvents.filter(e => e.person_id === person.id);
      const expanded = open === person.id;
      return <View key={person.id} style={styles.person}>
        <Text accessibilityRole="header" style={styles.name}>{person.name}</Text>
        {!facts.length && <Text style={styles.text}>기억한 내용이 없어요.</Text>}
        {facts.map(fact => <View key={fact.id} style={styles.fact}>
          <View style={styles.row}>
            <View style={styles.flex}>
              <Text style={styles.name}>{describe(fact)}</Text>
              <Text style={styles.text}>{recommendationEffect(fact)}</Text>
            </View>
            {action('수정', () => setEditing({ id: fact.id, label: conditionLabel(fact.value) }), undefined, `${describe(fact)} 수정`)}
          </View>
          {expanded && <Text style={styles.text}>{SOURCE[fact.source_type]} · {level(fact)}</Text>}
          {editing?.id === fact.id && <>
            <TextInput
              accessibilityLabel={`${KIND[fact.kind]} 수정 내용`}
              value={editing.label}
              editable={!disabled}
              onChangeText={label => setEditing({ id: fact.id, label })}
              style={styles.input}
            />
            <View style={styles.actions}>
              {action('저장', () => void store.update(old => editFactValue(old, fact.id, editing.label, now(), randomUUID)).then(() => {
                if (!store.current()?.facts.some(item => item.id === fact.id) || editing.label.trim() === conditionLabel(fact.value)) {
                  setEditing(current => current?.id === fact.id ? null : current);
                }
              }))}
              {action('취소', () => setEditing(null))}
              {fact.kind === 'preference' && action(fact.polarity > 0 ? '싫어함으로 고치기' : '좋아함으로 고치기', () => {
                void store.update(old => flipFact(old, fact.id, now(), randomUUID));
                setEditing(null);
              })}
              {action('삭제', () => void store.update(old => deleteFact(old, fact.id)), fact.kind === 'allergy' ? '다음 대화에서 이 재료를 자동으로 제외하지 않아요' : undefined, `${KIND[fact.kind]} ${describe(fact)} 삭제`)}
            </View>
          </>}
        </View>)}
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setOpen(expanded ? null : person.id)} style={styles.action}>
          <Text style={styles.actionText}>{expanded ? '상세 정보 접기' : '상세 정보'}</Text>
        </Pressable>
        {expanded && <>
          <Text style={styles.subtitle}>준 선물</Text>
          {gifts.map(event => <View key={event.id} style={styles.fact}>
            <Text style={styles.text}>{event.snapshot.name} · {event.given_on} · {event.outcome === 'liked' ? '좋아했어요' : event.outcome === 'disliked' ? '별로였어요' : '반응을 아직 몰라요'}</Text>
            <View style={styles.actions}>
              {event.outcome === 'unknown' && action('좋아했어요', () => void store.update(old => setGiftOutcome(old, event.id, 'liked', now(), randomUUID)))}
              {event.outcome === 'unknown' && action('별로였어요', () => void store.update(old => setGiftOutcome(old, event.id, 'disliked', now(), randomUUID)))}
              {action('기록 삭제', () => void store.update(old => deleteGift(old, event.id)), undefined, `${event.snapshot.name} 기록 삭제`)}
            </View>
          </View>)}
          {saved.length ? <>
            <Text style={styles.text}>찜한 선물 중 이 분께 준 선물을 기록하면, 반응에 따라 다음 추천에 반영해요.</Text>
            {saved.filter(gift => !gifts.some(e => e.snapshot.id === gift.id)).slice(0, 5).map(gift => action(`${gift.name} 줬어요`, () => void store.update(old => recordGift(old, person.name, gift, null, now(), randomUUID))))}
          </> : <Text style={styles.text}>준 선물을 기록하려면 먼저 하트로 찜해주세요.</Text>}
          {action(`${person.name} 기억 모두 삭제`, () => void store.update(old => deletePerson(old, person.id)))}
        </>}
      </View>;
    })}
    </View>
  </View>;
}
const styles = StyleSheet.create({
  panel: { gap: 8, marginHorizontal: 20 },
  subtitle: { fontSize: 13, fontWeight: '600', color: c.text, marginTop: 4 },
  name: { fontSize: 14, fontWeight: '600', color: c.text },
  text: { fontSize: 12, lineHeight: 19, color: c.muted },
  person: { borderWidth: 1, borderColor: c.border, borderRadius: 12, padding: 12, gap: 6 },
  fact: { borderTopWidth: 1, borderColor: c.border, paddingTop: 6, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16 },
  action: { paddingVertical: 8, minHeight: 44, justifyContent: 'center' },
  actionText: { fontSize: 13, color: c.primary },
  input: { fontSize: 14, color: c.text, borderColor: c.border, borderWidth: 1, borderRadius: 8, padding: 8 },
});
