import { useState } from 'react';
import {
  computeDiagramGrid,
  formatIngredient,
  type DiagramOperation,
  type Recipe,
  type UnitDisplayMode,
} from '@recipes/shared';

interface RecipeDiagramProps {
  recipe: Recipe;
  scale: number;
  unitMode: UnitDisplayMode;
  checkedIngredients: Set<number>;
  onToggleIngredient: (index: number) => void;
  onSelectStep?: (stepNumber: number) => void;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const p of paragraphs) {
    const words = p.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const test = `${current} ${words[i]}`;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}

export function exportDiagramToPng(
  recipe: Recipe,
  scale: number,
  unitMode: UnitDisplayMode
): void {
  const grid = computeDiagramGrid(recipe.ingredients, recipe.diagram);
  const colCount = Math.max(1, recipe.diagram.columnCount);
  const rowCount = recipe.ingredients.length;
  if (rowCount === 0) return;

  const haloPad = 18;
  const ingColW = 340;
  const opColW = colCount <= 5 ? 76 : 68;
  const tableW = ingColW + colCount * opColW;
  const font = '14px "Trebuchet MS", "Segoe UI", sans-serif';
  const lineH = 19;

  const probe = document.createElement('canvas').getContext('2d');
  if (!probe) return;
  probe.font = font;

  const prepHeights = recipe.diagram.prepHeaders.map((hdr) => {
    const lines = wrapTextLines(probe, hdr, tableW - 24);
    return Math.max(30, lines.length * lineH + 12);
  });

  const rowHeights = recipe.ingredients.map((ing) => {
    const txt = formatIngredient(ing, scale, unitMode).full;
    const lines = wrapTextLines(probe, txt, ingColW - 20);
    return Math.max(32, lines.length * lineH + 12);
  });

  const headerTotalH = prepHeights.reduce((a, b) => a + b, 0);
  const bodyTotalH = rowHeights.reduce((a, b) => a + b, 0);
  const tableH = headerTotalH + bodyTotalH;

  const canvasW = tableW + haloPad * 2;
  const canvasH = tableH + haloPad * 2;
  const dpr = 2;

  const canvas = document.createElement('canvas');
  canvas.width = canvasW * dpr;
  canvas.height = canvasH * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.scale(dpr, dpr);
  ctx.font = font;

  // Cream/pastel-yellow outer halo
  ctx.fillStyle = '#fefce8';
  ctx.beginPath();
  ctx.roundRect(0, 0, canvasW, canvasH, 14);
  ctx.fill();

  const tx = haloPad;
  const ty = haloPad;

  // White table interior
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(tx, ty, tableW, tableH);

  // Prep headers
  let curY = ty;
  ctx.fillStyle = '#111827';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < recipe.diagram.prepHeaders.length; i++) {
    const h = prepHeights[i];
    const lines = wrapTextLines(ctx, recipe.diagram.prepHeaders[i], tableW - 24);
    const startY = curY + h / 2 - ((lines.length - 1) * lineH) / 2;
    lines.forEach((line, li) => {
      ctx.fillText(line, tx + tableW / 2, startY + li * lineH);
    });
    ctx.strokeStyle = '#1f9d45';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(tx, curY + h);
    ctx.lineTo(tx + tableW, curY + h);
    ctx.stroke();
    curY += h;
  }

  // Row Y offsets
  const rowTops: number[] = [];
  let ry = curY;
  for (let r = 0; r < rowCount; r++) {
    rowTops.push(ry);
    ry += rowHeights[r];
  }
  rowTops.push(ry);

  // Ingredients column
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#111827';
  for (let r = 0; r < rowCount; r++) {
    const txt = formatIngredient(recipe.ingredients[r], scale, unitMode).full;
    const lines = wrapTextLines(ctx, txt, ingColW - 20);
    const h = rowHeights[r];
    const startY = rowTops[r] + h / 2 - ((lines.length - 1) * lineH) / 2;
    lines.forEach((line, li) => {
      ctx.fillText(line, tx + 10, startY + li * lineH);
    });

    if (r < rowCount - 1) {
      ctx.strokeStyle = '#1f9d45';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(tx, rowTops[r + 1]);
      ctx.lineTo(tx + ingColW, rowTops[r + 1]);
      ctx.stroke();
    }
  }

  // Vertical divider after ingredients column
  ctx.strokeStyle = '#1f9d45';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(tx + ingColW, curY);
  ctx.lineTo(tx + ingColW, ty + tableH);
  ctx.stroke();

  // Operation & spacer cells
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const row of grid) {
    for (const cell of row) {
      const cx = tx + ingColW + cell.col * opColW;
      const cy = rowTops[cell.row];
      const cw = cell.colSpan * opColW;
      const ch = rowTops[cell.row + cell.rowSpan] - cy;

      ctx.strokeStyle = '#1f9d45';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx, cy, cw, ch);

      if (cell.kind === 'operation') {
        const lines = wrapTextLines(ctx, cell.operation.label, cw - 10);
        const startY = cy + ch / 2 - ((lines.length - 1) * lineH) / 2;
        ctx.fillStyle = '#111827';
        lines.forEach((line, li) => {
          ctx.fillText(line, cx + cw / 2, startY + li * lineH);
        });
      }
    }
  }

  // Crisp outer border
  ctx.strokeStyle = '#1f9d45';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(tx, ty, tableW, tableH);

  const link = document.createElement('a');
  const slug =
    recipe.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'recipe';
  link.download = `${slug}-diagram.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export function RecipeDiagram({
  recipe,
  scale,
  unitMode,
  checkedIngredients,
  onToggleIngredient,
  onSelectStep,
}: RecipeDiagramProps) {
  const [hoveredOp, setHoveredOp] = useState<DiagramOperation | null>(null);
  const grid = computeDiagramGrid(recipe.ingredients, recipe.diagram);
  const totalCols = 1 + Math.max(1, recipe.diagram.columnCount);

  if (recipe.ingredients.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-stone-300 bg-stone-50 p-6 text-center text-sm text-stone-500">
        Add ingredients to generate the Cooking-for-Engineers summary diagram.
      </div>
    );
  }

  const isRowHighlighted = (rowIdx: number) =>
    hoveredOp != null &&
    rowIdx >= hoveredOp.rowStart &&
    rowIdx < hoveredOp.rowStart + hoveredOp.rowSpan;

  return (
    <div className="cfe-halo overflow-x-auto">
      <table className="cfe-table">
        {recipe.diagram.prepHeaders.length > 0 && (
          <thead>
            {recipe.diagram.prepHeaders.map((hdr, idx) => (
              <tr key={idx}>
                <th className="cfe-prep" colSpan={totalCols}>
                  {hdr}
                </th>
              </tr>
            ))}
          </thead>
        )}
        <tbody>
          {recipe.ingredients.map((ing, r) => {
            const formatted = formatIngredient(ing, scale, unitMode);
            const checked = checkedIngredients.has(r);
            const highlighted = isRowHighlighted(r);

            return (
              <tr key={ing.id || r}>
                <td
                  onClick={() => onToggleIngredient(r)}
                  title="Click to check off ingredient"
                  className={`cfe-ing cursor-pointer select-none ${
                    checked ? 'is-checked' : ''
                  } ${highlighted ? 'is-highlighted' : ''}`}
                >
                  {formatted.full}
                </td>
                {(grid[r] || []).map((cell) => {
                  if (cell.kind === 'operation') {
                    const op = cell.operation;
                    const opHovered = hoveredOp?.id === op.id;
                    return (
                      <td
                        key={`${cell.row}-${cell.col}`}
                        rowSpan={cell.rowSpan}
                        colSpan={1}
                        onMouseEnter={() => setHoveredOp(op)}
                        onMouseLeave={() => setHoveredOp(null)}
                        onClick={() => {
                          if (op.stepNumber && onSelectStep) {
                            onSelectStep(op.stepNumber);
                          }
                        }}
                        title={
                          op.stepNumber
                            ? `Jump to Step ${op.stepNumber}`
                            : 'Hover to highlight feeding ingredients'
                        }
                        className={`cfe-op ${op.stepNumber ? 'cursor-pointer' : ''} ${
                          opHovered ? 'is-highlighted' : ''
                        }`}
                      >
                        {op.label.split('\n').map((line, li, arr) => (
                          <span key={li}>
                            {line}
                            {li < arr.length - 1 && <br />}
                          </span>
                        ))}
                      </td>
                    );
                  }
                  return (
                    <td
                      key={`${cell.row}-${cell.col}`}
                      rowSpan={cell.rowSpan}
                      colSpan={cell.colSpan}
                      className="cfe-spacer"
                    />
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
