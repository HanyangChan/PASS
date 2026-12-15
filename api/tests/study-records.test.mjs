import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createStudyRecords } from '../study-records.mjs';
import { createApi } from '../worker.mjs';
import { singleInitial } from '../../lib/single-gift.mjs';

const require = createRequire(new URL('../../mobile/package.json', import.meta.url));
const { PGlite } = require('@electric-sql/pglite');

function studyDatabase(t) {
  const db = new PGlite();
  t.after(() => db.close());
  const pool = {
    connect: async () => ({ query: sql => db.exec(sql), release() {} }),
    async query(sql, params) {
      const result = await db.query(sql, params);
      return { ...result, rowCount: result.rows.length };
    },
  };
  return { db, records: createStudyRecords(pool) };
}

test('a signed-in participant can record and finish a study without duplicate events', async t => {
  const { db, records } = studyDatabase(t);
  const owner = randomUUID(), other = randomUUID(), sessionId = randomUUID();
  const api = createApi({
    studyRecords: records,
    fetcher: async (_url, { headers }) => Response.json({
      id: headers.Authorization === 'Bearer owner' ? owner : other,
      role: 'authenticated',
    }),
  });
  const limiter = { limit: async () => ({ success: true }) };
  const env = { SUPABASE_URL: 'https://auth.example', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', IP_LIMITER: limiter, STUDY_USER_LIMITER: limiter };
  const post = async (body, authorization = 'Bearer owner') => (await api.fetch(new Request('https://pass.example/api/study', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: authorization },
    body: JSON.stringify({ sessionId, ...body }),
  }), env)).status;

  const start = { action: 'start', participantCode: ' p014 ', agentMode: 'full-chat', ownerId: other };
  assert.equal(await post(start, ''), 401);
  assert.equal(await post({ ...start, participantCode: 'email@example.com' }), 400);
  assert.equal(await post(start), 200);
  assert.equal(await post(start), 200);
  assert.equal(await post(start, 'Bearer other'), 409);
  assert.equal(await post({ ...start, participantCode: 'P015' }), 409);

  const turn = { id: randomUUID(), kind: 'chat_turn', outcome: 'ok', source: 'typed', userText: '5만 원 선물', assistantText: '차를 추천해요.', responseMs: 182, mode: 'llm', productIds: ['tea'] };
  const opened = { id: randomUUID(), kind: 'product_opened', productId: 'tea', turnId: turn.id };
  const selected = { ...opened, id: randomUUID(), kind: 'product_selected' };
  const record = event => post({ action: 'event', event });
  assert.equal(await post({ action: 'event', event: turn }, 'Bearer other'), 409);
  assert.equal(await record(turn), 200);
  assert.equal(await record(turn), 200);
  assert.equal(await record({ ...turn, responseMs: 100 }), 409);
  assert.equal(await record(opened), 200);
  assert.equal(await record(selected), 200);
  assert.equal(await post({ action: 'end' }, 'Bearer other'), 409);
  assert.equal(await post({ action: 'end' }), 200);
  assert.equal(await post({ action: 'end' }), 200);
  assert.equal(await record(selected), 200);
  assert.equal(await record({ ...selected, id: randomUUID() }), 409);

  const { rows: [session] } = await db.query('SELECT * FROM pass_study_sessions');
  assert.equal(session.participant_code, 'P014');
  assert.equal(session.owner_id, owner);
  assert.ok(session.ended_at);
  const { rows: events } = await db.query('SELECT kind, payload FROM pass_study_events ORDER BY recorded_at');
  assert.deepEqual(events.map(event => event.kind), ['chat_turn', 'product_opened', 'product_selected']);
  assert.deepEqual(events[0].payload, {
    source: 'typed', outcome: 'ok', mode: 'llm', user_text: turn.userText, assistant_text: turn.assistantText,
    response_ms: 182, displayed_product_ids: ['tea'],
  });
  assert.equal(events[2].payload.turn_id, turn.id);
});

