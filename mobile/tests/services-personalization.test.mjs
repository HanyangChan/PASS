import test from 'node:test';
import assert from 'node:assert/strict';
import { singleTurn, singleInitial } from '../../lib/single-gift.mjs';
import { recommend, extract } from '../../lib/engine.mjs';
import { engineState } from '../../lib/single-gift.mjs';
import { confidence } from '../../lib/memory.mjs';
import {
  createPersonalizationRepository, createCloudPersonalization, emptyPersonalization, rememberTurn, personalizeSession, protectRememberedAllergies,
  decodePersonalization, switchRecipient, assertSameRecipient, recordGift, setGiftOutcome, flipFact, deleteFact, editFactValue, deletePerson, activeFacts, personNamed,
  migrateV1, recipientsInText, relationOf, memoryContext, withoutRecalledConditions,
} from '../src/services/personalization.ts';
import { isSharedMemoryId, sharedCoworkerGift, withSharedMemory } from '../src/services/sharedMemory.ts';

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const session = () => ({ state: singleInitial(), issues: [] });
const said = (data, recipient, conditions, now = '2026-10-14T00:00:00Z') =>
  rememberTurn(data, session(), { state: { ...singleInitial(), recipients: [recipient], ...conditions }, issues: [] }, now, uuid);
const memory = () => said(emptyPersonalization(), '어머니', { preferences: ['less_sweet'], excluded_ingredients: ['땅콩'] });
const gift = (id, category) => ({ id, name: id, category, price: 30000, description: '', icon: 'gift' });
const liked = (recipient, category, outcome = 'liked') => {
  const data = recordGift(emptyPersonalization(), recipient, gift('g', category), null, '2026-10-14T00:00:00Z', uuid);
  return setGiftOutcome(data, data.giftEvents[0].id, outcome, '2026-10-20T00:00:00Z', uuid);
};
const storage = (values = new Map()) => ({ values, getItem: async key => values.get(key) ?? null, setItem: async (key, value) => { values.set(key, value); } });

