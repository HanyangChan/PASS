import { normalizeConditions } from '../../../lib/condition-compat.mjs';
import { CATEGORY_NAMES } from '../../../lib/catalog.mjs';
import { validateState } from '../../../lib/llm.mjs';
import { applyOutcome, isAvoidancePreference, confidence, factsToConditions, mergeFacts, proposeFacts, PRIOR, RECALL_CONFIDENCE, validateFact } from '../../../lib/memory.mjs';
import { itemExclusionTerm, itemExclusionPreference } from '../../../baseline/src/vendor/product-exclusions.mjs';
import { decodeGifts } from '../storage.ts';
import { extract, initial } from '../../../lib/engine.mjs';
import { singleInitial } from '../../../lib/single-gift.mjs';
import { sameGrandchildRelation } from '../../../baseline/agents/a-router/parser.mjs';
import { conditionValue } from './conditionLabels.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CalendarEvent, ChatSession, Conditions, Gift } from '../domain.ts';

import { RELATIONS, relationOf } from '../../../lib/price-bands.mjs';
export { RELATIONS, relationOf };
export type Relation = '부모님' | '연인' | '친구' | '직장동료' | '아이' | '기타';
export type Person = { id: string; name: string; relation: Relation; created_at: string };
export type FactKind = 'preference' | 'excluded_category' | 'allergy' | 'profile';
export type SourceType = keyof typeof PRIOR;
export type MemoryFact = {
  id: string; person_id: string; kind: FactKind; value: string; polarity: 1 | -1; source_type: SourceType;
  alpha: number; beta: number; valid_from: string; valid_to: string | null; superseded_by: string | null;
};
export type GiftOutcome = 'unknown' | 'liked' | 'disliked';
export type GiftEvent = {
  id: string; person_id: string; occasion: string | null; product_id: string; snapshot: Gift;
  given_on: string; outcome: GiftOutcome; outcome_at: string | null;
};
export type Personalization = { persons: Person[]; facts: MemoryFact[]; giftEvents: GiftEvent[] };
type Uuid = () => string;

export const emptyPersonalization = (): Personalization => ({ persons: [], facts: [], giftEvents: [] });
const unique = (values: string[]) => [...new Set(values)];
const recipientAliases: Record<string, string> = {
  어머니: '어머니', 엄마: '어머니', 아버지: '아버지', 아빠: '아버지',
  부모님: '부모님', 처가: '처가', 교수님: '교수님', '직장 상사': '직장 상사', 친구: '친구',
  직장동료: '직장동료', '직장 동료': '직장동료', '회사 동료': '직장동료',
  // Listed so "친구" inside them is not read as a second, different person.
  여자친구: '여자친구', 여친: '여자친구', 남자친구: '남자친구', 남친: '남자친구',
  // In-laws and step-parents contain 어머니/아버지 but are different people ("시어머니" is not "어머니").
  시어머니: '시어머니', 시어머님: '시어머니', 시아버지: '시아버지', 시아버님: '시아버지', 시부모님: '시부모님',
  장모님: '장모님', 장인어른: '장인어른',
  새어머니: '새어머니', 새아버지: '새아버지', 외할머니: '외할머니', 외할아버지: '외할아버지',
};
// Stored person names count as recipients too, so "할머니" is recognised after it was remembered once.
export function recipientsInText(text: string, known: string[] = []) {
  const words: [string, string][] = [...Object.entries(recipientAliases), ...known.map(name => [name, name] as [string, string])];
  const hits = words.filter(([word]) => text.includes(word));
  // "여자친구" also contains "친구": a word inside a longer matched word is not a second person.
  return unique(hits.filter(([word]) => !hits.some(([other]) => other !== word && other.includes(word))).map(([, name]) => name));
}
export const canonicalRecipient = (name: string) => recipientAliases[name.trim()] ?? name.trim();
const canonicalRecipients = (names: string[]) => unique(names.map(canonicalRecipient));

