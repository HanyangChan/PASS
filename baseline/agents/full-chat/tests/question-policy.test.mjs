import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgent } from '../index.mjs';
import { categoryEntropy, tasteQuestionIssue } from '../question-policy.mjs';
import { createSession } from '../../../src/index.mjs';
import { products } from '../../../examples/catalog.mjs';

const ready = () => ({ ...createSession('test'), state: { ...createSession('test').state, recipients: ['어머니'], quantity: 1, same_product: true, budget: { amount_krw: 50000, shipping_included: true, scope: 'per_set' } } });
const sequence = (actions, seen = []) => async input => { seen.push(structuredClone(input)); assert.ok(actions.length, 'unexpected model call'); return actions.shift(); };
const ask = { action: 'clarify', question: '어머니는 어떤 종류의 선물을 좋아하세요?' };
const remembered = { memory: { facts: [{ kind: 'preference', value: 'category:coffee_tea', polarity: 1, source_type: 'observed_outcome', confidence: 0.8 }], given: [] } };
const many = Array.from({ length: 8 }, (_, i) => ({ ...products[0], id: `p${i}`, category: ['food', 'snack', 'decor', 'beauty'][i % 4] }));

test('category entropy measures how spread the top candidates are', () => {
  assert.equal(categoryEntropy([{ category: 'a' }, { category: 'a' }]), 0);
  assert.equal(categoryEntropy([{ category: 'a' }, { category: 'b' }]), 1);
  assert.equal(categoryEntropy(many), 2);
});

test('a taste question is stopped when memory knows the taste or candidates are narrow, never for required slots', () => {
  const state = ready().state;
  assert.match(tasteQuestionIssue({ question: ask.question, state, products: many, ranking: remembered }), /already remembered/);
  assert.match(tasteQuestionIssue({ question: ask.question, state, products: many.slice(0, 2), ranking: {} }), /Only 2 products/);
  assert.match(tasteQuestionIssue({ question: ask.question, state, products: many.map(p => ({ ...p, category: 'food' })), ranking: {} }), /entropy 0\.00/);
  assert.equal(tasteQuestionIssue({ question: ask.question, state, products: many, ranking: {} }), null, 'spread candidates: the question may help');
  assert.equal(tasteQuestionIssue({ question: '예산 상한을 알려주세요.', state, products: many, ranking: remembered }), null, 'not a taste question');
  for (const owner of ['누구의 취향인가요?', '받는 분의 취향인가요?']) assert.equal(tasteQuestionIssue({ question: owner, state, products: many, ranking: remembered }), null, 'ownership questions stay');
  assert.equal(tasteQuestionIssue({ question: ask.question, required: '예산 상한을 알려주세요.', state, products: many, ranking: remembered }), null, 'required slots always win');
  const weak = { memory: { facts: [{ ...remembered.memory.facts[0], confidence: 0.3 }], given: [] } };
  assert.equal(tasteQuestionIssue({ question: ask.question, state, products: many, ranking: weak }), null, 'a weak memory does not count as known');
});

test('the agent turns a needless taste question into a result, and keeps a useful one', async () => {
  const seen = [];
  const known = await createAgent({ decide: sequence([ask, { action: 'search_products' }, { action: 'respond', type: 'result' }], seen), ranking: remembered })
    .runTurn({ session: ready(), products: many, request: { kind: 'message', expectedVersion: 0, text: '추천해줘' } });
  assert.notEqual(known.kind, 'question');
  assert.equal(known.routing.policyRedirects, 1);
  assert.match(seen[1].capabilityFeedback, /already remembered/);
  const open = await createAgent({ decide: sequence([ask]) }).runTurn({ session: ready(), products: many, request: { kind: 'message', expectedVersion: 0, text: '추천해줘' } });
  assert.equal(open.kind, 'question');
  assert.equal(open.question, ask.question);
});
