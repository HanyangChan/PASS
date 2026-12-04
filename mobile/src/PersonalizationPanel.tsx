import React, { useState } from 'react';
import { Pressable, View, StyleSheet } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { Text } from './Typography';
import type { Gift } from './domain';
import type { usePersonalization } from './usePersonalization';
import { activeFacts, correctAllergy, deleteFact, deleteGift, deletePerson, flipFact, recordGift, setGiftOutcome, type MemoryFact } from './services/personalization';
import { conditionLabel } from './services/conditionLabels';
import { AVOID_TAGS, confidence } from '../../lib/memory.mjs';
import { ALLERGEN_NAMES } from '../../lib/allergens.mjs';
import { colors as c } from './theme';

const SOURCE: Record<MemoryFact['source_type'], string> = {
  self_stated: '받는 분이 직접 알려준 정보',
  stated_by_giver: '사용자가 대화나 설정에서 알려준 정보',
  observed_outcome: '지난 선물 반응',
  inferred: 'AI가 추정한 정보',
};
const ALLERGY_OPTIONS = ALLERGEN_NAMES.filter(value => typeof value === 'string');
const TYPE_NAMES: Record<string, string> = { 'type:tea': '차', 'type:coffee': '커피', 'type:writing': '필기구', 'type:bouquet': '꽃다발' };
const level = (fact: MemoryFact) => { const p = confidence(fact); return p >= 0.8 ? '높음' : p >= 0.5 ? '보통' : '낮음'; };

function describe(fact: MemoryFact): { summary: string; impact: string } {
  const label = TYPE_NAMES[fact.value] ?? conditionLabel(fact.value);
  switch (fact.kind) {
    case 'allergy':
      return { summary: `${label} 알레르기가 있어요.`, impact: `추천에서 ${label} 성분이 확인된 상품을 제외해요.` };
    case 'excluded_category':
      return { summary: `${label} 선물은 피하고 싶어요.`, impact: '추천에서 이 상품군을 제외해요.' };
    case 'profile':
      return { summary: `받는 분의 정보 · ${label}`, impact: '받는 분에게 맞는 선물을 고를 때 참고해요.' };
    case 'preference':
      if (AVOID_TAGS.includes(fact.value)) {
        return {
          summary: fact.polarity > 0 ? `기억한 조건 · ${label}` : `해제한 조건 · ${label}`,
          impact: fact.polarity > 0 ? '같은 분의 선물을 찾을 때 이 조건을 적용해요.' : '다음 추천에 이 조건을 적용하지 않아요.',
        };
      }
      return {
        summary: `‘${label}’ 선물을 ${fact.polarity > 0 ? '좋아해요' : '싫어해요'}.`,
        impact: '같은 분에게 추천할 선물의 순위를 정할 때 참고해요.',
      };
  }
}