const active = (fact: MemoryFact) => fact.valid_to == null;
export const personNamed = (data: Personalization, name: string) => data.persons.find(p => canonicalRecipient(p.name) === canonicalRecipient(name));
export const activeFacts = (data: Personalization, personId: string) => data.facts.filter(f => f.person_id === personId && active(f));
function ensurePerson(data: Personalization, name: string, now: string, uuid: Uuid): [Personalization, Person] {
  const existing = personNamed(data, name);
  if (existing) return [data, existing];
  if (data.persons.length >= 100) throw new Error('받는 사람은 100명까지 기억할 수 있어요. 기존 사람을 삭제한 뒤 다시 시도해주세요.');
  const canonical = canonicalRecipient(name);
  const person: Person = { id: uuid(), name: canonical, relation: relationOf(canonical) as Relation, created_at: now };
  return [{ ...data, persons: [person, ...data.persons] }, person];
}

// Facts confirmed by one turn: what the giver said about the single recipient is remembered for next time.
// `before` is the chat state before memory was applied; facts already remembered are not counted again,
// so recalling a memory into a new chat never raises its own confidence.
export function rememberTurn(data: Personalization, before: ChatSession, after: ChatSession, now: string, uuid: Uuid): Personalization {
  const known = after.state.recipients.length === 1 ? personNamed(data, after.state.recipients[0]) : undefined;
  const remembered = known ? activeFacts(data, known.id) : [];
  const proposals = proposeFacts(before, after).filter(p => !remembered.some(f => f.kind === p.kind && f.value === p.value && f.polarity === p.polarity));
  if (!proposals.length) return data;
  const [withPerson, person] = ensurePerson(data, after.state.recipients[0], now, uuid);
  const facts = mergeFacts(withPerson.facts, proposals.map(p => ({ ...p, id: uuid(), person_id: person.id })), now) as MemoryFact[];
  return { ...withPerson, facts };
}

// The giver corrects a remembered taste: the old fact is retired, the opposite one recorded.
export function flipFact(data: Personalization, id: string, now: string, uuid: Uuid): Personalization {
  const fact = data.facts.find(f => f.id === id && active(f));
  if (!fact || fact.kind !== 'preference' || itemExclusionTerm(fact.value)) return data;
  // mergeFacts retires the old fact (same value, opposite polarity) and records the new one.
  return { ...data, facts: mergeFacts(data.facts, [{ id: uuid(), person_id: fact.person_id, kind: fact.kind, value: fact.value, polarity: -fact.polarity, source_type: 'stated_by_giver' }], now) as MemoryFact[] };
}
// Deleting is the user's right: rows are removed, not retired.
export function deleteFact(data: Personalization, id: string): Personalization {
  return { ...data, facts: data.facts.filter(f => f.id !== id).map(f => f.superseded_by === id ? { ...f, superseded_by: null } : f) };
}
export function editFactValue(data: Personalization, id: string, label: string, now: string, uuid: Uuid): Personalization {
  const fact = data.facts.find(f => f.id === id && active(f));
  if (!fact) return data;
  const field = fact.kind === 'allergy' ? 'excluded_ingredients'
    : fact.kind === 'excluded_category' ? 'excluded_categories' : 'preferences';
  const value = itemExclusionTerm(fact.value) ? itemExclusionPreference(label.replace(/\s+제외$/, '')) : conditionValue(label.trim(), field);
  if (value === fact.value) return data;
  const proposal = { ...fact, id: uuid(), value, source_type: 'stated_by_giver' as const };
  try {
    validateFact(proposal);
  } catch {
    throw new Error('추천에서 사용할 수 있는 항목을 입력해주세요.');
  }
  const facts = mergeFacts(data.facts, [proposal], now) as MemoryFact[];
  return deleteFact({ ...data, facts }, id);
}
export function deletePerson(data: Personalization, id: string): Personalization {
  return { persons: data.persons.filter(p => p.id !== id), facts: data.facts.filter(f => f.person_id !== id), giftEvents: data.giftEvents.filter(e => e.person_id !== id) };
}
// The giver's calendar day, not the UTC one (KST evening is still "today").
const localDate = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function recordGift(data: Personalization, name: string, gift: Gift, occasion: string | null, now: string, uuid: Uuid): Personalization {
  const [withPerson, person] = ensurePerson(data, name, now, uuid);
  // Only what memory needs: the name to show and the category the reaction teaches.
  const snapshot: Gift = { id: gift.id, name: gift.name, category: gift.category, price: gift.price, description: '', icon: gift.icon, ...(gift.source ? { source: gift.source } : {}) };
  const event: GiftEvent = { id: uuid(), person_id: person.id, occasion, product_id: `${gift.source ?? 'prototype'}:${gift.id}`, snapshot, given_on: localDate(now), outcome: 'unknown', outcome_at: null };
  return { ...withPerson, giftEvents: [event, ...withPerson.giftEvents].slice(0, 200) };
}
// An outcome is recorded once; changing it later would count the same reaction twice.
export function setGiftOutcome(data: Personalization, id: string, outcome: 'liked' | 'disliked', now: string, uuid: Uuid): Personalization {
  const event = data.giftEvents.find(e => e.id === id);
  if (!event || event.outcome !== 'unknown') return data;
  const category = categoryKeys[event.snapshot.category] ?? event.snapshot.category;
  const facts = applyOutcome(data.facts, { id: uuid(), person_id: event.person_id, snapshot: { category }, outcome, outcome_at: now }) as MemoryFact[];
  return { ...data, facts, giftEvents: data.giftEvents.map(e => e.id === id ? { ...e, outcome, outcome_at: now } : e) };
}
export function deleteGift(data: Personalization, id: string): Personalization {
  return { ...data, giftEvents: data.giftEvents.filter(e => e.id !== id) };
}