test('new chat recalls only the exact recipient and does not reuse budget', () => {
  const result = personalizeSession(session(), memory(), '엄마 생신 선물 5만원');
  assert.deepEqual(result.session.state.recipients, ['어머니']);
  assert.deepEqual(result.session.state.excluded_ingredients, ['땅콩']);
  assert.deepEqual(result.session.state.preferences, ['less_sweet']);
  assert.equal(result.session.state.budget.amount_krw, null);
  assert.deepEqual(result.reasons, ['어머니의 저장된 조건을 반영했어요.']);
  assert.deepEqual(personalizeSession(session(), memory(), '친구 선물').session.state.excluded_ingredients, []);
  assert.deepEqual(personalizeSession(session(), memory(), '부모님 선물').session.state.excluded_ingredients, []);
});
test('empty memory leaves the request exactly as before', () => {
  for (const text of ['엄마 생신 선물 5만원', '친구에게 차 추천', '선물 추천', '엄마와 친구 선물']) {
    const result = personalizeSession(session(), emptyPersonalization(), text);
    assert.deepEqual(result.reasons, []);
    assert.deepEqual(protectRememberedAllergies(result.session, emptyPersonalization()), result.session);
  }
});
test('accounts see the same default preferences and gift while their own facts take precedence', () => {
  const first = said(emptyPersonalization(), '친구', { excluded_categories: ['coffee_tea'] });
  const second = emptyPersonalization();
  const a = withSharedMemory(first), b = withSharedMemory(second);
  assert.equal(b.persons.length, 2);
  assert.deepEqual(withSharedMemory(b), b);
  assert.deepEqual(activeFacts(a, personNamed(a, '친구').id).map(f => f.kind), ['excluded_category']);
  assert.deepEqual(memoryContext(b, ['친구']).facts.map(f => f.value), ['category:coffee_tea']);
  assert.deepEqual(memoryContext(b, ['직장 동료']).facts.map(f => f.value), ['category:stationery']);
  assert.deepEqual(a.giftEvents[0].snapshot, sharedCoworkerGift.snapshot);
  assert.deepEqual(b.giftEvents[0].snapshot, sharedCoworkerGift.snapshot);
  assert.ok(!first.facts.some(f => isSharedMemoryId(f.id)));
  assert.deepEqual(second, emptyPersonalization());
  assert.notEqual(a.facts, b.facts);
});
test('changing recipient removes previous recipient conditions and unresolved questions', () => {
  const mom = personalizeSession(session(), memory(), '엄마 선물').session;
  mom.issues = ['피해야 할 성분을 알려주세요.'];
  const friend = personalizeSession(mom, memory(), '친구 선물').session;
  assert.deepEqual(friend.state.excluded_ingredients, []);
  assert.deepEqual(friend.state.preferences, []);
  assert.deepEqual(friend.issues, []);
});
test('ambiguous or multiple recipients do not recall a single person memory', () => {
  assert.equal(personalizeSession(session(), memory(), '선물 추천').reasons.length, 0);
  assert.equal(personalizeSession(session(), memory(), '엄마와 친구 선물').reasons.length, 0);
});
test('remembered allergies survive a patch and incomplete products still block recommendations', () => {
  const patched = { state: { ...singleInitial(), recipients: ['어머니'] }, issues: [] };
  const protectedSession = protectRememberedAllergies(patched, memory());
  assert.deepEqual(protectedSession.state.excluded_ingredients, ['땅콩']);
  assert.equal(recommend([], engineState(protectedSession.state)).status, 'no_match');
  assert.deepEqual(patched.state.excluded_ingredients, []);
});
test('later turns cannot clear a remembered allergy; tastes are confirmed, not duplicated', () => {
  const again = said(memory(), '어머니', { preferences: ['less_sweet'] }, '2026-11-01T00:00:00Z');
  const person = personNamed(again, '엄마');
  const facts = activeFacts(again, person.id);
  assert.deepEqual(facts.map(f => `${f.kind}:${f.value}`).sort(), ['allergy:땅콩', 'preference:less_sweet']);
  assert.equal(facts.find(f => f.value === 'less_sweet').alpha, 3, 'a recalled fact is not re-counted');
  assert.deepEqual(extract('엄마 선물', singleInitial()).patch.recipients, ['어머니']);
  assert.equal(said(memory(), '어머니', {}).facts.length, 2);
});
test('a taste stated in the message is remembered even though the app applied it before sending', () => {
  const base = session();
  const request = personalizeSession(base, emptyPersonalization(), '엄마 생신 선물, 꽃 좋아하시고 땅콩 알레르기 있어').session;
  assert.deepEqual(request.state.preferences, ['category:flower']);
  const reply = { ...request, state: { ...request.state, excluded_ingredients: ['땅콩'] } };
  const data = rememberTurn(emptyPersonalization(), base, reply, '2026-12-01T00:00:00Z', uuid);
  assert.deepEqual(activeFacts(data, data.persons[0].id).map(f => `${f.kind}:${f.value}`).sort(), ['allergy:땅콩', 'preference:category:flower']);
  // The next chat recalls both; sending it does not re-store them.
  const next = personalizeSession(session(), data, '엄마 설 선물');
  assert.equal(rememberTurn(data, session(), next.session, '2027-01-01T00:00:00Z', uuid), data);
});
test('a turn with open questions or several recipients remembers nothing', () => {
  const data = memory();
  assert.equal(rememberTurn(data, session(), { state: { ...singleInitial(), recipients: ['어머니'], preferences: ['category:flower'] }, issues: ['확인 질문'] }, '2026-11-01T00:00:00Z', uuid), data);
  assert.equal(rememberTurn(data, session(), { state: { ...singleInitial(), recipients: ['어머니', '친구'], preferences: ['category:flower'] }, issues: [] }, '2026-11-01T00:00:00Z', uuid), data);
});

