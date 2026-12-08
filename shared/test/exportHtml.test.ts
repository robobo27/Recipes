import assert from 'node:assert/strict';
import test from 'node:test';
import { createStarterRecipes, generateStandaloneRecipeHtml } from '../src/index.js';

test('generateStandaloneRecipeHtml emits diagram rowspan/colspan, sticky panel, and escapes HTML', () => {
  const [brownies] = createStarterRecipes();
  const modified = {
    ...brownies,
    title: 'Brownies <Best & Rich>',
    prepTimeMinutes: '<script>alert(1)</script>' as unknown as number,
    imageUrl: 'javascript:alert(1)',
    steps: brownies.steps.map((s, idx) =>
      idx === 0 ? { ...s, number: '<img onerror=alert(1)>' as unknown as number } : s
    ),
  };

  const html = generateStandaloneRecipeHtml(modified);

  assert.ok(html.includes('Brownies &lt;Best &amp; Rich&gt;'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('&lt;img onerror=alert(1)&gt;'));
  assert.ok(!html.includes('javascript:alert(1)'));
  assert.ok(html.includes('id="side-panel"'));
  assert.ok(html.includes('id="top-ingredients-card"'));
  assert.ok(html.includes('IntersectionObserver'));
  assert.ok(html.includes('rowspan="9"'));
  assert.ok(html.includes('colspan="3"'));
  assert.ok(html.includes('Butter and flour an 8x8-in pan'));
});