const categoryKeys: Record<string, string> = { ...Object.fromEntries(Object.entries(CATEGORY_NAMES).map(([key, label]) => [label, key])), 과일: 'food', 한과: 'snack', 견과류: 'food', 차: 'coffee_tea', 커피: 'coffee_tea', 오일: 'food', 기름: 'food', 전통차: 'coffee_tea', '신선 과일': 'food', fruit: 'food', hangwa: 'snack', nuts: 'food', tea: 'coffee_tea', coffee: 'coffee_tea', oil: 'food' };
// Current explicit preferences outrank remembered ones. Allergies are never inferred from gifts.
// clientInference=false (agent mode) leaves reading tastes from the message to the server: its attribution
// knows whose taste a phrase is, a whole-message extract does not. It also leaves messages naming several
// people ("아빠랑 엄마 중에 한 분이…") to the server instead of switching recipients.
export function personalizeSession(session: ChatSession, data: Personalization, text = '', recipientsOverride?: string[], clientInference = true, recallCurrent = false) {
  const current = session.state.recipients;
  const found = recipientsInText(text, data.persons.map(p => p.name));
  if (current.length === 1 && found.length === 1 && sameGrandchildRelation(found[0], current[0])) found[0] = current[0];
  const mentioned = clientInference || found.length <= 1 ? found : [];
  const recipients = canonicalRecipients(recipientsOverride ?? (mentioned.length ? mentioned : session.state.recipients));
  const recall = JSON.stringify(recipients) !== JSON.stringify(canonicalRecipients(session.state.recipients));
  const prepared = switchRecipient(session, recipients);
  const state = normalizeConditions(prepared.state).state;
  const reasons: string[] = [];
  if (recipients.length !== 1) return { session: { state, issues: prepared.issues }, explicitState: state, reasons };
  const recipient = state.recipients[0];
  const explicit = clientInference ? (extract(text, initial()).patch as Partial<Conditions>).preferences : undefined;
  if (clientInference && explicit?.length) state.preferences = explicit;
  const explicitState = { ...state };
  const person = personNamed(data, recipient);
  if (person && (recall || recallCurrent)) {
    // Constraints (allergies, exclusions, profile) become conditions; tastes go to ranking via memoryContext.
    const before = JSON.stringify(state);
    Object.assign(state, factsToConditions(activeFacts(data, person.id), state));
    if (recall && (JSON.stringify(state) !== before || memoryContext(data, recipients)?.facts.some(f => f.polarity > 0 && f.confidence > RECALL_CONFIDENCE))) reasons.push(`${recipient}의 저장된 조건을 반영했어요.`);
  }
  validateState(state);
  return { session: { state, issues: prepared.issues }, explicitState, reasons };
}

