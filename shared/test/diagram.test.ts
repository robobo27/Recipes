import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeDiagramGrid,
  createStarterRecipes,
  normalizeRecipeDiagram,
} from '../src/index.js';

test('computeDiagramGrid reproduces exact Brownie diagram spacer blocks', () => {
  const [brownies] = createStarterRecipes();
  const grid = computeDiagramGrid(brownies.ingredients, brownies.diagram);

  assert.equal(grid.length, 9);

  // Row 0: melt, mix (rs=4), mix (rs=5), fold in (rs=9), bake (rs=9)
  assert.equal(grid[0].length, 5);
  assert.deepEqual(
    grid[0].map((c) => (c.kind === 'operation' ? c.operation.label : 'spacer')),
    ['melt', 'mix', 'mix', 'fold\nin', 'bake\n350°F\n(170°C)\n30 to 40\nmin']
  );

  // Row 1 col 0: blank vertical block (rowSpan=3, colSpan=1)
  assert.equal(grid[1].length, 1);
  assert.deepEqual(grid[1][0], {
    kind: 'spacer',
    row: 1,
    col: 0,
    rowSpan: 3,
    colSpan: 1,
  });

  // Rows 2 & 3 covered by spans
  assert.equal(grid[2].length, 0);
  assert.equal(grid[3].length, 0);

  // Row 4 col 0: blank horizontal block (rowSpan=1, colSpan=2)
  assert.equal(grid[4].length, 1);
  assert.deepEqual(grid[4][0], {
    kind: 'spacer',
    row: 4,
    col: 0,
    rowSpan: 1,
    colSpan: 2,
  });

  // Row 5 col 0: large blank rectangle (rowSpan=4, colSpan=3)
  assert.equal(grid[5].length, 1);
  assert.deepEqual(grid[5][0], {
    kind: 'spacer',
    row: 5,
    col: 0,
    rowSpan: 4,
    colSpan: 3,
  });

  assert.equal(grid[6].length, 0);
  assert.equal(grid[7].length, 0);
  assert.equal(grid[8].length, 0);
});

test('computeDiagramGrid covers every cell without overlap in multi-branch diagram', () => {
  const [, chicken] = createStarterRecipes();
  const grid = computeDiagramGrid(chicken.ingredients, chicken.diagram);

  const R = chicken.ingredients.length;
  const C = chicken.diagram.columnCount;
  const seen: number[][] = Array.from({ length: R }, () => Array(C).fill(0));

  for (const row of grid) {
    for (const cell of row) {
      for (let r = cell.row; r < cell.row + cell.rowSpan; r++) {
        for (let c = cell.col; c < cell.col + cell.colSpan; c++) {
          seen[r][c] += 1;
        }
      }
    }
  }

  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      assert.equal(seen[r][c], 1, `Cell (${r},${c}) covered ${seen[r][c]} times`);
    }
  }
});

test('normalizeRecipeDiagram clamps bounds and drops overlapping operations', () => {
  const normalized = normalizeRecipeDiagram(
    {
      prepHeaders: ['  Preheat oven  ', ''],
      columnCount: 2,
      operations: [
        { id: '1', col: 0, rowStart: 0, rowSpan: 3, label: 'mix' },
        { id: '2', col: 0, rowStart: 1, rowSpan: 2, label: 'overlap' },
        { id: '3', col: 1, rowStart: 0, rowSpan: 10, label: 'bake' },
      ],
    },
    4
  );

  assert.deepEqual(normalized.prepHeaders, ['Preheat oven']);
  assert.equal(normalized.operations.length, 2);
  assert.equal(normalized.operations[1].rowSpan, 4);
});
