import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemoAccess } from '../demo-access.mjs';
import { createApi } from '../worker.mjs';

const start = invite => new Request('https://test/api/demo/session', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ invite }),
});

test('the hosted demo rejects missing and incorrect invitations before issuing a cookie', async () => {
  const demoAccess = createDemoAccess({ localDemo: false, secure: true });
  const api = createApi({ demoAccess });
  const env = { DEMO_START_LIMITER: { limit: async () => ({ success: true }) } };
  for (const invite of [undefined, 'i'.repeat(32)]) {
    const response = await api.fetch(start(invite), env);
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('Set-Cookie'), null);
  }
});

test('the demo signs distinct browser cookies and accepts the saved cookie on return', async () => {
  const demoAccess = createDemoAccess({ localDemo: true, secure: true });
  const api = createApi({ demoAccess });
  const env = { DEMO_START_LIMITER: { limit: async () => ({ success: true }) } };
  const response = await api.fetch(start(), env);
  assert.equal(response.status, 200);
  const cookie = response.headers.get('Set-Cookie');
  assert.match(cookie, /Path=\/api\/demo; HttpOnly; SameSite=Strict; Secure$/);
  const value = cookie.split(';')[0];
  assert.notEqual((await api.fetch(start(), env)).headers.get('Set-Cookie'), cookie);
  const returning = start();
  returning.headers.set('Cookie', value);
  assert.equal((await api.fetch(returning, {})).status, 200);
  returning.headers.set('Cookie', value.replace(/\.[a-f0-9]{64}$/, '.' + '0'.repeat(64)));
  assert.equal(demoAccess.session(returning), null);
});
