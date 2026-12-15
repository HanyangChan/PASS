import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Check, ChevronDown, ChevronUp, Sparkles } from 'lucide-react-native';
import { Text } from './Typography';
import { colors as c, fonts as f } from './theme';
import { activeFacts, personNamed, type Personalization } from './services/personalization';
import { conditionLabel } from './services/conditionLabels';
import { isSharedMemoryId } from './services/sharedMemory';
import { confidence } from '../../lib/memory.mjs';
import type { Conditions } from './domain';

const SOURCE: Record<string, string> = { stated_by_giver: '말씀하신 내용', self_stated: '받는 분이 말한 내용', observed_outcome: '지난 선물 반응', inferred: '추정' };
const won = (n: number) => n % 10000 === 0 ? `${n / 10000}만 원` : `${n.toLocaleString('ko-KR')}원`;

type RankedItem = { category: string; memory_source?: string; recently_given?: boolean; birthday_gift_history?: boolean; over_budget?: boolean };

export function memoryNotes(data: Personalization, conditions: Conditions, items?: RankedItem[]) {
  const person = conditions.recipients.length === 1 ? personNamed(data, conditions.recipients[0]) : undefined;
  if (!person) return [];
  return activeFacts(data, person.id).filter(fact => {
    if (fact.polarity !== 1) return false;
    if (!items) return fact.kind !== 'preference' || confidence(fact) > 0.5;
    if (fact.kind === 'allergy') return conditions.excluded_ingredients.includes(fact.value);
    if (fact.kind === 'excluded_category') return conditions.excluded_categories.includes(fact.value);
    if (fact.kind === 'preference' && fact.value.startsWith('category:')) {
      return items.some(item => item.category === fact.value.slice(9) && item.memory_source === fact.source_type);
    }
    return conditions.preferences.includes(fact.value);
  }).map(fact => {
    const label = conditionLabel(fact.value);
    const detail = fact.kind === 'allergy' ? `${label} 알레르기`
      : fact.kind === 'excluded_category' ? `${label} 제외`
      : fact.kind === 'preference' && fact.value.startsWith('category:') ? `${label} 좋아함`
      : label;
    return `${detail} · ${isSharedMemoryId(fact.id) ? '공통 기본 정보' : SOURCE[fact.source_type]}`;
  });
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    if (Platform.OS === 'web' && typeof window.matchMedia === 'function') {
      const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
      const update = () => setReduced(preference.matches);
      update();
      preference.addEventListener('change', update);
      return () => preference.removeEventListener('change', update);
    }
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (live) setReduced(value); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => { live = false; sub.remove(); };
  }, []);
  return reduced;
}

type Step = { title: string; detail?: string; status: 'done' | 'waiting' | 'active' };
const REASON_STAGE_DELAY_MS = 1200;

export function ThinkingSteps({ text, notes }: { text: string; notes: string[] }) {
  const reduced = useReducedMotion();
  const [showReasonStage, setShowReasonStage] = useState(false);
  const [pulse] = useState(() => new Animated.Value(0));

  useEffect(() => {
    // The API returns one reply. This delay estimates the transition while it is pending.
    const timer = setTimeout(() => setShowReasonStage(true), REASON_STAGE_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  const steps: Step[] = [
    { title: '요청 확인', status: 'done', detail: text ? `“${text.length > 40 ? `${text.slice(0, 40)}…` : text}”` : undefined },
    ...(notes.length ? [{ title: '받는 사람 기억 확인', status: 'done' as const, detail: notes.slice(0, 3).join(', ') }] : []),
    { title: '조건에 맞는 후보 비교', status: showReasonStage ? 'done' : 'active' },
    { title: '추천 이유 정리', status: showReasonStage ? 'active' : 'waiting' },
  ];
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: Platform.OS !== 'web', isInteraction: false }),
      Animated.timing(pulse, { toValue: 0, duration: 700, useNativeDriver: Platform.OS !== 'web', isInteraction: false }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse, reduced]);

  return (
    <View accessible accessibilityLiveRegion="polite" accessibilityState={{ busy: true }}
      style={s.card}>
      <View style={s.head}>
        <View style={s.badge}><Sparkles size={14} color={c.primary} /></View>
        <Text style={s.headText}>선물을 고르는 중</Text>
      </View>
      {steps.map((step, i) => {
        const done = step.status === 'done', active = step.status === 'active';
        return (
          <View key={step.title} style={s.step}>
            <View style={s.rail}>
              {done ? <View style={s.doneDot}><Check size={12} color={c.white} strokeWidth={3} /></View>
                : active ? <Animated.View style={[s.activeDot, !reduced && { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }) }]} />
                  : <View style={s.waitDot} />}
              {i < steps.length - 1 && <View style={[s.line, done && s.lineDone]} />}
            </View>
            <View style={s.stepBody}>
              <Text style={[s.stepTitle, active && s.stepActive]}>{step.title}{active ? ' 중' : ''}</Text>
              {step.detail && <Text style={s.stepDetail}>{step.detail}</Text>}
            </View>
          </View>
        );
      })}
    </View>
  );
}

