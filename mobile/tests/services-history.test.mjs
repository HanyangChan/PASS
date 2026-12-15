import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLocalChatService } from '../src/services/chatService.ts';
import { createServerChatService } from '../src/services/serverChatService.ts';
import { createHistoryRepository, decodeHistory, rankingFeedback, historyKey } from '../src/chatHistory.ts';
import { demoChatHistory, isDemoChatExample } from '../src/demoChatHistory.ts';
import { cardReason } from '../src/cardReason.ts';
import { singleInitial } from '../../lib/single-gift.mjs';
const products = JSON.parse(readFileSync(new URL('../../tests/fixtures/food-demo.json', import.meta.url)));
const memory = () => { const m = new Map(); return { getItem: async k => m.get(k) ?? null, setItem: async (k, v) => { m.set(k, v); }, m }; };
const fb = (giftId, helpful, at, conversationId = 'c') => ({ conversationId, giftId, rank: 1, helpful, agentMode: 'local', engineMode: 'local', reason: 'r', at });

test('legacy explanation evaluations remain in history but do not become product preferences', () => {
  const signal = rankingFeedback([fb('a', true, '2026-01-01'), fb('b', false, '2026-01-02')], [fb('a', false, '2026-01-03')]);
  assert.deepEqual(signal, []);
  assert.equal(rankingFeedback(Array.from({ length: 250 }, (_, i) => fb(`g${i}`, true, '2026-01-01'))).length, 0);
});

test('guest history archives newest first and survives bad data', async () => {
  const storage = memory(), repo = createHistoryRepository(storage);
  const chat = id => ({ id, at: '2026-11-01T00:00:00.000Z', title: id, recipients: ['어머니'], messages: [{ role: 'user', text: id }], feedback: [fb('a', true, '2026-11-01', id)] });
  await repo.archive(chat('one')); await repo.archive(chat('two'));
  assert.deepEqual((await repo.load()).map(c => c.id), ['two', 'one']);
  storage.m.set(historyKey, '{broken'); assert.deepEqual(await repo.load(), []);
  assert.deepEqual(decodeHistory([{ id: 1 }, null, 'x']), []);
});

test('a local active conversation survives a new repository instance and stays separate from archives', async () => {
  const storage = memory();
  const repo = createHistoryRepository(storage);
  const state = { ...singleInitial(), recipients: ['친구'], budget: { amount_krw: 50000, shipping_included: true } };
  const active = {
    id: 'active-demo', at: '2026-12-15T00:00:00.000Z', title: '친구 선물', recipients: ['친구'],
    messages: [{ role: 'user', text: '친구 선물' }], feedback: [], session: { state, issues: [] },
  };
  const archived = { ...active, id: 'previous-demo' };
  await Promise.all([repo.archive(archived), repo.saveActive(active)]);
  const reopened = createHistoryRepository(storage);
  assert.deepEqual(await reopened.loadActive(), active);
  assert.deepEqual(await reopened.load(), [archived]);
  await Promise.all([reopened.remove(archived.id), reopened.saveActive(null)]);
  assert.equal(await repo.loadActive(), null);
  assert.deepEqual(await repo.load(), []);
});

test('demo previews have distinct ids, valid conditions and suggestions within budget', () => {
  assert.equal(demoChatHistory.length, 3);
  assert.equal(new Set(demoChatHistory.map(chat => chat.id)).size, demoChatHistory.length);
  assert.deepEqual(decodeHistory(demoChatHistory), demoChatHistory);
  for (const chat of demoChatHistory) {
    assert.ok(isDemoChatExample(chat.id));
    assert.deepEqual(chat.recipients, chat.session.state.recipients);
    assert.equal(chat.session.state.budget.shipping_included, true);
    assert.ok(chat.recommendations.every(gift => gift.price <= chat.session.state.budget.amount_krw));
  }
});

