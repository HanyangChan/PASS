import test from 'node:test';
import assert from 'node:assert/strict';
import { personalizeSession, emptyPersonalization, rememberTurn, recordGift, setGiftOutcome, memoryContext } from '../src/services/personalization.ts';
import { singleInitial } from '../../lib/single-gift.mjs';

test('agent mode does not read the giver\'s taste from the whole message on the device', () => {
  const session = { state: { ...singleInitial(), recipients: ['어머니'] }, issues: [] };
  const text = '나는 과자 좋아하는데 엄마는 견과류 알레르기가 있어';
  assert.deepEqual(personalizeSession(session, emptyPersonalization(), text).session.state.preferences, ['category:snack']);
  assert.deepEqual(personalizeSession(session, emptyPersonalization(), text, undefined, false).session.state.preferences, []);
});

test('agent mode keeps the recipient when a message names several people, but switches for one', () => {
  const session = { state: { ...singleInitial(), recipients: ['어머니'], excluded_ingredients: ['견과류'] }, issues: [] };
  const several = personalizeSession(session, emptyPersonalization(), '아빠랑 엄마 중에 한 분이 우유 알레르기야', undefined, false).session.state;
  assert.deepEqual(several.recipients, ['어머니']);
  assert.deepEqual(several.excluded_ingredients, ['견과류']);
  assert.deepEqual(personalizeSession(session, emptyPersonalization(), '친구 선물 3만원', undefined, false).session.state.recipients, ['친구']);
});

test('agent mode recalls the same remembered facts, including gift reactions, as the classic path', () => {
  let n = 0; const uuid = () => `id-${++n}`;
  const session = { state: singleInitial(), issues: [] };
  let data = rememberTurn(emptyPersonalization(), session, { state: { ...singleInitial(), recipients: ['어머니'], excluded_ingredients: ['견과류'] }, issues: [] }, '2026-11-01T00:00:00Z', uuid);
  data = recordGift(data, '엄마', { id: 'b', name: '선물', category: '뷰티', price: 38000, description: '', icon: 'gift' }, null, '2026-11-02T00:00:00Z', uuid);
  data = setGiftOutcome(data, data.giftEvents[0].id, 'liked', '2026-11-03T00:00:00Z', uuid);
  for (const inference of [true, false]) {
    const state = personalizeSession(session, data, '엄마 선물', undefined, inference).session.state;
    assert.deepEqual(state.excluded_ingredients, ['견과류']);
    assert.deepEqual(state.preferences, []);
  }
  assert.deepEqual(memoryContext(data, ['어머니'], '2026-11-04T00:00:00Z').facts.map(f => f.value), ['category:beauty']);
  assert.deepEqual(personalizeSession(session, emptyPersonalization(), '엄마 선물', undefined, false).session.state.preferences, []);
});
