import type {
  DiagramGridCell,
  DiagramOperation,
  Ingredient,
  RecipeDiagram,
  RecipeStep,
} from './types.js';

/**
 * Computes the complete row-by-row table cell matrix for the Cooking-for-Engineers
 * diagram, placing all operation cells and merging contiguous blank spacer regions
 * into minimal rectangular cells whose left and right vertical boundaries match
 * neighboring operations exactly.
 */
export function computeDiagramGrid(
  ingredients: Ingredient[],
  diagram: RecipeDiagram
): DiagramGridCell[][] {
  const rowCount = ingredients.length;
  const colCount = Math.max(1, diagram.columnCount);

  if (rowCount === 0) {
    return [];
  }

  // Track which grid cells are covered by an operation or already emitted spacer
  const opGrid: Array<Array<DiagramOperation | null>> = Array.from({ length: rowCount }, () =>
    Array.from({ length: colCount }, () => null)
  );
  const visited: boolean[][] = Array.from({ length: rowCount }, () =>
    Array.from({ length: colCount }, () => false)
  );

  // Place valid, non-overlapping operations sorted deterministically
  const sortedOps = [...diagram.operations].sort((a, b) => a.col - b.col || a.rowStart - b.rowStart);
  const opStarts = new Map<string, DiagramOperation>();

  for (const op of sortedOps) {
    const c = Math.max(0, Math.min(colCount - 1, Math.floor(op.col)));
    const r0 = Math.max(0, Math.min(rowCount - 1, Math.floor(op.rowStart)));
    const maxSpan = rowCount - r0;
    const span = Math.max(1, Math.min(maxSpan, Math.floor(op.rowSpan)));

    let canPlace = true;
    for (let r = r0; r < r0 + span; r++) {
      if (opGrid[r][c] !== null) {
        canPlace = false;
        break;
      }
    }
    if (!canPlace) continue;

    const normalizedOp: DiagramOperation = {
      ...op,
      col: c,
      rowStart: r0,
      rowSpan: span,
    };
    for (let r = r0; r < r0 + span; r++) {
      opGrid[r][c] = normalizedOp;
    }
    opStarts.set(`${r0}:${c}`, normalizedOp);
  }

  const rows: DiagramGridCell[][] = Array.from({ length: rowCount }, () => []);

  for (let r = 0; r < rowCount; r++) {
    for (let c = 0; c < colCount; c++) {
      if (visited[r][c]) continue;

      const op = opGrid[r][c];
      if (op !== null) {
        const startOp = opStarts.get(`${r}:${c}`);
        if (startOp) {
          for (let rr = r; rr < r + startOp.rowSpan; rr++) {
            visited[rr][c] = true;
          }
          rows[r].push({
            kind: 'operation',
            row: r,
            col: c,
            rowSpan: startOp.rowSpan,
            colSpan: 1,
            operation: startOp,
          });
        }
        continue;
      }

      // Compute horizontal free width w starting at (r, c)
      let w = 0;
      while (c + w < colCount && opGrid[r][c + w] === null && !visited[r][c + w]) {
        w++;
      }

      // Expand height h downward only while all [r2][c..c+w-1] are free AND
      // left/right walls match (so blank regions never cross staggered column edges)
      let h = 1;
      for (let r2 = r + 1; r2 < rowCount; r2++) {
        let allFree = true;
        for (let cc = c; cc < c + w; cc++) {
          if (opGrid[r2][cc] !== null || visited[r2][cc]) {
            allFree = false;
            break;
          }
        }
        if (!allFree) break;

        const leftWallOk = c === 0 || opGrid[r2][c - 1] !== null || visited[r2][c - 1];
        const rightWallOk = c + w === colCount || opGrid[r2][c + w] !== null;
        if (!leftWallOk || !rightWallOk) break;

        h++;
      }

      for (let rr = r; rr < r + h; rr++) {
        for (let cc = c; cc < c + w; cc++) {
          visited[rr][cc] = true;
        }
      }

      rows[r].push({
        kind: 'spacer',
        row: r,
        col: c,
        rowSpan: h,
        colSpan: w,
      });
    }
  }

  return rows;
}

/**
 * Normalizes a RecipeDiagram: clamps coordinates to bounds, removes overlapping
 * operations, and trims empty trailing columns if requested.
 */
export function normalizeRecipeDiagram(
  diagram: RecipeDiagram | null | undefined,
  ingredientCount: number
): RecipeDiagram {
  const prepHeaders = Array.isArray(diagram?.prepHeaders)
    ? diagram.prepHeaders.map((s) => String(s).trim()).filter(Boolean)
    : [];

  if (ingredientCount <= 0) {
    return {
      prepHeaders,
      columnCount: 1,
      operations: [],
    };
  }

  const rawOps = Array.isArray(diagram?.operations) ? diagram.operations : [];
  let maxCol = Math.max(0, (diagram?.columnCount ?? 1) - 1);
  for (const op of rawOps) {
    if (Number.isFinite(op.col) && op.col > maxCol) {
      maxCol = Math.floor(op.col);
    }
  }
  const colCount = Math.max(1, Math.min(20, maxCol + 1));

  const occupied: boolean[][] = Array.from({ length: ingredientCount }, () =>
    Array.from({ length: colCount }, () => false)
  );
  const cleanOps: DiagramOperation[] = [];

  const sorted = [...rawOps].sort((a, b) => a.col - b.col || a.rowStart - b.rowStart);
  for (let i = 0; i < sorted.length; i++) {
    const op = sorted[i];
    const col = Math.max(0, Math.min(colCount - 1, Math.floor(op.col || 0)));
    const rowStart = Math.max(0, Math.min(ingredientCount - 1, Math.floor(op.rowStart || 0)));
    const rowSpan = Math.max(1, Math.min(ingredientCount - rowStart, Math.floor(op.rowSpan || 1)));
    const label = String(op.label || '').trim();
    if (!label) continue;

    let overlap = false;
    for (let r = rowStart; r < rowStart + rowSpan; r++) {
      if (occupied[r][col]) {
        overlap = true;
        break;
      }
    }
    if (overlap) continue;

    for (let r = rowStart; r < rowStart + rowSpan; r++) {
      occupied[r][col] = true;
    }

    cleanOps.push({
      id: op.id || `op-${col}-${rowStart}-${i + 1}`,
      col,
      rowStart,
      rowSpan,
      label,
      temperature: op.temperature ?? null,
      duration: op.duration ?? null,
      stepNumber: op.stepNumber ?? null,
    });
  }

  return {
    prepHeaders,
    columnCount: colCount,
    operations: cleanOps,
  };
}