test('confirmed chat exclusions and likes persist while recalled conditions stay out of the saved chat', async () => {
  const owner = '민수';
  const prior = { state: { ...singleInitial(), recipients: [owner] }, issues: [] };
  const at = '2026-12-01T00:00:00Z';
  const learned = { ...prior, state: { ...prior.state, preferences: ['category:toy', 'avoid_item:마카롱'], excluded_ingredients: ['우유'] } };
  const data = rememberTurn(emptyPersonalization(), prior, learned, at, uuid);
  assert.deepEqual(activeFacts(data, data.persons[0].id).map(f => f.value), ['category:toy', 'avoid_item:마카롱', '우유']);
  assert.deepEqual(decodePersonalization(JSON.stringify(data)), data);
  assert.deepEqual(memoryContext(data, [owner], at).facts.map(f => f.value), ['category:toy']);
  const recall = personalizeSession(prior, data, '', undefined, false, true);
  assert.deepEqual(recall.session.state.preferences, ['avoid_item:마카롱']);
  assert.deepEqual(recall.session.state.excluded_ingredients, ['우유']);
  assert.deepEqual(withoutRecalledConditions(recall.session, recall.session.state, recall.explicitState), prior);
  const excluded = { ...prior, state: { ...prior.state, excluded_categories: ['toy'] } };
  const updated = rememberTurn(data, prior, excluded, '2026-12-02T00:00:00Z', uuid);
  assert.deepEqual(activeFacts(updated, data.persons[0].id).map(f => f.value), ['avoid_item:마카롱', '우유', 'toy']);
});

