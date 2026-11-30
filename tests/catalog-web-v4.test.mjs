import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CATEGORIES } from '../lib/catalog.mjs';
import { loadSeeds, PATHS } from '../scripts/catalog/web/config.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const seedFile = name => fileURLToPath(new URL(`../occasion-seeds.${name}.json`, import.meta.url));
const node = (args, env) => execFileSync(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, encoding: 'utf8' });

test('v4 seeds are many distinct kinds at 5 each, new to every earlier set, aimed only at categories behind Amazon', () => {
  const v4 = loadSeeds(seedFile('v4'));
  assert.equal(v4.perKeyword, 5);
  assert.ok(v4.items.length >= 40);
  assert.ok(v4.items.every(item => item.group && v4.groups[item.group]));
  const earlier = [PATHS.baseSeeds, seedFile('v2-extra'), seedFile('v3')].map(file => loadSeeds(file));
  const ids = new Set(earlier.flatMap(s => Object.keys(s.occasions))), keywords = new Set(earlier.flatMap(s => s.items.map(i => i.keyword)));
  assert.ok(Object.keys(v4.occasions).every(id => !ids.has(id)));
  assert.ok(v4.items.every(item => !keywords.has(item.keyword)));
  assert.equal(new Set(v4.items.map(i => i.keyword)).size, v4.items.length);
  const hints = Object.values(JSON.parse(readFileSync(seedFile('v4'), 'utf8')).occasions).flatMap(o => o.keywords.map(k => k.cat));
  assert.ok(hints.every(cat => CATEGORIES.includes(cat)));
  assert.ok(hints.every(cat => !['digital', 'stationery', 'flower'].includes(cat))); // Amazon has none of these
});

test('category maps chain in order: v4 keeps v3 mappings, earlier sets read what they read before', () => {
  const version = seeds => node(['--input-type=module', '-e', 'const e = await import("./scripts/catalog/web/enrich.mjs"); console.log(e.CATEGORY_MAP.version)'], { SEEDS: seeds }).trim();
  assert.equal(version('extra'), 'v1+v2-extra');
  assert.equal(version('v3'), 'v1+v2-extra+v3');
  assert.match(version('v4'), /^v1\+v2-extra\+v3(\+v4)?$/);
});
