// QA 2026-12-15 (deployed app, 꼼꼼하게 mode): product filters and list shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import { recommend, rankProducts, productAllergens, diverseTop, APP_RANKING } from '../lib/engine.mjs';
import { singleInitial, engineState } from '../lib/single-gift.mjs';
import { isFragranceProduct } from '../lib/fragrance.mjs';

const product = (id, name, category, price = 30000, extra = {}) => ({
  id, name, category, price_krw: price, shipping_fee_per_set_krw: 0, stock_sets: 5, sweetness: 'unknown',
  rating_count: 10, allergens_declared: [], arrival_date: '2026-12-18', packaging: 'basic', ...extra,
});
const state = extra => engineState({ ...singleInitial(), recipients: ['어머니'], budget: { amount_krw: 50000, shipping_included: true }, ...extra });

test('a peanut allergy also removes mixed-nut packs whose names do not say 땅콩', () => {
  // Deployed: 어머니 땅콩 알레르기 → "견과류 하루견과 믹스 한줌견과 매일 선물세트" ranked 3rd.
  const nuts = product('nuts', '견과류 하루견과 믹스 한줌견과 매일 선물세트 사무실', 'food', 29100);
  const honey = product('honey', '국산 아카시아꿀 선물세트', 'food', 29000);
  assert.ok(productAllergens(nuts).includes('땅콩'));
  const ids = rankProducts([nuts, honey], state({ excluded_ingredients: ['땅콩'] }), APP_RANKING).items.map(p => p.id);
  assert.deepEqual(ids, ['honey']);
  assert.deepEqual(productAllergens(product('mouse', '하루 종일 쓰는 마우스', 'digital')), [], 'only edible items are re-tagged from names');
});

test('avoiding fragrance also removes scent-named body care and perfume words written in Korean', () => {
  // Deployed: "향수는 말고" → 1위 "[산타마리아노벨라]프리지아 라이트 바디워시+로션".
  assert.equal(isFragranceProduct({ name: '[산타마리아노벨라]프리지아 라이트 바디워시+로션 250ml & 250ml 2종 세트' }), true);
  assert.equal(isFragranceProduct({ name: '논픽션 오드퍼퓸 미니 트리오 세트' }), true);
  assert.equal(isFragranceProduct({ name: '탬버린즈 퍼퓸 핸드크림 카모 30ML' }), true);
  assert.equal(isFragranceProduct({ name: '무향 고보습 바디로션' }), false, 'unscented stays allowed');
  assert.equal(isFragranceProduct({ name: '라로슈포제 시카플라스트 밤' }), false, 'care without a scent name stays allowed');
  assert.equal(isFragranceProduct({ name: '프리지아 꽃다발 3호' }), false, 'a flower bouquet is not a scented care product');
});

test('without a requested kind, the top three hold at most two picks of one category', () => {
  // Deployed: 친구 집들이 → 커피·차 ×3 (seeded friend taste), 여자친구 → 뷰티 ×3.
  const items = [product('c1', 'a', 'coffee_tea'), product('c2', 'b', 'coffee_tea'), product('c3', 'c', 'coffee_tea'), product('k1', 'd', 'kitchen')];
  assert.deepEqual(diverseTop(items, state(), APP_RANKING).map(p => p.id), ['c1', 'c2', 'k1']);
  assert.deepEqual(diverseTop(items, state({ preferences: ['category:coffee_tea'] }), APP_RANKING).map(p => p.id), ['c1', 'c2', 'c3'], 'a requested kind fills the list');
  assert.deepEqual(diverseTop(items.slice(0, 3), state(), APP_RANKING).map(p => p.id), ['c1', 'c2', 'c3'], 'with nothing else to show, the list stays full');
  assert.deepEqual(diverseTop(items, state(), {}).map(p => p.id), ['c1', 'c2', 'c3'], 'baseline ranking is unchanged');
  assert.equal(recommend(items, state(), APP_RANKING).items.filter(p => p.category === 'coffee_tea').length, 2);
});