test('legacy feedback does not change guest ranking or claim that it was applied', async () => {
  const plain = createLocalChatService(products);
  const session = (await plain.send(plain.createSession(), '부모님 5만 원 배송비 포함')).session;
  const before = plain.view(session).result.items;
  assert.ok(before.length > 1);
  const service = createLocalChatService(products, [{ giftId: before[0].id, helpful: false }, { giftId: before.at(-1).id, helpful: true }]);
  const after = service.view(session).result.items;
  assert.deepEqual(after, before);
  assert.ok(after.every(i => !i.feedback_score));
  assert.doesNotMatch(cardReason(after[0], session.state), /평가 반영/);
  assert.deepEqual(service.view(session).question, plain.view(session).question);
});

test('the server request carries feedback only when there is some', async () => {
  const bodies = [];
  const auth = { getSession: async () => ({ data: { session: { access_token: 't', user: { id: 'owner' } } }, error: null }) };
  let signal = [];
  const service = createServerChatService('https://api.example/api/chat', auth, 'owner', async (_, options) => { bodies.push(JSON.parse(options.body)); return new Response(null, { status: 503 }); }, () => signal, () => 'test-chat');
  const session = { state: createLocalChatService(products).createSession().state, issues: [] };
  await service.view(session).catch(() => {});
  signal = [{ giftId: 'x', helpful: true }];
  await service.view(session).catch(() => {});
  assert.equal('feedback' in bodies[0], false);
  assert.deepEqual(bodies[1].feedback, [{ giftId: 'x', helpful: true }]);
});

test('guest history preserves conditions and legacy records reconstruct them before continuing', async () => {
  const { restoreHistorySession } = await import('../src/chatHistory.ts');
  const service = createLocalChatService(products);
  const first = await service.send(service.createSession(), '어머니 생신 선물 5만원 배송비 포함');
  const chat = { id: 'resume', at: '2026-11-18', title: '선물', recipients: ['어머니'], session: first.session,
    messages: [{ role: 'user', text: '어머니 생신 선물 5만원 배송비 포함' }, { role: 'assistant', text: first.message }], feedback: [] };
  const repo = createHistoryRepository(memory()); await repo.archive(chat);
  const [loaded] = await repo.load();
  assert.deepEqual(await restoreHistorySession(loaded, service), first.session);
  delete loaded.session;
  const restored = await restoreHistorySession(loaded, service);
  assert.deepEqual(restored, first.session);
  const next = await service.send(restored, '예산 7만원으로 바꿔줘', loaded.messages);
  assert.equal(next.session.state.budget.amount_krw, 70000);
  assert.deepEqual(next.session.state.recipients, ['어머니']);
  await repo.archive({ ...chat, session: next.session, messages: [...chat.messages, { role: 'user', text: '예산 7만원으로 바꿔줘' }] });
  assert.equal((await repo.load()).length, 1);
  assert.equal((await repo.load())[0].session.state.budget.amount_krw, 70000);
});

test('rating a reopened guest chat updates its saved feedback without rewriting messages or recommendations', async () => {
  const storage = memory(), repo = createHistoryRepository(storage);
  const messages = [{ role: 'user', text: '선물' }];
  const recommendations = [{ id: 'gift', name: '차', category: '커피·차', price: 25000, description: '차 선물', icon: 'coffee_tea' }];
  const session = createLocalChatService(products).createSession();
  const chat = { id: 'resume', at: '2026-11-18', title: '선물', recipients: [], session, messages, recommendations, feedback: [] };
  const vote = { ...fb('gift', true, '2026-11-21'), version: 2, kind: 'gift_preference', productKey: 'catalog:gift', context: { scope: 'resume', state: session.state } };
  await Promise.all([repo.archive(chat), repo.saveFeedback(chat.id, [vote])]);
  const restored = await createHistoryRepository(storage).load();
  assert.deepEqual(restored, [{ ...chat, feedback: [{ ...vote, conversationId: 'resume' }] }]);
  await repo.saveFeedback(chat.id, []);
  assert.deepEqual(await repo.load(), [chat]);
});


test('the sample birthday card explains its past gift and calls out an exceeded budget', () => {
 const conditions = { ...singleInitial(), recipients: ['친구'], occasion: '생일' };
 const item = { birthday_gift_history: true };
 assert.match(cardReason(item, conditions), /작년에 친구에게 생일 선물로 드렸어요/);
 assert.match(cardReason({...item, over_budget: true}, conditions), /예산 초과/);
});
