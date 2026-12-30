import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeDiagramGrid,
  createStarterRecipes,
  normalizeRecipeDiagram,
  synthesizeDiagramFromSteps,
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

test('synthesizeDiagramFromSteps uses whole-word matching and accurate verbs for Beef Braised in Barolo', () => {
  const ingredients = [
    { id: '0', name: 'beef chuck-eye roast' },
    { id: '1', name: 'table salt' },
    { id: '2', name: 'black pepper' },
    { id: '3', name: 'pancetta' },
    { id: '4', name: 'onions' },
    { id: '5', name: 'carrots' },
    { id: '6', name: 'celery ribs' },
    { id: '7', name: 'tomato paste' },
    { id: '8', name: 'garlic' },
    { id: '9', name: 'all-purpose flour' },
    { id: '10', name: 'sugar' },
    { id: '11', name: 'Barolo wine' },
    { id: '12', name: 'diced tomatoes' },
    { id: '13', name: 'fresh thyme' },
    { id: '14', name: 'fresh rosemary' },
    { id: '15', name: 'fresh parsley' },
  ];
  const steps = [
    { id: 's1', number: 1, text: 'Preheat oven to 300°F (149°C). Divide roast into 2 halves, trim fat, and tie with twine. Pat dry, season with salt and pepper.', temperature: '300°F (149°C)', durationMinutes: 15 },
    { id: 's2', number: 2, text: 'In a Dutch oven, cook pancetta over medium heat until browned and crisp (8 min). Remove pancetta; leave 2 tbsp fat.', temperature: 'Medium', durationMinutes: 8 },
    { id: 's3', number: 3, text: 'Add roast to Dutch oven with remaining fat; sear until browned on all sides (8 min).', temperature: 'Medium-High', durationMinutes: 8 },
    { id: 's4', number: 4, text: 'Add onions, carrots, celery, and tomato paste; cook until softened and browned (6 min).', temperature: 'Medium', durationMinutes: 6 },
    { id: 's5', number: 5, text: 'Add garlic, flour, sugar, and reserved pancetta; cook and stir until fragrant (30 sec).', temperature: 'Medium', durationMinutes: 1 },
    { id: 's6', number: 6, text: 'Add wine, tomatoes, thyme, rosemary, and parsley. Return roast and juices to pot. Bring to boil, cover with foil and lid, and braise in oven (3 hours).', temperature: '300°F (149°C)', durationMinutes: 180 },
    { id: 's7', number: 7, text: 'Remove roast. Skim fat from liquid. Add minced thyme, bring to boil, and whisk vigorously until reduced to 3 1/2 cups (18 min). Strain and season.', temperature: 'High', durationMinutes: 18 },
    { id: 's8', number: 8, text: 'Remove twine from roast, slice against grain 1/2 inch thick, and serve with 1/4 cup sauce per portion.', durationMinutes: 10 },
  ];

  const diagram = synthesizeDiagramFromSteps(ingredients, steps);
  assert.deepEqual(diagram.prepHeaders, ['Preheat oven to 300°F (149°C)']);
  assert.equal(diagram.columnCount, 8);

  // "twine" must NOT match "Barolo wine" (row 11)
  assert.equal(diagram.operations[0].rowStart, 0);
  assert.equal(diagram.operations[0].rowSpan, 3);
  assert.ok(diagram.operations[0].label.startsWith('season'));

  // Pancetta (row 3) is its own tight box, not labeled "bake" from "Dutch oven"
  assert.equal(diagram.operations[1].rowStart, 3);
  assert.equal(diagram.operations[1].rowSpan, 1);
  assert.ok(diagram.operations[1].label.startsWith('cook'));

  // Sear covers roast + rendered pancetta fat (0..3)
  assert.equal(diagram.operations[2].rowStart, 0);
  assert.equal(diagram.operations[2].rowSpan, 4);
  assert.ok(diagram.operations[2].label.startsWith('sear'));

  // Aromatics (4..7) get a tight block
  assert.equal(diagram.operations[3].rowStart, 4);
  assert.equal(diagram.operations[3].rowSpan, 4);

  // Braise merges all 16 ingredients
  assert.equal(diagram.operations[5].rowStart, 0);
  assert.equal(diagram.operations[5].rowSpan, 16);
  assert.ok(diagram.operations[5].label.startsWith('braise'));

  // Last step is labeled "slice", not "roast"
  assert.ok(diagram.operations[7].label.startsWith('slice'));
});
