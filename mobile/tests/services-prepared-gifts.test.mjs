import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudPreparedGiftRepository, createLocalPreparedGiftRepository } from '../src/services/preparedGiftRepository.ts';

const event = (id, day) => ({
  id, createdAt: `2026-12-${day}T10:00:00.000Z`,
  gift: { id: 'flower-wall', name: '플라워 월', price: 129900 },
});

test('guest records survive repository reloads and distinct purchases of the same product are retained', async () => {
  const records = new Map([['pass.saved-gifts.v1', JSON.stringify(['unrelated'])]]);
  const storage = {
    getAllKeys: async () => [...records.keys()],
    multiGet: async keys => keys.map(key => [key, records.get(key) ?? null]),
    setItem: async (key, value) => { records.set(key, value); },
  };
  const first = event('first', '05'), second = event('second', '06');
  await Promise.all([
    createLocalPreparedGiftRepository(storage).save(first),
    createLocalPreparedGiftRepository(storage).save(second),
    createLocalPreparedGiftRepository(storage).save(second),
  ]);
  assert.deepEqual(await createLocalPreparedGiftRepository(storage).load(), [second, first]);
});

test('cloud records use the signed-in account and a retry after an unacknowledged write does not duplicate it', async () => {
  let owner = 'alice';
  let failAfterWrite = true;
  const rows = new Map();
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: owner } } }, error: null }) },
    from(table) {
      assert.equal(table, 'gift_records');
      const filters = {};
      const query = {
        select: () => query,
        eq: (key, value) => { filters[key] = value; return query; },
        order: () => query,
        range: async () => {
          assert.equal(filters.user_id, owner);
          assert.equal(filters.kind, 'prepared');
          return { error: null, data: [...rows.values()].filter(row => row.user_id === owner && row.kind === 'prepared') };
        },
        upsert: async (row, options) => {
          assert.equal(row.user_id, owner);
          assert.equal(row.kind, 'prepared');
          assert.deepEqual(options, { onConflict: 'user_id,kind,gift_key', ignoreDuplicates: true });
          const key = row.user_id + ':' + row.gift_key;
          if (!rows.has(key)) rows.set(key, row);
          if (failAfterWrite) { failAfterWrite = false; return { error: new Error('connection lost') }; }
          return { error: null };
        },
      };
      return query;
    },
  };
  const first = event('first', '05');
  const alice = createCloudPreparedGiftRepository(client, 'alice');
  await assert.rejects(alice.save(first), /connection lost/);
  await alice.save(first);
  assert.deepEqual(await createCloudPreparedGiftRepository(client, 'alice').load(), [first]);

  owner = 'bob';
  await assert.rejects(alice.save(event('second', '06')), /다시 로그인/);
  assert.deepEqual(await createCloudPreparedGiftRepository(client, 'bob').load(), []);
});
