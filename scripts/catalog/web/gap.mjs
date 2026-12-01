// How far the Korean catalog is from a 1:1 size with the Amazon catalog, and how far a seed set's saving has got.
// Read-only: committed catalogs, seed files and the manual save folders. No network.
// Usage: node scripts/catalog/web/gap.mjs              (category gap)
//        SEEDS=v3 node scripts/catalog/web/gap.mjs     (gap + that set's saved/remaining pages and expected yield)
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADDON, PATHS, PER_KEYWORD, SEED_SET, loadSeeds, path } from './config.mjs';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
const amazonFile = read(path('supabase/seed/products-amazon.json'));
const amazon = amazonFile.rows ?? amazonFile;
const korean = read(PATHS.catalog);
const count = list => list.reduce((map, p) => map.set(p.category, (map.get(p.category) ?? 0) + 1), new Map());
const amz = count(amazon), kr = count(korean);
const pad = (value, width) => String(value).padStart(width);

console.log(`Amazon ${amazon.length} · Korean ${korean.length} · to reach 1:1: ${Math.max(0, amazon.length - korean.length)} more\n`);
console.log('category        amazon  korean     gap');
const categories = [...new Set([...amz.keys(), ...kr.keys()])].sort((a, b) => (amz.get(b) ?? 0) - (kr.get(b) ?? 0) - ((amz.get(a) ?? 0) - (kr.get(a) ?? 0)));
for (const c of categories) console.log(`${c.padEnd(14)}${pad(amz.get(c) ?? 0, 8)}${pad(kr.get(c) ?? 0, 8)}${pad((amz.get(c) ?? 0) - (kr.get(c) ?? 0), 8)}`);

if (ADDON) {
  const { items, occasions } = loadSeeds();
  const saved = item => existsSync(join(PATHS.manual, 'naver', item.occasion, `${item.slug}.html`));
  const done = items.filter(saved);
  const byOccasion = new Map();
  for (const item of items) {
    const row = byOccasion.get(item.occasion) ?? { total: 0, saved: 0 };
    row.total++; if (saved(item)) row.saved++;
    byOccasion.set(item.occasion, row);
  }
  // Planned category per keyword (the seed file's optional `cat` hint) → expected additions per category.
  const seeds = read(PATHS.seeds);
  const planned = new Map();
  for (const { keywords } of Object.values(seeds.occasions))
    for (const entry of keywords) if (typeof entry === 'object' && entry.cat) planned.set(entry.cat, (planned.get(entry.cat) ?? 0) + PER_KEYWORD);
  console.log(`\nSEEDS=${SEED_SET}: ${done.length}/${items.length} pages saved · ${items.length - done.length} to go · up to ${items.length * PER_KEYWORD} products at ${PER_KEYWORD} per keyword (before duplicates)`);
  for (const [id, row] of byOccasion) console.log(`  ${id.padEnd(16)} ${occasions[id].label.padEnd(12)} ${row.saved}/${row.total}`);
  if (planned.size) {
    console.log('\nplanned additions by category (cat hints × per keyword)');
    for (const [c, n] of [...planned].sort((a, b) => b[1] - a[1])) console.log(`  ${c.padEnd(14)} +${n}  (gap ${(amz.get(c) ?? 0) - (kr.get(c) ?? 0)})`);
  }
  console.log(`\nnext: SEEDS=${SEED_SET} node scripts/catalog/web/collect.mjs --site naver --manual-list, then manual-helper.mjs --site naver --inbox`);
}