// A mode change or reload can reuse this session. Persist what the user supplied,
// and recompute memory constraints only for modes that use them.
export function withoutRecalledConditions(session: ChatSession, effective: Conditions, explicit: Conditions, patch?: Partial<Pick<Conditions, 'preferences' | 'excluded_categories' | 'excluded_ingredients'>>): ChatSession {
  if (JSON.stringify(session.state.recipients) !== JSON.stringify(effective.recipients)) return session;
  const state = { ...session.state };
  for (const field of ['preferences', 'excluded_categories', 'excluded_ingredients'] as const) {
    const recalled = effective[field].filter(value => !explicit[field].includes(value) && !patch?.[field]?.includes(value));
    state[field] = state[field].filter(value => !recalled.includes(value));
  }
  return { ...session, state };
}

// What a chat request carries for ranking: this person's remembered tastes with confidence, and
// products given within the past year (lib/memory.mjs validateMemoryContext is the server-side contract).
export type MemoryContext = { facts: { kind: 'preference'; value: string; polarity: 1 | -1; source_type: SourceType; confidence: number }[]; given: string[] };
export function memoryContext(data: Personalization, recipients: string[], now = new Date().toISOString()): MemoryContext | null {
  const person = recipients.length === 1 ? personNamed(data, recipients[0]) : undefined;
  if (!person) return null;
  const facts = activeFacts(data, person.id).filter(f => f.kind === 'preference' && !isAvoidancePreference(f.value)).slice(0, 60)
    .map(f => ({ kind: 'preference' as const, value: f.value, polarity: f.polarity, source_type: f.source_type, confidence: Math.round(confidence(f) * 100) / 100 }));
  const since = Date.parse(now) - 365 * 864e5;
  const given = unique(data.giftEvents.filter(e => e.person_id === person.id && Date.parse(e.given_on) >= since).map(e => e.snapshot.id)).slice(0, 50);
  return facts.length || given.length ? { facts, given } : null;
}

// Even an LLM patch or condition editor cannot silently remove a remembered allergy.
export function protectRememberedAllergies(session: ChatSession, data: Personalization): ChatSession {
  const recipients = canonicalRecipients(session.state.recipients);
  const normalized = { ...session, state: { ...normalizeConditions(session.state).state, recipients } };
  const person = recipients.length === 1 ? personNamed(data, recipients[0]) : undefined;
  if (!person) return normalized;
  const allergies = activeFacts(data, person.id).filter(f => f.kind === 'allergy' && f.polarity === 1).map(f => f.value);
  const result = { ...normalized, state: { ...normalized.state, excluded_ingredients: unique([...normalized.state.excluded_ingredients, ...allergies]) } };
  validateState(result.state);
  return result;
}

export function switchRecipient(session: ChatSession, recipients: string[]): ChatSession {
  const names = canonicalRecipients(recipients);
  const oldNames = canonicalRecipients(session.state.recipients);
  if (JSON.stringify(names) === JSON.stringify(oldNames) || !oldNames.length) {
    return { ...structuredClone(session), state: { ...structuredClone(session.state), recipients: names } };
  }
  return { state: { ...structuredClone(session.state), recipients: names, preferences: [], excluded_categories: [], excluded_ingredients: [] }, issues: [] };
}

// A model must not silently change the explicit target, including when asked to change other conditions.
export function assertSameRecipient(request: ChatSession, response: ChatSession) {
  if (request.state.recipients.length && JSON.stringify(canonicalRecipients(request.state.recipients)) !== JSON.stringify(canonicalRecipients(response.state.recipients))) {
    throw new Error('받는 분을 정확히 확인하지 못했어요. 조건 편집에서 받는 분을 지정한 뒤 다시 시도해주세요.');
  }
}

