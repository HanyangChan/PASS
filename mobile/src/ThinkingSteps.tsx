import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Check, ChevronDown, ChevronUp, Sparkles } from 'lucide-react-native';
import { Text } from './Typography';
import { colors as c, fonts as f, radius as r } from './theme';
import { activeFacts, personNamed, type Personalization } from './services/personalization';
import { conditionLabel } from './services/conditionLabels';
import { confidence } from '../../lib/memory.mjs';
import type { Conditions } from './domain';

const SOURCE: Record<string, string> = { stated_by_giver: '말씀하신 내용', self_stated: '받는 분이 말한 내용', observed_outcome: '지난 선물 반응', inferred: '추정' };
const won = (n: number) => n % 10000 === 0 ? `${n / 10000}만 원` : `${n.toLocaleString('ko-KR')}원`;

// What PASS remembers about this one recipient, in the giver's words. Only facts that are applied:
// allergies, exclusions and avoidances always; tastes while the evidence leans their way.
export function memoryNotes(data: Personalization, recipients: string[]) {
  const person = recipients.length === 1 ? personNamed(data, recipients[0]) : undefined;
  if (!person) return [];
  return activeFacts(data, person.id).filter(f => f.polarity > 0 && (f.kind !== 'preference' || confidence(f) > 0.5)).map(f =>
    f.kind === 'allergy' ? `${f.value} 알레르기`
      : f.kind === 'preference' && f.value.startsWith('category:') ? `${conditionLabel(f.value)} 좋아함 · ${SOURCE[f.source_type]}`
        : conditionLabel(f.value));
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (live) setReduced(value); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => { live = false; sub.remove(); };
  }, []);
  return reduced;
}

type Step = { title: string; detail?: string };
// While a reply is pending: the stages PASS actually runs, one after another. The last stage stays
// active until the reply lands, so the list never claims a step finished before it did.
export function ThinkingSteps({ text, recipients, notes }: { text: string; recipients: string[]; notes: string[] }) {
  const reduced = useReducedMotion();
  const steps: Step[] = [
    { title: '요청을 읽고 있어요', detail: text ? `“${text.length > 40 ? `${text.slice(0, 40)}…` : text}”` : undefined },
    ...(notes.length ? [{ title: `${recipients[0]}에 대해 기억한 내용을 확인했어요`, detail: notes.slice(0, 3).map(note => note.split(' · ')[0]).join(', ') }] : []),
    { title: '조건에 맞는 후보를 비교하고 있어요', detail: '예산·제외 조건을 먼저 걸러요' },
    { title: '추천 이유를 정리하고 있어요' },
  ];
  const [current, setCurrent] = useState(0);
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const timers = steps.slice(1).map((_, i) => setTimeout(() => setCurrent(i + 1), 900 * (i + 1)));
    return () => timers.forEach(clearTimeout);
    // The stage list is fixed for one pending reply.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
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
      accessibilityLabel={`선물AI가 답을 준비하고 있어요. ${steps[current].title}`} style={s.card}>
      <View style={s.head}>
        <View style={s.badge}><Sparkles size={14} color={c.primary} /></View>
        <Text style={s.headText}>선물을 고르는 중</Text>
      </View>
      {steps.map((step, i) => {
        const done = i < current, active = i === current;
        return (
          <View key={step.title} style={[s.step, i > current && s.later]}>
            <View style={s.rail}>
              {done ? <View style={s.doneDot}><Check size={12} color={c.white} strokeWidth={3} /></View>
                : active ? <Animated.View style={[s.activeDot, !reduced && { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }) }]} />
                  : <View style={s.waitDot} />}
              {i < steps.length - 1 && <View style={[s.line, done && s.lineDone]} />}
            </View>
            <View style={s.stepBody}>
              <Text style={[s.stepTitle, active && s.stepActive]}>{step.title}</Text>
              {!!step.detail && i <= current && <Text style={s.stepDetail}>{step.detail}</Text>}
            </View>
          </View>
        );
      })}
    </View>
  );
}

// After a recommendation: the grounds PASS used, taken from the conditions and memory it applied.
export function ChoiceSummary({ conditions, notes }: { conditions: Conditions; notes: string[] }) {
  const [open, setOpen] = useState(false);
  const understood = [
    conditions.recipients.join('·'),
    conditions.occasion,
    conditions.budget.amount_krw ? `${won(conditions.budget.amount_krw)} 이하${conditions.budget.shipping_included ? ' · 배송비 포함' : ''}` : null,
    ...conditions.preferences.filter(p => !p.startsWith('gender:') && !p.startsWith('age:')).map(conditionLabel),
  ].filter(Boolean).join(' · ');
  const kept = [...conditions.excluded_ingredients.map(v => `${v} 제외`), ...conditions.excluded_categories.map(v => `${conditionLabel(v)} 제외`)];
  const rows: [string, string][] = [
    ['이해한 조건', understood || '아직 정해진 조건이 없어요'],
    ...(notes.length ? [['기억해 둔 내용', notes.join(', ')] as [string, string]] : []),
    ...(kept.length ? [['반드시 지킨 조건', kept.join(', ')] as [string, string]] : []),
    ['고른 방법', notes.some(n => n.includes('좋아함')) ? '조건에 맞는 상품 중, 기억한 취향을 순위에 반영해 위에서 3개를 골랐어요' : '조건에 맞는 상품을 순위대로 비교해 위에서 3개를 골랐어요'],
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
  later: { opacity: 0.45 },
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
  summary: { marginHorizontal: 16, borderRadius: r.card, backgroundColor: c.white, paddingHorizontal: 16, paddingVertical: 4 },
  summaryHead: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 },
  summaryTitle: { flex: 1, fontFamily: f.bold, fontSize: 15, color: c.text },
  summaryRow: { paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border, gap: 2 },
  summaryLabel: { fontFamily: f.medium, fontSize: 13, color: c.muted },
  summaryValue: { fontFamily: f.regular, fontSize: 15, lineHeight: 22, color: c.text },
});
