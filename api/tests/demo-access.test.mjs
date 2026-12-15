import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemoAccess } from '../demo-access.mjs';
import { createApi } from '../worker.mjs';

const start = () => new Request('https://test/api/demo/session', { method: 'POST' });

test('the demo endpoint is unavailable on an API with no demo accounts enabled', async () => {
  const response = await createApi().fetch(start(), {});
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('Set-Cookie'), null);
});

test('the demo signs distinct browser cookies and accepts the saved cookie on return', async () => {
  const demoAccess = createDemoAccess({ secure: true });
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
