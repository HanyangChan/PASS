import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CATEGORIES } from '../lib/catalog.mjs';
import { loadSeeds, PATHS } from '../scripts/catalog/web/config.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const v3File = fileURLToPath(new URL('../occasion-seeds.v3.json', import.meta.url));
const node = (script, env, args = []) => execFileSync(process.execPath, [script, ...args], { cwd: root, env: { ...process.env, ...env }, encoding: 'utf8' });

test('v3 seeds load next to v1.2 and v2-extra without colliding occasion ids or repeating keywords', () => {
  const v3 = loadSeeds(v3File);
  assert.equal(v3.perKeyword, 8);
  assert.ok(v3.items.length >= 250);
  assert.ok(v3.items.every(item => item.group && v3.groups[item.group]));
  const earlier = [PATHS.baseSeeds, fileURLToPath(new URL('../occasion-seeds.v2-extra.json', import.meta.url))].map(file => loadSeeds(file));
  const ids = new Set(earlier.flatMap(s => Object.keys(s.occasions))), keywords = new Set(earlier.flatMap(s => s.items.map(i => i.keyword)));
  assert.ok(Object.keys(v3.occasions).every(id => !ids.has(id)));
  assert.ok(v3.items.every(item => !keywords.has(item.keyword)));
  const raw = JSON.parse(readFileSync(v3File, 'utf8'));
  const hints = Object.values(raw.occasions).flatMap(o => o.keywords.map(k => k.cat));
  assert.ok(hints.every(cat => CATEGORIES.includes(cat)));
});

test('SEEDS=v3 is an add-on run: own outputs, recipient words stripped from relevance terms', () => {
  const out = node('--input-type=module', { SEEDS: 'v3' }, ['-e', `
    const c = await import('./scripts/catalog/web/config.mjs');
    console.log(JSON.stringify({ addon: c.ADDON, suffix: c.SUFFIX, products: (await import('node:path')).basename(c.PATHS.products), tag: c.SEED_TAG,
      kids: c.CORE_TERMS['키즈 스마트워치'], men: c.CORE_TERMS['남성 메탈시계'], plain: c.CORE_TERMS['노이즈캔슬링 이어폰'] }));`]);
  assert.deepEqual(JSON.parse(out), { addon: true, suffix: '.v3', products: 'products-kr.v3.json', tag: 'v3', kids: ['스마트워치'], men: ['메탈시계'], plain: ['노이즈캔슬링', '이어폰'] });
  // The extra run keeps its occasion-word-only stripping, so its committed selection does not change.
  const extra = JSON.parse(node('--input-type=module', { SEEDS: 'extra' }, ['-e', `const c = await import('./scripts/catalog/web/config.mjs'); console.log(JSON.stringify(c.CORE_TERMS['커플 키링']));`]));
  assert.deepEqual(extra, ['커플', '키링']);
});

test('gap report shows the 1:1 target and the set progress', () => {
  const out = node('scripts/catalog/web/gap.mjs', { SEEDS: 'v3' });
  assert.match(out, /to reach 1:1: \d+ more/);
  assert.match(out, /SEEDS=v3: \d+\/\d+ pages saved/);
});
