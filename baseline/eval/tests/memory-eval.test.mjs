import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../memory-eval.mjs';

test('the memory eval is reproducible and memory never breaks the safety invariants', async () => {
  const first = await run({ n: 6, seed: 3 }), second = await run({ n: 6, seed: 3 });
  assert.deepEqual(first, second);
  for (const mode of ['flat', 'full']) {
    assert.equal(first[mode].allergyViolations, 0, mode);
    assert.equal(first[mode].offCatalog, 0, mode);
  }
  assert.equal(first.full.repeatedGifts, 0, 'gift history keeps last year\'s gift out of the top 3');
  assert.ok(first.full.hitAt3 >= first.none.hitAt3);
});
