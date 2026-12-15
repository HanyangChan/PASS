import test from 'node:test';
import assert from 'node:assert/strict';
import { confidence, proposeFacts, mergeFacts, applyOutcome, factsToConditions } from '../lib/memory.mjs';
import { singleInitial } from '../lib/single-gift.mjs';

const now = '2026-12-01T00:00:00Z';
const later = '2026-12-02T00:00:00Z';
const base = { person_id: 'mother', source_type: 'stated_by_giver', polarity: 1 };
const proposal = (id, kind, value, extra = {}) => ({ id, kind, value, ...base, ...extra });
const state = (extra = {}) => ({ ...singleInitial(), recipients: ['어머니'], ...extra });

test('initial confidence follows the four evidence sources', () => {
  for (const [source_type, expected] of Object.entries({ self_stated: 0.9, observed_outcome: 0.8, stated_by_giver: 0.6, inferred: 0.3 })) {
    const [fact] = mergeFacts([], [proposal('one', 'preference', 'category:flower', { source_type })], now);
    assert.equal(confidence(fact), expected);
  }
});

test('proposes only additions for one confirmed recipient and normalizes legacy values', () => {
  const before = state({ preferences: ['category:tea'] });
  const after = state({ preferences: ['category:coffee_tea', 'type:tea', 'age:adult'], excluded_categories: ['nuts'] });
  assert.deepEqual(proposeFacts(before, after), [
    { kind: 'preference', value: 'type:tea', polarity: 1, source_type: 'stated_by_giver' },
    { kind: 'profile', value: 'age:adult', polarity: 1, source_type: 'stated_by_giver' },
    { kind: 'allergy', value: '견과류', polarity: 1, source_type: 'stated_by_giver' },
  ]);
  assert.deepEqual(proposeFacts(before, { ...after, recipients: ['어머니', '아버지'] }), []);
  assert.deepEqual(proposeFacts(before, { state: after, issues: ['확인 질문'] }), []);
  assert.throws(() => proposeFacts(before, state({ preferences: ['invalid'] })));
  assert.throws(() => mergeFacts([], [proposal('one', 'allergy', 'invalid')], now));
});

test('increments corroboration without losing evidence and leaves input facts untouched', () => {
  const facts = mergeFacts([], [proposal('one', 'preference', 'category:flower')], now);
  assert.deepEqual(mergeFacts(facts, [proposal('one', 'preference', 'category:flower')], now), facts);
  const next = mergeFacts(facts, [proposal('two', 'preference', 'category:flower')], later);
  assert.equal(confidence(facts[0]), 0.6);
  assert.equal(confidence(next[0]), 4 / 6);
  assert.equal(next[0].id, 'one');
});

test('conflicts retire facts, retain their history and stay within the given recipient', () => {
  const facts = mergeFacts([], [
    proposal('one', 'preference', 'category:flower'),
    proposal('male', 'profile', 'gender:male'),
    proposal('child', 'profile', 'age:child'),
    proposal('other', 'profile', 'gender:male', { person_id: 'another' }),
  ], now);
  const next = mergeFacts(facts, [
    proposal('two', 'preference', 'category:flower', { polarity: -1 }),
    proposal('female', 'profile', 'gender:female'),
  ], later);
  assert.equal(next.length, 6);
  assert.deepEqual(next.filter(fact => fact.valid_to).map(({ id, valid_to, superseded_by }) => [id, valid_to, superseded_by]), [
    ['one', later, 'two'], ['male', later, 'female'],
  ]);
  assert.deepEqual(factsToConditions(next.filter(f => f.person_id === 'mother')).preferences, ['age:child', 'gender:female']);
  assert.throws(() => factsToConditions(next), /recipient/);
});

test('only gift outcomes with a known response update the matching recipient and category', () => {
  const facts = mergeFacts([], [
    proposal('pref', 'preference', 'category:flower'),
    proposal('other', 'preference', 'category:flower', { person_id: 'another' }),
  ], now);
  const event = { id: 'gift', person_id: 'mother', snapshot: { category: 'flower' }, outcome_at: later };
  assert.deepEqual(applyOutcome(facts, { ...event, outcome: 'unknown' }), facts);
  const liked = applyOutcome(facts, { ...event, outcome: 'liked' });
  assert.deepEqual(liked.map(confidence), [4 / 6, 0.6]);
  const disliked = applyOutcome(facts, { ...event, outcome: 'disliked' });
  assert.deepEqual(disliked.map(confidence), [3 / 6, 0.6]);
  assert.equal(confidence(facts[0]), 0.6);
  const [first] = applyOutcome([], { ...event, outcome: 'disliked' });
  assert.equal(first.source_type, 'observed_outcome');
  assert.equal(first.polarity, -1);
  assert.equal(confidence(first), 0.8);
  assert.deepEqual(factsToConditions([first]).preferences, []);
});

test('allergies survive contradictory proposals, gift outcomes and explicit preferences', () => {
  const facts = mergeFacts([], [
    proposal('allergy', 'allergy', '견과류'),
    proposal('tea', 'preference', 'type:tea'),
    proposal('excluded', 'excluded_category', 'snack'),
    proposal('profile', 'profile', 'gender:female'),
  ], now);
  assert.deepEqual(mergeFacts(facts, [proposal('contra', 'allergy', '견과류', { polarity: -1 })], later), facts);
  const next = applyOutcome(facts, { id: 'gift', person_id: 'mother', snapshot: { category: 'food' }, outcome_at: later, outcome: 'liked' });
  assert.deepEqual(next[0], facts[0]);
  assert.deepEqual(factsToConditions(next, state({ preferences: ['type:coffee'], excluded_ingredients: ['우유'] })), {
    preferences: ['type:coffee', 'gender:female'], excluded_categories: ['snack'], excluded_ingredients: ['우유', '견과류'],
  });
});