test('participant code starts a private study session with its own recommendation mode', async t => {
  const { db, records } = studyDatabase(t);
  const api = createApi({
    studyRecords: records,
    catalog: async () => [],
    fetcher: async () => assert.fail('A study request should not call account authentication or the model'),
  });
  const limiter = { limit: async () => ({ success: true }) };
  const env = {
    IP_LIMITER: limiter, USER_LIMITER: limiter, STUDY_USER_LIMITER: limiter,
    STUDY_IP_LIMITER: limiter, STUDY_CHAT_IP_LIMITER: limiter, STUDY_START_LIMITER: limiter,
  };
  const b = randomUUID(), c = randomUUID();
  const bToken = randomBytes(32).toString('hex'), cToken = randomBytes(32).toString('hex');
  const bAccess = `Study ${b}.${bToken}`, cAccess = `Study ${c}.${cToken}`;
  const post = (path, body, authorization = bAccess) => api.fetch(new Request(`https://pass.example${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: authorization },
    body: JSON.stringify(body),
  }), env);
  const record = (body, authorization = bAccess) => post('/api/study', { sessionId: b, ...body }, authorization);
  const start = { action: 'start', participantCode: ' p100 ', agentMode: 'full-chat' };
  const input = { operation: 'turn', session: { state: singleInitial(), issues: [] }, text: '로션은 제외해줘', history: [] };
  const chat = (body = input, authorization = bAccess) => post('/api/study/chat', body, authorization);

  assert.equal((await chat()).status, 401);
  assert.equal((await record(start, '')).status, 401);
  assert.equal((await record({ ...start, participantCode: 'email@example.com' })).status, 400);
  assert.equal((await record(start)).status, 200);
  assert.equal((await record(start)).status, 200);
  assert.equal((await record(start, `Study ${b}.${cToken}`)).status, 409);
  assert.equal((await record(start, cAccess)).status, 400);
  assert.equal((await record({ ...start, sessionId: c, agentMode: 'full-chat-feedback-2' }, cAccess)).status, 200);
  assert.equal((await post('/api/chat', input)).status, 401);
  assert.equal((await chat(input, `Study ${b}.${cToken}`)).status, 401);
  assert.equal((await chat({ ...input, agentMode: 'full-chat-feedback-2' })).status, 400);
  for (const [authorization, mode] of [[bAccess, 'full-chat'], [cAccess, 'full-chat-feedback-2']]) {
    const response = await chat(input, authorization);
    assert.equal(response.status, 200);
    const turn = await response.json();
    assert.equal(turn.agent, mode);
    assert.match(turn.message, /로션 제외 조건/);
  }

  const turn = { id: randomUUID(), kind: 'chat_turn', outcome: 'ok', source: 'typed', userText: input.text, assistantText: '로션을 제외했어요.', responseMs: 182, mode: 'rules_fast', productIds: ['cream'] };
  const selected = { id: randomUUID(), kind: 'product_selected', productId: 'cream', turnId: turn.id };
  assert.equal((await record({ action: 'event', event: turn })).status, 200);
  assert.equal((await record({ action: 'event', event: selected })).status, 200);
  assert.equal((await record({ action: 'end' }, `Study ${b}.${cToken}`)).status, 409);
  assert.equal((await record({ action: 'end' })).status, 200);
  assert.equal((await record({ action: 'event', event: selected })).status, 200);
  assert.equal((await chat()).status, 401);
  assert.equal((await chat(input, cAccess)).status, 200);
  const { rows: [session] } = await db.query('SELECT * FROM pass_study_sessions WHERE id = $1', [b]);
  assert.equal(session.participant_code, 'P100');
  assert.equal(session.guest_token_hash, createHash('sha256').update(bToken).digest('hex'));
  assert.ok(session.ended_at);
  const { rows: events } = await db.query('SELECT kind, payload FROM pass_study_events WHERE session_id = $1 ORDER BY recorded_at', [b]);
  assert.equal(events[0].payload.user_text, input.text);
  assert.equal(events[0].payload.response_ms, 182);
  assert.equal(events[1].payload.product_id, 'cream');
});