export function recipientCalendar(recipients: string[], events: CalendarEvent[]) {
  if (recipients.length !== 1) return [];
  const recipient = canonicalRecipient(recipients[0]);
  const names = unique([recipient, ...Object.entries(recipientAliases).filter(([, value]) => value === recipient).map(([name]) => name)]);
  return events.filter(e => names.some(name => e.title.includes(name))).slice(0, 40).map(({ title, date, kind }) => ({ title: title.slice(0, 60), date, kind }));
}

// ── Storage ────────────────────────────────────────────────────────────────
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string');
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
export function decodePersonalization(raw: string | null): Personalization {
  if (!raw) return emptyPersonalization();
  const data = JSON.parse(raw) as Personalization;
  if (!data || !Array.isArray(data.persons) || !Array.isArray(data.facts) || !Array.isArray(data.giftEvents) ||
    data.persons.length > 100 || data.facts.length > 5000 || data.giftEvents.length > 200 ||
    data.persons.some(p => !p || !text(p.id) || !text(p.name) || !(RELATIONS as readonly string[]).includes(p.relation) || !text(p.created_at)) ||
    data.facts.some(f => !f || !text(f.id) || !data.persons.some(p => p.id === f.person_id) || !Number.isInteger(f.alpha) || !Number.isInteger(f.beta) || f.alpha < 1 || f.beta < 1 || !text(f.valid_from)) ||
    data.giftEvents.some(e => !e || !text(e.id) || !data.persons.some(p => p.id === e.person_id) || !['unknown', 'liked', 'disliked'].includes(e.outcome) || !text(e.given_on) || !text(e.product_id))) throw new Error('받는 사람 기억을 읽을 수 없어요.');
  for (const fact of data.facts) validateFact(fact);
  if (new Set(data.persons.map(p => p.name)).size !== data.persons.length || new Set([...data.persons, ...data.facts, ...data.giftEvents].map(x => x.id)).size !== data.persons.length + data.facts.length + data.giftEvents.length) throw new Error('받는 사람 기억의 식별자가 중복돼요.');
  if (decodeGifts(JSON.stringify(data.giftEvents.map(e => e.snapshot))).length !== data.giftEvents.length) throw new Error('선물 기록의 상품 정보가 올바르지 않아요.');
  for (const person of data.persons) {
    const facts = activeFacts(data, person.id);
    if (new Set(facts.map(f => `${f.kind}:${f.value}`)).size !== facts.length) throw new Error('같은 기억이 두 번 활성화되어 있어요.');
  }
  return data;
}

// v1 kept one condition snapshot per recipient plus reported purchases; each becomes v2 facts and gift events.
type V1 = { memories: { recipient: string; preferences: string[]; excluded_categories: string[]; excluded_ingredients: string[]; updatedAt: string }[]; purchases: { id: string; recipient: string; gift: Gift; feedback: GiftOutcome; recordedAt: string }[] };
export function migrateV1(raw: string, uuid: Uuid): Personalization {
  const old = JSON.parse(raw) as V1;
  if (!old || !Array.isArray(old.memories) || !Array.isArray(old.purchases)) throw new Error('이전 개인화 기록을 읽을 수 없어요.');
  let data = emptyPersonalization();
  for (const memory of old.memories) {
    if (!text(memory?.recipient) || !strings(memory.preferences) || !strings(memory.excluded_categories) || !strings(memory.excluded_ingredients)) continue;
    const at = text(memory.updatedAt) ? memory.updatedAt : new Date(0).toISOString();
    const state = { ...singleInitial(), recipients: [canonicalRecipient(memory.recipient)], preferences: memory.preferences, excluded_categories: memory.excluded_categories, excluded_ingredients: memory.excluded_ingredients };
    data = rememberTurn(data, { state: singleInitial(), issues: [] }, { state: normalizeConditions(state).state, issues: [] }, at, uuid);
  }
  for (const purchase of [...old.purchases].reverse()) {
    if (!text(purchase?.recipient) || !purchase.gift || !text(purchase.recordedAt)) continue;
    data = recordGift(data, purchase.recipient, purchase.gift, null, purchase.recordedAt, uuid);
    if (purchase.feedback === 'liked' || purchase.feedback === 'disliked') data = setGiftOutcome(data, data.giftEvents[0].id, purchase.feedback, purchase.recordedAt, uuid);
  }
  return data;
}

