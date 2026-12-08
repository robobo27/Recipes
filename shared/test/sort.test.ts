import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deduplicateTagCounts,
  filterAndSortRecipes,
  type RecipeSummary,
} from '../src/index.js';

function makeSummary(overrides: Partial<RecipeSummary>): RecipeSummary {
  return {
    id: overrides.id || 'id-1',
    title: overrides.title || 'Recipe',
    servings: overrides.servings ?? 4,
    totalTimeMinutes: overrides.totalTimeMinutes ?? null,
    prepTimeMinutes: overrides.prepTimeMinutes ?? null,
    cookTimeMinutes: overrides.cookTimeMinutes ?? null,
    sourceType: overrides.sourceType || 'manual',
    tags: overrides.tags || [],
    ingredientCount: overrides.ingredientCount ?? 5,
    stepCount: overrides.stepCount ?? 3,
    isFavorite: overrides.isFavorite ?? false,
    createdAt: overrides.createdAt || '2026-12-01T10:00:00.000Z',
    updatedAt: overrides.updatedAt || '2026-12-01T10:00:00.000Z',
  };
}

test('deduplicateTagCounts merges tags case-insensitively and sorts by count', () => {
  const list = [
    makeSummary({ id: '1', tags: ['Dinner', 'Baking'] }),
    makeSummary({ id: '2', tags: ['dinner', 'dessert'] }),
    makeSummary({ id: '3', tags: ['Dessert', 'baking'] }),
  ];

  const tags = deduplicateTagCounts(list);
  assert.deepEqual(tags, [
    { tag: 'Baking', count: 2 },
    { tag: 'Dessert', count: 2 },
    { tag: 'Dinner', count: 2 },
  ]);
});

test('filterAndSortRecipes sorts by title, time (nulls last), ingredients, and servings', () => {
  const a = makeSummary({
    id: 'a',
    title: 'Zucchini Bread',
    totalTimeMinutes: null,
    ingredientCount: 8,
    servings: 12,
  });
  const b = makeSummary({
    id: 'b',
    title: 'Apple Tart',
    totalTimeMinutes: 45,
    ingredientCount: 5,
    servings: 6,
  });
  const c = makeSummary({
    id: 'c',
    title: 'Miso Soup',
    totalTimeMinutes: 15,
    ingredientCount: 6,
    servings: 2,
  });

  assert.deepEqual(
    filterAndSortRecipes([a, b, c], { sortBy: 'title_asc' }).map((r) => r.id),
    ['b', 'c', 'a']
  );
  assert.deepEqual(
    filterAndSortRecipes([a, b, c], { sortBy: 'title_desc' }).map((r) => r.id),
    ['a', 'c', 'b']
  );
  assert.deepEqual(
    filterAndSortRecipes([a, b, c], { sortBy: 'time_asc' }).map((r) => r.id),
    ['c', 'b', 'a']
  );
  assert.deepEqual(
    filterAndSortRecipes([a, b, c], { sortBy: 'ingredients_asc' }).map((r) => r.id),
    ['b', 'c', 'a']
  );
  assert.deepEqual(
    filterAndSortRecipes([a, b, c], { sortBy: 'servings_desc' }).map((r) => r.id),
    ['a', 'b', 'c']
  );
});

test('filterAndSortRecipes filters by tag, source, maxMinutes, and favoritesOnly', () => {
  const list = [
    makeSummary({
      id: '1',
      sourceType: 'photo',
      tags: ['dinner'],
      totalTimeMinutes: 25,
      isFavorite: true,
    }),
    makeSummary({
      id: '2',
      sourceType: 'youtube',
      tags: ['Dinner'],
      totalTimeMinutes: 60,
      isFavorite: true,
    }),
    makeSummary({
      id: '3',
      sourceType: 'photo',
      tags: ['Dessert'],
      totalTimeMinutes: 20,
      isFavorite: false,
    }),
  ];

  const out = filterAndSortRecipes(list, {
    selectedTag: 'Dinner',
    sourceFilter: 'photo',
    maxMinutes: 30,
    favoritesOnly: true,
    sortBy: 'updated_desc',
  });

  assert.deepEqual(
    out.map((r) => r.id),
    ['1']
  );
});