test('a changed drink taste replaces the old memory without removing other tastes', () => {
  const saved = said(emptyPersonalization(), '친구', { preferences: ['category:coffee_tea', 'type:tea', 'type:coffee', 'category:stationery'] });
  const updated = said(saved, '친구', { preferences: ['avoid_item:차'] }, '2026-12-02T00:00:00Z');
  const facts = activeFacts(updated, updated.persons[0].id);
  assert.deepEqual(facts.map(fact => fact.value), ['category:coffee_tea', 'type:coffee', 'category:stationery', 'avoid_item:차']);
  assert.deepEqual(decodePersonalization(JSON.stringify(updated)), updated);
});
test('gift reactions move confidence; remembered category tastes rank softly instead of filtering', () => {
  const friend = personalizeSession(session(), liked('친구', '과일'), '친구 선물');
  assert.deepEqual(friend.session.state.preferences, [], 'a remembered taste never becomes a filter');
  assert.deepEqual(friend.reasons, ['친구의 저장된 조건을 반영했어요.']);
  assert.deepEqual(memoryContext(liked('친구', '과일'), ['친구'], '2026-11-01T00:00:00Z').facts, [{ kind: 'preference', value: 'category:food', polarity: 1, source_type: 'observed_outcome', confidence: 0.8 }]);
  assert.deepEqual(personalizeSession(session(), liked('친구', '과일'), '친구 차로 추천').session.state.preferences, ['category:coffee_tea', 'type:tea']);
  assert.equal(memoryContext(liked('친구', '과일', 'disliked'), ['친구'], '2026-11-01T00:00:00Z').facts[0].polarity, -1);
  assert.deepEqual(personalizeSession(session(), liked('친구', '과일', 'disliked'), '친구 선물').reasons, []);
  const flower = said(emptyPersonalization(), '어머니', { preferences: ['category:flower'] });
  const given = recordGift(flower, '엄마', gift('rose', 'flower'), '생신', '2026-12-01T00:00:00Z', uuid);
  const reacted = setGiftOutcome(given, given.giftEvents[0].id, 'liked', '2026-12-10T00:00:00Z', uuid);
  assert.equal(confidence(reacted.facts[0]).toFixed(2), '0.67');
  const local = recordGift(flower, '엄마', { ...gift('photo', 'flower'), image: 'http://localhost:8788/a.webp', description: '긴 설명' }, null, '2026-12-01T00:00:00Z', uuid);
  assert.doesNotThrow(() => decodePersonalization(JSON.stringify(local)), 'a gift with a local photo can still be recorded');
  assert.equal(local.giftEvents[0].snapshot.image, undefined);
  assert.equal(setGiftOutcome(reacted, reacted.giftEvents[0].id, 'disliked', '2026-12-11T00:00:00Z', uuid), reacted, 'an outcome is recorded once');
  const twiceDisliked = [1, 2].reduce(data => { const d = recordGift(data, '엄마', gift(`x${n}`, 'flower'), null, '2026-12-01T00:00:00Z', uuid); return setGiftOutcome(d, d.giftEvents[0].id, 'disliked', '2026-12-02T00:00:00Z', uuid); }, flower);
  assert.ok(confidence(twiceDisliked.facts[0]) < 0.5);
  assert.equal(memoryContext(twiceDisliked, ['엄마'], '2026-12-03T00:00:00Z').facts[0].confidence, 0.43);
  assert.deepEqual(memoryContext(twiceDisliked, ['엄마'], '2026-12-03T00:00:00Z').given.length, 2);
  assert.equal(memoryContext(twiceDisliked, ['엄마'], '2028-01-01T00:00:00Z').given.length, 0, 'only the past year of gifts is sent');
  assert.equal(memoryContext(twiceDisliked, ['엄마', '친구']), null);
});
test('the giver can correct, delete a fact, or delete a whole person', () => {
  const data = memory();
  const person = personNamed(data, '어머니');
  const taste = activeFacts(data, person.id).find(f => f.kind === 'preference');
  const flipped = flipFact(data, taste.id, '2026-11-01T00:00:00Z', uuid);
  const now = activeFacts(flipped, person.id).find(f => f.value === 'less_sweet');
  assert.equal(now.polarity, -1);
  assert.equal(flipped.facts.find(f => f.id === taste.id).superseded_by, now.id);
  assert.deepEqual(personalizeSession(session(), flipped, '엄마 선물').session.state.preferences, []);
  const allergy = activeFacts(data, person.id).find(f => f.kind === 'allergy');
  assert.deepEqual(personalizeSession(session(), deleteFact(data, allergy.id), '엄마 선물').session.state.excluded_ingredients, []);
  assert.deepEqual(deletePerson(recordGift(data, '엄마', gift('a', '차'), null, '2026-11-01T00:00:00Z', uuid), person.id), emptyPersonalization());
});
test('the giver can replace a remembered allergen and the next chat recalls the correction', () => {
  const data = memory();
  const fact = data.facts.find(item => item.kind === 'allergy');
  const now = '2026-11-01T00:00:00Z';
  assert.throws(() => editFactValue(data, fact.id, '미정', now, uuid), /추천에서 사용할 수 있는 항목/);
  const edited = editFactValue(data, fact.id, '견과류', now, uuid);
  assert.deepEqual(personalizeSession(session(), edited, '엄마 선물').session.state.excluded_ingredients, ['견과류']);
  assert.equal(edited.facts.some(item => item.id === fact.id), false);
});
test('stored person names are recognised and relations are guessed conservatively', () => {
  const data = said(emptyPersonalization(), '할머니', { excluded_ingredients: ['우유'] });
  assert.equal(personNamed(data, '할머니').relation, '부모님');
  assert.deepEqual(personalizeSession(session(), data, '할머니 칠순 선물').session.state.excluded_ingredients, ['우유']);
  assert.deepEqual(recipientsInText('여친 선물'), ['여자친구']);
  assert.deepEqual(recipientsInText('남자친구 선물', ['남자친구']), ['남자친구']);
  assert.deepEqual([relationOf('여자친구'), relationOf('팀장님'), relationOf('조카'), relationOf('민수')], ['연인', '직장동료', '아이', '기타']);
});
test('recipient profile tags are remembered and restored without overriding a stated profile', () => {
  const data = said(emptyPersonalization(), '조카', { preferences: ['gender:male', 'age:child'] });
  assert.deepEqual(activeFacts(data, personNamed(data, '조카').id).map(f => f.kind), ['profile', 'profile']);
  assert.deepEqual(personalizeSession(session(), data, '조카 선물').session.state.preferences.sort(), ['age:child', 'gender:male']);
  const corrected = said(data, '조카', { preferences: ['gender:female', 'age:child'] }, '2026-11-01T00:00:00Z');
  assert.deepEqual(activeFacts(corrected, personNamed(corrected, '조카').id).map(f => f.value).sort(), ['age:child', 'gender:female']);
});
test('accounts and guest have separate storage and failed loads cannot overwrite data', async () => {
  const store = storage();
  const alice = createPersonalizationRepository(store, 'alice', uuid);
  await assert.rejects(alice.save(memory()));
  await alice.load(); await alice.save(memory());
  assert.equal((await createPersonalizationRepository(store, 'alice', uuid).load()).persons.length, 1);
  assert.deepEqual(await createPersonalizationRepository(store, 'bob', uuid).load(), emptyPersonalization());
  assert.deepEqual(await createPersonalizationRepository(store, null, uuid).load(), emptyPersonalization());
  const broken = createPersonalizationRepository({ ...store, getItem: async () => '{' }, 'alice', uuid);
  await assert.rejects(broken.load()); await assert.rejects(broken.save(emptyPersonalization()));
  assert.throws(() => decodePersonalization('{"persons":[null],"facts":[],"giftEvents":[]}'));
});
test('writes are snapshots and a failed save does not poison subsequent writes', async () => {
  let fail = true;
  const values = [];
  const repo = createPersonalizationRepository({ getItem: async () => null, setItem: async (_, value) => { if (fail) { fail = false; throw Error('offline'); } values.push(value); } }, null, uuid);
  await repo.load(); await assert.rejects(repo.save(memory()));
  const data = memory(); const saved = repo.save(data); data.persons = [];
  await saved; assert.equal(JSON.parse(values[0]).persons.length, 1);
});
test('invalid stored facts and duplicate active facts fail closed', async () => {
  const invalid = memory(); invalid.facts[0] = { ...invalid.facts[0], value: 'unsupported' };
  assert.throws(() => decodePersonalization(JSON.stringify(invalid)));
  const duplicate = memory(); duplicate.facts.push({ ...duplicate.facts[0], id: uuid() });
  assert.throws(() => decodePersonalization(JSON.stringify(duplicate)));
  let written = false;
  const repo = createPersonalizationRepository({ getItem: async () => null, setItem: async () => { written = true; } }, 'a', uuid);
  await repo.load(); await assert.rejects(repo.save(invalid)); assert.equal(written, false);
});
test('v1 device memory migrates once into persons, facts and gift events', async () => {
  const v1 = JSON.stringify({
    memories: [{ recipient: '엄마', preferences: ['category:tea'], excluded_categories: ['nuts'], excluded_ingredients: ['우유'], updatedAt: '2026-10-01T00:00:00Z' }],
    purchases: [{ id: 'p', recipient: '친구', gift: gift('fruit', '과일'), feedback: 'liked', source: 'user_reported', recordedAt: '2026-10-02T00:00:00Z' }],
  });
  const store = storage(new Map([['pass.personalization.v1.guest', v1]]));
  const data = await createPersonalizationRepository(store, null, uuid).load();
  assert.deepEqual(data.persons.map(p => p.name).sort(), ['어머니', '친구']);
  const mom = personalizeSession(session(), data, '엄마 선물').session.state;
  assert.deepEqual(new Set(mom.excluded_ingredients), new Set(['우유', '견과류']));
  assert.deepEqual(memoryContext(data, ['어머니']).facts.map(f => f.value), ['category:coffee_tea']);
  assert.deepEqual(memoryContext(data, ['친구'], '2026-11-01T00:00:00Z').facts.map(f => [f.value, f.source_type]), [['category:food', 'observed_outcome']]);
  assert.equal(data.giftEvents[0].outcome, 'liked');
  assert.equal(migrateV1('{"memories":[],"purchases":[]}', uuid).persons.length, 0);
});
test('remembered tastes reorder within the hard budget and exclusions of the same ranking path', () => {
  const data = liked('친구', '과일');
  const candidate = (id, category, price) => ({ id, name: id, category, price_krw: price, shipping_fee_per_set_krw: 0, stock_sets: 1, sweetness: 'unsweetened' });
  const catalog = [candidate('tea', 'coffee_tea', 10000), candidate('fruit', 'food', 20000), candidate('expensive', 'food', 60000)];
  const prepared = personalizeSession({ state: { ...singleInitial(), budget: { amount_krw: 30000, shipping_included: true } }, issues: [] }, data, '친구 선물').session;
  const ranking = memory => ({ memory: memoryContext(memory, ['친구'], '2026-11-01T00:00:00Z') });
  assert.deepEqual(recommend(catalog, engineState(prepared.state), ranking(data)).items.map(p => p.id), ['fruit', 'tea']);
  assert.equal(recommend(catalog, engineState(prepared.state), ranking(data)).items[0].memory_source, 'observed_outcome');
  prepared.state.excluded_categories = ['food'];
  assert.deepEqual(recommend(catalog, engineState(prepared.state), ranking(data)).items.map(p => p.id), ['tea']);
  const neutral = personalizeSession(session(), liked('친구', '과일', 'disliked'), '친구 선물').session;
  assert.equal(recommend(catalog, engineState(neutral.state), ranking(liked('친구', '과일', 'disliked'))).items[0].id, 'tea');
});
test('memory defaults do not reappear after explicit cancellation during the same conversation', () => {
  const data = said(emptyPersonalization(), '어머니', { preferences: ['less_sweet'], excluded_categories: ['nuts'] });
  const initial = personalizeSession(session(), data, '엄마 선물').session;
  const cancelled = singleTurn(initial, '단맛 조건 취소하고 견과류 포함해도 돼', []).session;
  assert.deepEqual(cancelled.state.preferences, []);
  const followup = personalizeSession(cancelled, data, '예산 5만원').session;
  assert.deepEqual(followup.state.preferences, []);
  assert.deepEqual(personalizeSession(session(), data, '엄마 선물').session.state.preferences, ['less_sweet']);
});
test('condition editor target override recalls the new recipient even without free text', () => {
  const edited = personalizeSession({ state: { ...singleInitial(), recipients: ['친구'] }, issues: [] }, memory(), '', ['엄마']);
  assert.deepEqual(edited.session.state.recipients, ['어머니']);
  assert.deepEqual(edited.session.state.excluded_ingredients, ['땅콩']);
  assert.equal(edited.reasons.length, 1);
});
test('recipient changes through condition editing also clear the previous person constraints', () => {
  const mom = personalizeSession(session(), memory(), '엄마 선물').session;
  const edited = personalizeSession(switchRecipient(mom, ['친구']), memory());
  assert.deepEqual(edited.session.state.excluded_ingredients, []);
  assert.deepEqual(edited.reasons, []);
});
test('choosing the first recipient preserves earlier exclusions and unresolved allergy questions', () => {
  const unscoped = { state: { ...singleInitial(), excluded_ingredients: ['땅콩'] }, issues: ['피해야 할 성분을 알려주세요.'] };
  const selected = personalizeSession(unscoped, emptyPersonalization(), '엄마 선물').session;
  assert.deepEqual(selected.state.excluded_ingredients, ['땅콩']);
  assert.deepEqual(selected.issues, unscoped.issues);
});
test('aliases resolve to one person and models cannot silently switch the recipient', () => {
  const data = said(emptyPersonalization(), '엄마', { excluded_ingredients: ['땅콩'] });
  assert.equal(data.persons[0].name, '어머니');
  const response = { state: { ...singleInitial(), recipients: ['엄마'] }, issues: [] };
  const safe = protectRememberedAllergies(response, data);
  assert.deepEqual(safe.state.excluded_ingredients, ['땅콩']);
  assert.doesNotThrow(() => assertSameRecipient(safe, response));
  assert.throws(() => assertSameRecipient(safe, { state: { ...singleInitial(), recipients: ['친구'] }, issues: [] }), /받는 분/);
});
test('memory capacity does not silently evict a previously saved person', () => {
  let data = emptyPersonalization();
  for (let i = 0; i < 100; i++) data = said(data, `대상 ${i}`, { excluded_ingredients: ['땅콩'] });
  assert.throws(() => said(data, '새 대상', { excluded_ingredients: ['우유'] }), /100명/);
  assert.doesNotThrow(() => said(data, '대상 0', { excluded_ingredients: ['우유'] }));
});

