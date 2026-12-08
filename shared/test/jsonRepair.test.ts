import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAiJsonObject } from '../src/index.js';

test('parseAiJsonObject repairs missing commas between array objects and properties', () => {
  const broken = `{
    "title": "Roasted Carrots"
    "servings": 4,
    "ingredients": [
      { "name": "carrots" }
      { "name": "olive oil" }
    ]
  }`;
  const parsed = parseAiJsonObject(broken);
  assert.equal(parsed.title, 'Roasted Carrots');
  assert.equal(parsed.servings, 4);
  assert.equal((parsed.ingredients as unknown[]).length, 2);
});

test('parseAiJsonObject strips trailing commas and escapes raw newlines in strings', () => {
  const broken = `{
    "title": "Line 1
Line 2",
    "tags": ["Dinner", "Easy",],
  }`;
  const parsed = parseAiJsonObject(broken);
  assert.equal(parsed.title, 'Line 1\nLine 2');
  assert.deepEqual(parsed.tags, ['Dinner', 'Easy']);
});

test('parseAiJsonObject closes truncated JSON containers cleanly', () => {
  const truncated = `{"title": "Quick Soup", "ingredients": [{"name": "broth"}, {"name": "onion"`;
  const parsed = parseAiJsonObject(truncated);
  assert.equal(parsed.title, 'Quick Soup');
  assert.equal((parsed.ingredients as unknown[]).length, 2);
});
