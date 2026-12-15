import test from 'node:test';
import assert from 'node:assert/strict';
import { budgetLabel } from '../src/budgetLabel.ts';

// QA 2026-12-15: a 5,000원 budget showed as "예산 0.5만 원".
test('budget chips read naturally for amounts under and between 만 원', () => {
  assert.equal(budgetLabel(5000), '5천 원');
  assert.equal(budgetLabel(50000), '5만 원');
  assert.equal(budgetLabel(35000), '3만 5천 원');
  assert.equal(budgetLabel(1000000), '100만 원');
  assert.equal(budgetLabel(12345), '12,345원');
});