export type PersonalizationRepository = { load(): Promise<Personalization>; save(data: Personalization): Promise<void> };
type KeyValue = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };
export function createPersonalizationRepository(storage: KeyValue, owner: string | null, uuid: Uuid): PersonalizationRepository {
  const scope = owner ? `account:${owner}` : 'guest';
  const key = `pass.personalization.v2.${scope}`;
  let loaded = false;
  let writes = Promise.resolve();
  return {
    async load() {
      loaded = false; await writes;
      const raw = await storage.getItem(key);
      const legacy = raw === null ? await storage.getItem(`pass.personalization.v1.${scope}`) : null;
      const data = legacy ? migrateV1(legacy, uuid) : decodePersonalization(raw);
      loaded = true;
      return data;
    },
    save(data) {
      if (!loaded) return Promise.reject(new Error('먼저 받는 사람 기억을 불러와주세요.'));
      let snapshot: string;
      try { snapshot = JSON.stringify(decodePersonalization(JSON.stringify(data))); }
      catch (error) { return Promise.reject(error); }
      const task = writes.then(() => storage.setItem(key, snapshot));
      writes = task.catch(() => {});
      return task;
    },
  };
}

// Signed-in memory lives in Supabase (person, memory_fact, gift_event; RLS limits rows to the owner).
// Each save sends only rows that changed since the last acknowledged save.
export function createCloudPersonalization(client: SupabaseClient, owner: string): PersonalizationRepository {
  let previous = emptyPersonalization();
  let loaded = false;
  let writes = Promise.resolve();
  const check = (result: { error: { message: string } | null }) => { if (result.error) throw new Error(result.error.message); };
  const rows = async <T,>(table: string) => {
    const result = await client.from(table).select('*').eq('user_id', owner).limit(5000);
    check(result);
    return (result.data ?? []) as (T & { user_id?: string })[];
  };
  const strip = <T extends { user_id?: string },>({ user_id: _owner, ...row }: T) => row;
  async function sync(table: string, before: { id: string }[], after: { id: string }[]) {
    const old = new Map(before.map(row => [row.id, JSON.stringify(row)]));
    // Retire rows first: the one-active-fact index must never see the old and new fact active together.
    const changed = after.filter(row => old.get(row.id) !== JSON.stringify(row))
      .sort((a, b) => Number('valid_to' in b && b.valid_to != null) - Number('valid_to' in a && a.valid_to != null));
    if (changed.length) check(await client.from(table).upsert(changed.map(row => ({ ...row, user_id: owner })), { onConflict: 'id' }));
    const removed = before.filter(row => !after.some(next => next.id === row.id)).map(row => row.id);
    if (removed.length) check(await client.from(table).delete().eq('user_id', owner).in('id', removed));
  }
  return {
    async load() {
      loaded = false; await writes;
      const [persons, facts, giftEvents] = await Promise.all([rows<Person>('person'), rows<MemoryFact>('memory_fact'), rows<GiftEvent>('gift_event')]);
      const data = decodePersonalization(JSON.stringify({
        persons: persons.map(p => ({ id: p.id, name: p.name, relation: p.relation, created_at: p.created_at })),
        facts: facts.map(strip), giftEvents: giftEvents.map(strip),
      }));
      previous = data; loaded = true;
      return data;
    },
    save(data) {
      if (!loaded) return Promise.reject(new Error('먼저 받는 사람 기억을 불러와주세요.'));
      let next: Personalization;
      try { next = decodePersonalization(JSON.stringify(data)); }
      catch (error) { return Promise.reject(error); }
      const task = writes.then(async () => {
        // Parents before children on insert; children go with their person on delete (on delete cascade).
        await sync('person', previous.persons, next.persons);
        await sync('memory_fact', previous.facts.filter(f => next.persons.some(p => p.id === f.person_id)), next.facts);
        await sync('gift_event', previous.giftEvents.filter(e => next.persons.some(p => p.id === e.person_id)), next.giftEvents);
        previous = next;
      });
      writes = task.catch(() => {});
      return task;
    },
  };
}
