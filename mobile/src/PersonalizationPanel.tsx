import React, { useState } from 'react';
import { Pressable, View, StyleSheet } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { Text } from './Typography';
import type { Gift } from './domain';
import type { usePersonalization } from './usePersonalization';
import { activeFacts, deleteFact, deleteGift, deletePerson, flipFact, recordGift, setGiftOutcome, type MemoryFact } from './services/personalization';
import { conditionLabel } from './services/conditionLabels';
import { confidence } from '../../lib/memory.mjs';
import { colors as c } from './theme';
import { SectionHeader } from './components';

const SOURCE: Record<MemoryFact['source_type'], string> = { self_stated: '본인이 말함', stated_by_giver: '직접 말씀하심', observed_outcome: '지난 선물 반응', inferred: '추정' };
const KIND: Record<MemoryFact['kind'], string> = { preference: '취향', excluded_category: '제외', allergy: '알레르기', profile: '프로필' };
const level = (fact: MemoryFact) => { const p = confidence(fact); return p >= 0.8 ? '높음' : p >= 0.5 ? '보통' : '낮음'; };
const describe = (fact: MemoryFact) => fact.kind === 'preference' ? `${conditionLabel(fact.value)} ${fact.polarity > 0 ? '좋아함' : '싫어함'}` : conditionLabel(fact.value);

type Props = { store: ReturnType<typeof usePersonalization>; saved: Gift[]; disabled: boolean };
// 받는 사람별로 기억한 사실(출처·신뢰도)과 선물 기록을 보여주고, 고치고 지울 수 있게 한다.
export function PersonalizationPanel({ store, saved, disabled: chatPending }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const { data } = store;
  const disabled = !store.ready || chatPending;
  const now = () => new Date().toISOString();
  // `name` tells screen readers which fact or gift a repeated "삭제" acts on.
  const action = (label: string, onPress: () => void, hint?: string, name?: string) => (
    <Pressable key={label} accessibilityRole="button" accessibilityLabel={name ?? label} accessibilityHint={hint} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={styles.action}>
      <Text style={[styles.actionText, disabled && { color: c.muted }]}>{label}</Text>
    </Pressable>
  );
  return <View>
    <SectionHeader title={`받는 사람 ${data.persons.length}명`} />
    <View style={styles.panel}>
    {!!store.error && <View><Text accessibilityRole="alert" style={styles.text}>{store.error}</Text>{!store.ready && action('다시 불러오기', store.retry)}</View>}
    {store.ready && !data.persons.length && <Text style={styles.text}>AI 추천 대화에서 받는 분과 취향·알레르기를 말하면 여기에 기억돼요. 다음 대화에서 같은 분을 말하면 묻지 않고 반영해요.</Text>}
    {data.persons.map(person => {
      const facts = activeFacts(data, person.id);
      const gifts = data.giftEvents.filter(e => e.person_id === person.id);
      const expanded = open === person.id;
      return <View key={person.id} style={styles.person}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setOpen(expanded ? null : person.id)} style={styles.row}>
          <Text style={[styles.name, styles.flex]}>{person.name} · {person.relation}</Text>
          <Text style={styles.text}>기억 {facts.length} · 선물 {gifts.length} {expanded ? '접기' : '보기'}</Text>
        </Pressable>
        {expanded && <>
          {!facts.length && <Text style={styles.text}>기억한 내용이 없어요.</Text>}
          {facts.map(fact => <View key={fact.id} style={styles.fact}>
            <Text style={styles.text}>{KIND[fact.kind]} · {describe(fact)} · {SOURCE[fact.source_type]} · {fact.kind === 'allergy' ? '항상 제외' : `신뢰도 ${level(fact)}`}</Text>
            <View style={styles.actions}>
              {fact.kind === 'preference' && action(fact.polarity > 0 ? '싫어함으로 고치기' : '좋아함으로 고치기', () => void store.update(old => flipFact(old, fact.id, now(), randomUUID)), undefined, `${describe(fact)}, ${fact.polarity > 0 ? '싫어함으로 고치기' : '좋아함으로 고치기'}`)}
              {action('삭제', () => void store.update(old => deleteFact(old, fact.id)), fact.kind === 'allergy' ? '알레르기 기억을 지우면 다음 대화에서 자동으로 제외하지 않아요' : undefined, `${KIND[fact.kind]} ${describe(fact)} 삭제`)}
            </View>
          </View>)}
          <Text style={styles.subtitle}>준 선물</Text>
          {gifts.map(event => <View key={event.id} style={styles.fact}>
            <Text style={styles.text}>{event.snapshot.name} · {event.given_on} · {event.outcome === 'liked' ? '좋아했어요' : event.outcome === 'disliked' ? '별로였어요' : '반응 기록 전'}</Text>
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
  person: { backgroundColor: c.background, borderRadius: 16, padding: 16, gap: 6 },
  fact: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border, paddingTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16 },
  action: { paddingVertical: 8, minHeight: 36, justifyContent: 'center' },
  actionText: { fontSize: 13, color: c.primary },
});