// After a recommendation: the grounds PASS used, taken from the conditions and memory it applied.
export function ChoiceSummary({ conditions, notes, items }: { conditions: Conditions; notes: string[]; items: RankedItem[] }) {
  const [open, setOpen] = useState(false);
  const understood = [
    conditions.recipients.join('·'),
    conditions.occasion,
    conditions.budget.amount_krw ? `${won(conditions.budget.amount_krw)} 이하${conditions.budget.shipping_included ? ' · 배송비 포함' : ''}` : null,
    ...conditions.preferences.map(conditionLabel),
    conditions.brand && `브랜드 ${conditions.brand}`,
    conditions.delivery_by && `${conditions.delivery_by}까지 도착`,
    conditions.packaging && conditionLabel(conditions.packaging),
  ].filter(Boolean).join(' · ');
  const kept = [...conditions.excluded_ingredients.map(v => `${v} 제외`), ...conditions.excluded_categories.map(v => `${conditionLabel(v)} 제외`)];
  const method = [
    items.some(item => item.over_budget)
      ? '예산에 맞는 상품과 예산을 초과하는 작년 선물을 구분해 보여드려요.'
      : `조건에 맞는 상품을 비교해 ${items.length}개를 골랐어요.`,
    items.some(item => item.birthday_gift_history && !item.over_budget) && '작년 선물 기록을 반영했어요.',
    items.some(item => item.memory_source) && '기억한 취향을 순위에 반영했어요.',
    items.some(item => item.recently_given) && '최근 1년 안에 드린 선물 이력도 반영했어요.',
  ].filter(Boolean).join(' ');
  const rows: [string, string][] = [
    ['이해한 조건', understood || '아직 정해진 조건이 없어요'],
    ...(notes.length ? [['기억해 둔 내용', notes.join(', ')] as [string, string]] : []),
    ...(kept.length ? [['반드시 지킨 조건', kept.join(', ')] as [string, string]] : []),
    ['고른 방법', method],
  ];
  return (
    <View style={s.summary}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}
        style={({ pressed }) => [s.summaryHead, pressed && { opacity: 0.7 }]}>
        <Sparkles size={16} color={c.primary} />
        <Text style={s.summaryTitle}>이렇게 골랐어요</Text>
        {open ? <ChevronUp size={18} color={c.muted} /> : <ChevronDown size={18} color={c.muted} />}
      </Pressable>
      {open && rows.map(([label, value]) => (
        <View key={label} style={s.summaryRow}>
          <Text style={s.summaryLabel}>{label}</Text>
          <Text style={s.summaryValue}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  card: { marginHorizontal: 16, padding: 18, gap: 2, borderRadius: 20, borderTopLeftRadius: 6, backgroundColor: c.white, alignSelf: 'stretch', maxWidth: 560 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  badge: { width: 26, height: 26, borderRadius: 13, backgroundColor: c.tint, alignItems: 'center', justifyContent: 'center' },
  headText: { fontFamily: f.bold, fontSize: 15, color: c.text },
  step: { flexDirection: 'row', gap: 12 },
  rail: { width: 20, alignItems: 'center' },
  doneDot: { width: 20, height: 20, borderRadius: 10, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' },
  activeDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 5, borderColor: c.tint, backgroundColor: c.primary },
  waitDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: c.border, backgroundColor: c.white },
  line: { flex: 1, width: 2, minHeight: 12, marginVertical: 2, backgroundColor: c.border },
  lineDone: { backgroundColor: c.primary },
  stepBody: { flex: 1, minWidth: 0, paddingBottom: 14, gap: 2 },
  stepTitle: { fontFamily: f.medium, fontSize: 15, lineHeight: 20, color: c.muted },
  stepActive: { fontFamily: f.bold, color: c.text },
  stepDetail: { fontFamily: f.regular, fontSize: 13, lineHeight: 19, color: c.muted },
  summary: { marginHorizontal: 16, borderRadius: 16, backgroundColor: c.white, paddingHorizontal: 16, paddingVertical: 4 },
  summaryHead: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 },
  summaryTitle: { flex: 1, fontFamily: f.bold, fontSize: 15, color: c.text },
  summaryRow: { paddingVertical: 10, gap: 2 },
  summaryLabel: { fontFamily: f.medium, fontSize: 13, color: c.muted },
  summaryValue: { fontFamily: f.regular, fontSize: 15, lineHeight: 22, color: c.text },
});
