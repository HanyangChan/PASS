import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../worker.mjs';
import { singleInitial } from '../../lib/single-gift.mjs';
import { products } from '../../baseline/examples/catalog.mjs';

const env = { CHAT_AGENT: 'a-router', LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: 'synthetic', SUPABASE_URL: 'https://pass-mock.test', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', IP_LIMITER: { limit: async () => ({ success: true }) }, USER_LIMITER: { limit: async () => ({ success: true }) } };
const session = () => ({ state: { ...singleInitial(), recipients: ['어머니'], budget: { amount_krw: 50000, shipping_included: true } }, issues: [] });
const api = createApi({ catalog: async () => products, fetcher: async url => {
  if (String(url).includes('/auth/v1/user')) return Response.json({ id: 'owner', role: 'authenticated' });
  throw Error('no model calls expected');
} });
const ask = body => api.fetch(new Request('https://test/api/chat', { method: 'POST', headers: { Authorization: 'Bearer synthetic.jwt', 'Content-Type': 'application/json' }, body: JSON.stringify({ operation: 'view', session: session(), history: [], ...body }) }), env);
const top = data => data.view.result.items.map(i => i.id);

for (const agentMode of ['a-router', 'full-chat-feedback-2']) {
  test(`recipient memory reorders but never changes conditions (${agentMode})`, async () => {
    const plain = await (await ask({ agentMode })).json();
    const [first] = top(plain);
    assert.ok(first);
    const response = await ask({ agentMode, memory: { facts: [], given: [first] } });
    assert.equal(response.status, 200);
    const after = await response.json();
    assert.notEqual(top(after)[0], first, 'a product given within the year is not first again');
    assert.equal(after.view.result.items.find(i => i.id === first)?.recently_given, true);
    assert.deepEqual(after.session.state, plain.session.state);
  });
}

test('fast mode ignores carried recipient memory but keeps explicit chat conditions', async () => {
  const agentMode = 'full-chat';
  const plain = await (await ask({ agentMode })).json();
  const after = await (await ask({ agentMode, memory: { facts: [], given: [top(plain)[0]] } })).json();
  assert.deepEqual(after.session.state, plain.session.state);
  assert.deepEqual(top(after), top(plain));
  assert.ok(after.view.result.items.every(item => !item.recently_given));
});

test('상품값만 completes the shipping choice for a named recipient without an occasion', async () => {
  const prior = { state: { ...singleInitial(), recipients: ['민수'], budget: { amount_krw: 50000, shipping_included: null } }, issues: [] };
  for (const agentMode of ['full-chat', 'full-chat-feedback-2']) {
    const response = await ask({ agentMode, operation: 'turn', source: 'quick_reply', session: prior, text: '상품값만' });
    assert.equal(response.status, 200);
    const turn = await response.json();
    assert.deepEqual(turn.session.state.recipients, ['민수']);
    assert.deepEqual(turn.session.state.budget, { amount_krw: 50000, shipping_included: false });
    assert.equal(turn.session.state.occasion, null);
    assert.equal(turn.view.question.key, null);
    assert.ok(top(turn).length);
    assert.doesNotMatch(turn.message, /적용하지 못했어요/);
  }
});

test('malformed recipient memory is rejected before ranking', async () => {
  const fact = { kind: 'preference', value: 'category:food', polarity: 1, source_type: 'stated_by_giver', confidence: 0.6 };
  for (const memory of ['x', { facts: [] }, { facts: [], given: [], extra: 1 }, { facts: [{ ...fact, kind: 'allergy' }], given: [] },
    { facts: [{ ...fact, confidence: 2 }], given: [] }, { facts: [{ ...fact, value: 'unknown' }], given: [] },
    { facts: Array.from({ length: 61 }, () => fact), given: [] }, { facts: [], given: [1] }]) {
    const response = await ask({ memory });
    assert.equal(response.status, 400, JSON.stringify(memory).slice(0, 60));
    assert.equal((await response.json()).code, 'invalid_request');
  }
});