type Props = { store: ReturnType<typeof usePersonalization>; saved: Gift[]; disabled: boolean };
// 받는 사람별로 기억한 사실(출처·신뢰도)과 선물 기록을 보여주고, 고치고 지울 수 있게 한다.
export function PersonalizationPanel({ store, saved, disabled: chatPending }: Props) {
  const [openGifts, setOpenGifts] = useState<string | null>(null);
  const [openFact, setOpenFact] = useState<{ id: string; mode: 'details' | 'edit' } | null>(null);
  const { data } = store;
  const disabled = !store.ready || store.busy || chatPending;
  const now = () => new Date().toISOString();
  // `name` tells screen readers which fact or gift a repeated "삭제" acts on.
  const action = (label: string, onPress: () => void, hint?: string, name?: string, expanded?: boolean, enabled = !disabled) => (
    <Pressable key={label} accessibilityRole="button" accessibilityLabel={name ?? label} accessibilityHint={hint} accessibilityState={{ disabled: !enabled, expanded }} disabled={!enabled} onPress={onPress} style={styles.action}>
      <Text style={[styles.actionText, !enabled && { color: c.muted }]}>{label}</Text>
    </Pressable>
  );
  return <View style={styles.panel}>
    <Text style={styles.text}>같은 분의 다음 선물을 추천할 때 활용하는 정보예요.</Text>
    {!!store.error && <View>
      <Text accessibilityRole="alert" style={styles.text}>{store.error}</Text>
      {!store.ready && action('다시 불러오기', store.retry, undefined, undefined, undefined, true)}
    </View>}
    {!store.ready && !store.error && <Text style={styles.text}>기억한 정보를 불러오는 중이에요.</Text>}
    {store.ready && !data.persons.length && <Text style={styles.text}>AI 추천 대화에서 받는 분의 취향이나 알레르기를 알려주면 여기에 표시돼요.</Text>}
    {data.persons.map(person => {
      const facts = activeFacts(data, person.id);
      const gifts = data.giftEvents.filter(e => e.person_id === person.id);
      const expanded = openGifts === person.id;
      return <View key={person.id} style={styles.person}>
        <Text accessibilityRole="header" style={styles.name}>{person.name} · {person.relation}</Text>
        {!facts.length && <Text style={styles.text}>기억한 내용이 없어요.</Text>}
        {facts.map(fact => {
          const { summary, impact } = describe(fact);
          const details = openFact?.id === fact.id && openFact.mode === 'details';
          const editing = openFact?.id === fact.id && openFact.mode === 'edit';
          const toggle = (mode: 'details' | 'edit', isOpen: boolean) => setOpenFact(isOpen ? null : { id: fact.id, mode });
          return <View key={fact.id} style={styles.fact}>
            <Text style={styles.summary}>{summary}</Text>
            <Text style={styles.text}>{impact}</Text>
            <View style={styles.actions}>
              {action('상세 정보', () => toggle('details', details), undefined, `${summary} 상세 정보`, details, true)}
              {(fact.kind === 'allergy' || fact.kind === 'preference') &&
                action('수정', () => toggle('edit', editing), undefined, `${summary} 수정`, editing)}
            </View>
            {details && <View style={styles.details}>
              <Text style={styles.text}>출처 · {SOURCE[fact.source_type]}</Text>
              <Text style={styles.text}>신뢰도 · {level(fact)}</Text>
              {action('기억 삭제', () => void store.update(old => deleteFact(old, fact.id)), '삭제하면 다음 추천에서 이 기억을 사용하지 않아요.', `${summary} 기억 삭제`)}
            </View>}
            {editing && <View style={styles.details}>
              {fact.kind === 'allergy' && <>
                <Text style={styles.text}>바꿀 알레르기 성분을 선택해 주세요.</Text>
                <View style={styles.actions}>
                  {ALLERGY_OPTIONS.filter(value => value !== fact.value).map(value => action(value,
                    () => void store.update(old => correctAllergy(old, fact.id, value, now(), randomUUID)), undefined, `${value}(으)로 수정`))}
                </View>
              </>}
              {fact.kind === 'preference' && action(
                AVOID_TAGS.includes(fact.value)
                  ? (fact.polarity > 0 ? '조건 해제하기' : '조건 다시 적용하기')
                  : (fact.polarity > 0 ? '싫어함으로 고치기' : '좋아함으로 고치기'),
                () => void store.update(old => flipFact(old, fact.id, now(), randomUUID)),
              )}
              {action('취소', () => setOpenFact(null), undefined, undefined, undefined, true)}
            </View>}
          </View>;
        })}
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setOpenGifts(expanded ? null : person.id)} style={styles.row}>
          <Text style={styles.summary}>준 선물 {gifts.length}개</Text>
          <Text style={styles.text}>{expanded ? '접기' : '보기'}</Text>
        </Pressable>
        {expanded && <>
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
  </View>;
}
const styles = StyleSheet.create({
  panel: { gap: 8, marginHorizontal: 20 },
  name: { fontSize: 14, fontWeight: '600', color: c.text },
  text: { fontSize: 12, lineHeight: 19, color: c.muted },
  person: { borderWidth: 1, borderColor: c.border, borderRadius: 12, padding: 12, gap: 6 },
  fact: { borderTopWidth: 1, borderColor: c.border, paddingTop: 8, gap: 3 },
  summary: { fontSize: 13, lineHeight: 20, fontWeight: '600', color: c.text },
  details: { backgroundColor: c.background, borderRadius: 8, paddingHorizontal: 10, paddingTop: 8, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16 },
  action: { paddingVertical: 8, minHeight: 36, justifyContent: 'center' },
  actionText: { fontSize: 13, color: c.primary },
});
