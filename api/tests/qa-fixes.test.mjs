// QA 2026-12-15: served catalog and quick replies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { purchasableListing, readyChoices } from '../worker.mjs';

test('notification-only listings are never served as products', () => {
  assert.equal(purchasableListing({ name: '알림받기 전용 콜드브루 액상 더치커피 원액 20개입' }), false);
  assert.equal(purchasableListing({ name: '[예약구매]샤오미 스마트 줄넘기' }), true);
});

test('ready-state shortcuts fit the picks: nothing about nuts or sweets when nothing is edible', () => {
  const ready = { key: null, text: '조건이 준비됐어요.', choices: ['덜 단 상품으로', '견과류는 빼줘'] };
  assert.deepEqual(readyChoices(ready, { items: [{ category: 'digital' }, { category: 'kitchen' }] }).choices, ['다른 거 보여줘', '좀 더 저렴한 걸로']);
  assert.deepEqual(readyChoices(ready, { items: [{ category: 'digital' }, { category: 'snack' }] }).choices, ready.choices);
  const asking = { key: 'shipping', text: '배송비?', choices: ['배송비 포함'] };
  assert.equal(readyChoices(asking, { items: [{ category: 'digital' }] }), asking);
});
