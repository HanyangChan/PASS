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
