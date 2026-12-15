import test from 'node:test';
import assert from 'node:assert/strict';
import { priceBand, relationOf, teacherGiftNotice } from '../lib/price-bands.mjs';
import { recommend, APP_RANKING } from '../lib/engine.mjs';
import { singleInitial, singleQuestion, engineState } from '../lib/single-gift.mjs';

test('bands come from one recipient with a known relationship, by occasion', () => {
  assert.deepEqual(priceBand(['어머니'], '명절'), { relation: '부모님', label: '어머니', min: 50000, max: 150000 });
  assert.deepEqual(priceBand(['팀장님'], '생일'), { relation: '직장동료', label: '팀장님', min: 10000, max: 30000 });
  assert.deepEqual(priceBand(['친구'], '병문안'), { relation: '친구', label: '친구', min: 10000, max: 50000 }, 'unknown occasion uses the default');
  assert.equal(priceBand(['민수'], '생일'), null, 'unknown relationship: no band');
  assert.equal(priceBand(['어머니', '친구'], '생일'), null);
  assert.equal(priceBand([], null), null);
  assert.equal(relationOf('여자친구'), '연인');
});

test('the budget question suggests the band; unknown relationships keep the generic choices', () => {
  const ask = state => singleQuestion({ state: { ...singleInitial(), ...state }, issues: [] });
  const parents = ask({ recipients: ['어머니'], occasion: '설날' });
  assert.equal(parents.key, 'amount');
  assert.deepEqual(parents.choices, ['5만 원', '10만 원', '15만 원']);
  assert.match(parents.text, /어머니 명절 선물은 보통 5만 원~15만 원 정도예요\./);
  assert.deepEqual(ask({ recipients: ['직장 상사'], occasion: '생일' }).choices, ['1만 원', '2만 원', '3만 원']);
  const unknown = ask({ recipients: ['민수'] });
  assert.deepEqual(unknown.choices, ['5만 원', '10만 원', '20만 원']);
  assert.doesNotMatch(unknown.text, /보통/);
});

test('items above the band sink by one in the app ranking and say why; at the boundary they do not', () => {
  const product = (id, price) => ({ id, name: id, category: 'decor', price_krw: price, shipping_fee_per_set_krw: 0, stock_sets: 1, sweetness: 'unknown', rating_count: 0 });
  // The pricier item is more popular, so it leads unless the band sinks it.
  const catalog = [{ ...product('a-pricey', 80000), rating_count: 100 }, product('b-fits', 30000)];
  const state = recipients => engineState({ ...singleInitial(), recipients, occasion: '생일', budget: { amount_krw: 100000, shipping_included: true } });
  const plain = { ...APP_RANKING, preferBudgetRange: false };
  const coworker = recommend(catalog, state(['동료']), plain).items;
  assert.deepEqual(coworker.map(p => p.id), ['b-fits', 'a-pricey']);
  assert.equal(coworker[1].over_band, true);
  assert.equal(coworker[0].over_band, undefined, '30,000 is inside 1만~3만');
  assert.deepEqual(recommend(catalog, state(['민수']), plain).items.map(p => p.id), ['a-pricey', 'b-fits'], 'no band: unchanged');
  assert.ok(recommend(catalog, state(['동료'])).items.every(p => !p.over_band), 'baseline ranking (giftAware off) is unchanged');
});

test('milestone occasions have their own bands, so a stated milestone budget is not flagged as too much', () => {
  assert.deepEqual(priceBand(['아버지'], '환갑'), { relation: '부모님', label: '아버지', min: 100000, max: 1000000 });
  assert.equal(priceBand(['부모님'], '결혼기념일').max, 1000000);
  assert.equal(priceBand(['친구'], '결혼').max, 200000);
  assert.equal(priceBand(['와이프'], '출산').max, 500000);
});

test('teachers are named as asked and get the 청탁금지법 notice, never a coworker band', () => {
  assert.deepEqual(priceBand(['아이 담임선생님'], '스승의날'), { relation: '선생님', label: '아이 담임선생님', min: 10000, max: 50000 });
  const ask = singleQuestion({ state: { ...singleInitial(), recipients: ['아이 담임선생님'], occasion: '스승의날' }, issues: [] });
  assert.doesNotMatch(ask.text, /직장동료/);
  assert.match(ask.text, /졸업한 선생님께는 보통 1만 원~5만 원/);
  assert.match(teacherGiftNotice(['아이 담임선생님'], '스승의날'), /청탁금지법/);
  assert.equal(teacherGiftNotice(['어머니'], '생일'), null);
});
