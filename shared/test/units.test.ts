import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractTimerChips,
  formatFraction,
  formatIngredient,
  parseDurationMinutes,
} from '../src/index.js';

test('formatFraction formats culinary fractions cleanly', () => {
  assert.equal(formatFraction(0.25), '1/4');
  assert.equal(formatFraction(0.5), '1/2');
  assert.equal(formatFraction(1 / 3), '1/3');
  assert.equal(formatFraction(1.5), '1 1/2');
  assert.equal(formatFraction(2), '2');
});

test('formatIngredient scales and respects Dual/US/Metric modes', () => {
  const butter = {
    id: 'b1',
    name: 'unsalted butter',
    usQty: 4,
    usUnit: 'oz',
    metricQty: 115,
    metricUnit: 'g',
  };

  assert.equal(formatIngredient(butter, 1, 'dual').full, '4 oz (115 g) unsalted butter');
  assert.equal(formatIngredient(butter, 2, 'dual').full, '8 oz (230 g) unsalted butter');
  assert.equal(formatIngredient(butter, 0.5, 'us').full, '2 oz unsalted butter');
  assert.equal(formatIngredient(butter, 0.5, 'metric').full, '57.5 g unsalted butter');
});

test('extractTimerChips and parseDurationMinutes extract recipe timings', () => {
  const chips = extractTimerChips('Bake at 350°F for 30 to 40 min, then rest 5 minutes.');
  assert.equal(chips.length, 2);
  assert.equal(chips[0].seconds, 1800);
  assert.equal(chips[1].seconds, 300);
  assert.equal(parseDurationMinutes('Simmer 12 min'), 12);
});
