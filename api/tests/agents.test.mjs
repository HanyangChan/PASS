import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApi } from '../worker.mjs';
import { singleInitial } from '../../lib/single-gift.mjs';
import { toEngineProduct, todayKst } from '../../lib/catalog.mjs';

const rows = JSON.parse(readFileSync(new URL('../../supabase/seed/products-amazon.json', import.meta.url)));
const products = rows.map(r => toEngineProduct(r, todayKst()));
const catalog = async () => products;
const env = (extra = {}) => ({ SUPABASE_URL: 'https://test.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', APP_ORIGINS: 'https://app.example', IP_LIMITER: { limit: async () => ({ success: true }) }, USER_LIMITER: { limit: async () => ({ success: true }) }, ...extra });
const mother = { state: { ...singleInitial(), recipients: ['어머니'], budget: { amount_krw: 50000, shipping_included: true } }, issues: [] };
const body = values => ({ operation: 'turn', session: mother, history: [], ...values });
const request = value => new Request('https://api.example/api/chat', { method: 'POST', headers: { Authorization: 'Bearer test.jwt.value', 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
const verified = async () => Response.json({ id: 'verified-owner', role: 'authenticated' });
const send = async (value, extra, fetcher = verified) => (await createApi({ catalog, fetcher }).fetch(request(value), env(extra))).json();

test('occasion replies and editor choices round-trip through every chat mode', async () => {
  const settings = { LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: 'synthetic', LLM_BASE_URL: 'https://proxy.example/v1/' };
  const session = { ...mother, issues: ['피해야 할 알레르기 성분을 알려주세요.'] };
  for (const agentMode of ['a-router', 'full-chat', 'full-chat-feedback-2']) {
    const fetcher = async url => {
      assert.match(String(url), /\/auth\/v1\/user$/);
      return verified();
    };
    const expectedHoliday = { state: { ...session.state, occasion: '명절' }, issues: session.issues };
    for (const text of ['명절이라서요.', '설날', '추석 선물 추천해줘', '어머니께 드릴 추석 선물']) {
      const reply = await send(body({ session, agentMode, text }), settings, fetcher);
      assert.deepEqual(reply.session, expectedHoliday);
    }
    const repeated = await send(body({ session: expectedHoliday, agentMode, text: '설날' }), settings, fetcher);
    assert.match(repeated.message, /선물하는 날을 명절로 설정했어요/);
    for (const occasion of ['합격', '기념일', '수험']) {
      const edited = await send(body({ operation: 'conditions', agentMode, session: expectedHoliday, patch: { occasion }, clearIssues: false }), settings, fetcher);
      assert.deepEqual(edited.session, { state: { ...session.state, occasion }, issues: session.issues });
    }
  }
});