// Supabase stand-in: enough of the query builder for select/upsert/delete with owner filters.
function cloud() {
  const tables = { person: [], memory_fact: [], gift_event: [] }, writes = [];
  const client = { from(table) {
    let op = 'select', payload, filters = [];
    const q = {
      select() { return q; }, limit() { return q; },
      eq(k, v) { filters.push(r => r[k] === v); return q; },
      in(k, vs) { filters.push(r => vs.includes(r[k])); return q; },
      upsert(rows) { op = 'upsert'; payload = structuredClone(rows); return q; },
      delete() { op = 'delete'; return q; },
      then(resolve) {
        writes.push([table, op, payload?.map(r => r.id)]);
        if (op === 'upsert') for (const row of payload) {
          // The partial unique index: one active fact per person, kind and value.
          if (table === 'memory_fact' && row.valid_to == null && tables.memory_fact.some(f => f.id !== row.id && f.valid_to == null && f.person_id === row.person_id && f.kind === row.kind && f.value === row.value)) return resolve({ error: { message: 'duplicate active fact' } });
          const i = tables[table].findIndex(r => r.id === row.id); if (i >= 0) tables[table][i] = row; else tables[table].push(row);
        }
        if (op === 'delete') { const gone = tables[table].filter(r => filters.every(f => f(r))).map(r => r.id); tables[table] = tables[table].filter(r => !gone.includes(r.id)); if (table === 'person') for (const t of ['memory_fact', 'gift_event']) tables[t] = tables[t].filter(r => !gone.includes(r.person_id)); }
        resolve({ data: structuredClone(tables[table].filter(r => filters.every(f => f(r)))), error: null });
      },
    };
    return q;
  } };
  return { tables, writes, client };
}
test('signed-in memory syncs only changed rows and retires before it inserts', async () => {
  const c = cloud(), repo = createCloudPersonalization(c.client, 'owner');
  await assert.rejects(repo.save(memory()));
  await repo.load();
  const data = memory();
  await repo.save(data);
  assert.equal(c.tables.person.length, 1); assert.equal(c.tables.memory_fact.length, 2);
  assert.ok(c.tables.memory_fact.every(f => f.user_id === 'owner'));
  c.writes.length = 0;
  const flipped = flipFact(data, activeFacts(data, data.persons[0].id).find(f => f.kind === 'preference').id, '2026-11-01T00:00:00Z', uuid);
  await repo.save(flipped);
  assert.deepEqual(c.writes.map(([table, op, ids]) => [table, op, ids?.length]), [['memory_fact', 'upsert', 2]]);
  const reloaded = await createCloudPersonalization(c.client, 'owner').load();
  assert.deepEqual(reloaded, decodePersonalization(JSON.stringify(flipped)));
  await repo.save(deletePerson(flipped, flipped.persons[0].id));
  assert.deepEqual([c.tables.person.length, c.tables.memory_fact.length], [0, 0]);
  assert.deepEqual(await createCloudPersonalization(c.client, 'someone-else').load(), emptyPersonalization());
});

// QA 2026-12-15: "시어머니 설 선물" was read as 어머니 by the app and as 시어머니 by the server, so the
// recipient check rejected every answer ("받는 분을 정확히 확인하지 못했어요").
test('in-law and step-parent words are their own recipients, not 어머니/아버지', () => {
  assert.deepEqual(recipientsInText('시어머니 설 선물 7만원'), ['시어머니']);
  assert.deepEqual(recipientsInText('시아버님 생신'), ['시아버지']);
  assert.deepEqual(recipientsInText('장인어른 생신 선물'), ['장인어른']);
  assert.deepEqual(recipientsInText('장모님 선물'), ['장모님']);
  assert.deepEqual(recipientsInText('엄마 생신'), ['어머니']);
  assert.deepEqual(recipientsInText('장인 정신이 담긴 도자기'), [], 'a bare 장인 is not a recipient');
  const request = { state: { ...singleInitial(), recipients: ['시어머니'] }, issues: [] };
  assert.doesNotThrow(() => assertSameRecipient(request, { state: { ...singleInitial(), recipients: ['시어머님'] }, issues: [] }));
});