const VERB_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\b(preheat|oven)\b/i, label: 'bake' },
  { pattern: /\bmelt\b/i, label: 'melt' },
  { pattern: /\bwhisk\b/i, label: 'whisk' },
  { pattern: /\bfold\b/i, label: 'fold\nin' },
  { pattern: /\bbeat\b/i, label: 'beat' },
  { pattern: /\bcream\b/i, label: 'cream' },
  { pattern: /\bsift\b/i, label: 'sift' },
  { pattern: /\bsear\b/i, label: 'sear' },
  { pattern: /\bsaut[eé]\b/i, label: 'sauté' },
  { pattern: /\bsimmer\b/i, label: 'simmer' },
  { pattern: /\bboil\b/i, label: 'boil' },
  { pattern: /\broast\b/i, label: 'roast' },
  { pattern: /\bbake\b/i, label: 'bake' },
  { pattern: /\bbroil\b/i, label: 'broil' },
  { pattern: /\bgrill\b/i, label: 'grill' },
  { pattern: /\bchill\b/i, label: 'chill' },
  { pattern: /\btoast\b/i, label: 'toast' },
  { pattern: /\bstir\b/i, label: 'stir' },
  { pattern: /\bcombine\b/i, label: 'combine' },
  { pattern: /\bmix\b/i, label: 'mix' },
];

function extractShortVerb(text: string): string {
  for (const { pattern, label } of VERB_PATTERNS) {
    if (pattern.test(text)) return label;
  }
  const words = text
    .replace(/[^\w\s-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return (words[0] || 'combine').toLowerCase();
}

/**
 * Deterministic fallback diagram synthesizer from ingredients + steps when an
 * imported or manually edited recipe doesn't yet have a custom diagram.
 */
export function synthesizeDiagramFromSteps(
  ingredients: Ingredient[],
  steps: RecipeStep[],
  existingPrepHeaders: string[] = []
): RecipeDiagram {
  const n = ingredients.length;
  if (n === 0) {
    return { prepHeaders: existingPrepHeaders, columnCount: 1, operations: [] };
  }

  const prepHeaders = [...existingPrepHeaders];
  const ops: DiagramOperation[] = [];
  const activeSteps: RecipeStep[] = [];

  for (const step of steps) {
    const t = step.text.trim();
    if (!t) continue;
    if (/^\s*(preheat|butter and flour|grease|line)\b/i.test(t) && t.length <= 90) {
      if (!prepHeaders.includes(t.replace(/\.$/, ''))) {
        prepHeaders.push(t.replace(/\.$/, ''));
      }
      continue;
    }
    activeSteps.push(step);
  }

  if (activeSteps.length === 0) {
    return {
      prepHeaders,
      columnCount: 1,
      operations: [
        {
          id: 'op-0',
          col: 0,
          rowStart: 0,
          rowSpan: n,
          label: 'combine',
          stepNumber: steps[0]?.number ?? 1,
        },
      ],
    };
  }

  // Match ingredients mentioned in each step to grow a clean left-to-right cascade
  let coveredMaxRow = -1;
  let col = 0;

  for (let i = 0; i < activeSteps.length; i++) {
    const step = activeSteps[i];
    const lowerText = step.text.toLowerCase();
    const matchedRows: number[] = [];

    for (let r = 0; r < n; r++) {
      const ingWords = ingredients[r].name
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length >= 4);
      if (ingWords.some((w) => lowerText.includes(w))) {
        matchedRows.push(r);
      }
    }

    const isLast = i === activeSteps.length - 1;
    let rowStart = 0;
    let rowSpan = n;

    if (!isLast) {
      const highestMatched =
        matchedRows.length > 0
          ? Math.max(...matchedRows)
          : Math.min(n - 1, Math.max(0, Math.round(((i + 1) / activeSteps.length) * n) - 1));
      const nextMax = Math.max(coveredMaxRow, highestMatched);
      rowStart = 0;
      rowSpan = Math.max(1, Math.min(n, nextMax + 1));
      coveredMaxRow = rowSpan - 1;
    }

    const verb = extractShortVerb(step.text);
    const lines = [verb];
    if (step.temperature) lines.push(step.temperature);
    if (step.durationMinutes) lines.push(`${step.durationMinutes} min`);

    ops.push({
      id: `op-synth-${col}`,
      col,
      rowStart,
      rowSpan,
      label: lines.join('\n'),
      temperature: step.temperature ?? null,
      duration: step.durationMinutes ? `${step.durationMinutes} min` : null,
      stepNumber: step.number,
    });
    col++;
  }

  return normalizeRecipeDiagram(
    {
      prepHeaders,
      columnCount: Math.max(1, col),
      operations: ops,
    },
    n
  );
}