test('pollen and fragrance allergies become lasting exclusions, not allergen names or tastes', async () => {
  const { extract, initial } = await import('../lib/engine.mjs');
  const { singleInitial } = await import('../lib/single-gift.mjs');
  const said = text => ({ ...singleInitial(), recipients: ['어머니'], ...extract(text, initial()).patch });
  const pollen = proposeFacts(singleInitial(), said('엄마는 꽃가루 알레르기가 있어'));
  const scent = proposeFacts(singleInitial(), said('엄마는 향수 알레르기가 있어'));
  assert.deepEqual(pollen.map(f => [f.kind, f.value]), [['excluded_category', 'flower']]);
  assert.deepEqual(scent.map(f => [f.kind, f.value]), [['preference', 'avoid_fragrance']]);
  assert.deepEqual(extract('알레르기 있어', initial()).questions, ['피해야 할 성분을 알려주세요.']);
  const facts = mergeFacts([], [...pollen, ...scent].map((f, i) => ({ ...f, id: `f${i}`, person_id: 'p' })), '2026-12-01T00:00:00Z');
  const later = mergeFacts(facts, [{ id: 'f9', person_id: 'p', kind: 'preference', value: 'category:beauty', polarity: 1, source_type: 'stated_by_giver' }], '2027-01-01T00:00:00Z');
  // The beauty taste stays out of the conditions (soft ranking only); the fragrance flag is a constraint.
  assert.deepEqual(factsToConditions(later), { preferences: ['avoid_fragrance'], excluded_categories: ['flower'], excluded_ingredients: [] });
  // A stated taste in a new chat replaces remembered tastes, never the fragrance constraint.
  assert.deepEqual(factsToConditions(later, { preferences: ['category:decor'] }).preferences, ['category:decor', 'avoid_fragrance']);
});

test('remembered tastes rank softly: stated tastes win, weak facts do nothing, exclusions hold, recent gifts sink', async () => {
  const { recommend, memoryWeights } = await import('../lib/engine.mjs');
  const { engineState } = await import('../lib/single-gift.mjs');
  const product = (id, category) => ({ id, name: id, category, price_krw: 30000, shipping_fee_per_set_krw: 0, stock_sets: 1, sweetness: 'unknown', rating_count: 0 });
  const catalog = [product('decor', 'decor'), product('flower', 'flower'), product('flower2', 'flower')];
  const fact = (value, confidence, polarity = 1, source_type = 'observed_outcome') => ({ kind: 'preference', value, polarity, source_type, confidence });
  const state = (extra = {}) => engineState({ ...singleInitial(), recipients: ['어머니'], ...extra });
  const ids = (s, memory) => recommend(catalog, s, memory === undefined ? {} : { memory }).items.map(p => p.id);
  assert.deepEqual(ids(state()), ['decor', 'flower', 'flower2']);
  assert.deepEqual(ids(state(), { facts: [fact('category:flower', 0.8)], given: [] }).slice(0, 2), ['flower', 'flower2']);
  assert.equal(recommend(catalog, state(), { memory: { facts: [fact('category:flower', 0.8)], given: [] } }).items[0].memory_source, 'observed_outcome');
  assert.deepEqual(ids(state(), { facts: [fact('category:flower', 0.3)], given: [] }), ids(state()), 'confidence 0.3 has no effect');
  // 'a-flower' would win a tie on id order, so this only passes if the stated taste scores higher.
  const tie = [product('z-decor', 'decor'), product('a-flower', 'flower')];
  assert.equal(recommend(tie, state({ preferences: ['category:decor'] }), { memory: { facts: [fact('category:flower', 0.9)], given: [] } }).items[0].id, 'z-decor', 'a stated taste outranks memory');
  assert.equal(recommend(tie, state(), { memory: { facts: [fact('category:flower', 0.6, 1, 'stated_by_giver')], given: [] } }).items[0].id, 'a-flower');
  assert.equal(recommend([product('a-decor', 'decor'), product('z-flower', 'flower')], state(), { memory: { facts: [fact('category:flower', 0.6)], given: [] } }).items[0].id, 'z-flower', 'memory beats id order');
  assert.deepEqual(ids(state({ excluded_categories: ['flower'] }), { facts: [fact('category:flower', 0.9)], given: [] }), ['decor'], 'memory never revives an exclusion');
  assert.deepEqual(ids(state(), { facts: [fact('category:flower', 0.8)], given: ['flower'] }).slice(0, 2), ['flower2', 'decor'], 'a recent gift sinks below its peers');
  assert.equal(memoryWeights({ facts: [fact('category:flower', 0.9), fact('category:flower', 0.9), fact('category:flower', 0.9)], given: [] }).categories.get('flower').weight, 2, 'capped at +2');
  assert.equal(memoryWeights({ facts: [fact('category:decor', 0.6, -1)], given: [] }).categories.get('decor').weight, -2);
  const food = [
    { ...product('a-gulbi', 'food'), name: '영광굴비 선물세트' },
    { ...product('z-beef', 'food'), name: '한우 채끝 선물세트', allergens_declared: ['쇠고기'] },
  ];
  const beefMemory = { memory: { facts: [fact('type:beef', 0.8)], given: [] } };
  assert.equal(recommend(food, state(), beefMemory).items[0].id, 'z-beef');
  assert.deepEqual(recommend(food, state({ excluded_ingredients: ['쇠고기'] }), beefMemory).items.map(item => item.id), ['a-gulbi']);
});
