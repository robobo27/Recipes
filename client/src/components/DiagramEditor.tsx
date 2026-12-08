import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  computeDiagramGrid,
  formatIngredient,
  normalizeRecipeDiagram,
  synthesizeDiagramFromSteps,
  type DiagramOperation,
  type Ingredient,
  type Recipe,
  type RecipeDiagram,
  type UnitDisplayMode,
} from '@recipes/shared';

interface DiagramEditorProps {
  recipe: Recipe;
  scale: number;
  unitMode: UnitDisplayMode;
  onSave: (ingredients: Ingredient[], diagram: RecipeDiagram) => Promise<void>;
  onRebuildAi: () => Promise<void>;
  onCancel: () => void;
}

export function DiagramEditor({
  recipe,
  scale,
  unitMode,
  onSave,
  onRebuildAi,
  onCancel,
}: DiagramEditorProps) {
  const [ingredients, setIngredients] = useState<Ingredient[]>(() => [...recipe.ingredients]);
  const [diagram, setDiagram] = useState<RecipeDiagram>(() =>
    normalizeRecipeDiagram(recipe.diagram, recipe.ingredients.length)
  );
  const [newPrep, setNewPrep] = useState('');
  const [saving, setSaving] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);

  // Selected operation or new cell target
  const [editingOp, setEditingOp] = useState<DiagramOperation | null>(null);

  const grid = computeDiagramGrid(ingredients, diagram);
  const colCount = Math.max(1, diagram.columnCount);

  const moveIngredient = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= ingredients.length) return;
    const nextIngs = [...ingredients];
    const [moved] = nextIngs.splice(idx, 1);
    nextIngs.splice(target, 0, moved);

    // Remap single-row operations cleanly if they match moved rows
    const nextOps = diagram.operations.map((op) => {
      if (op.rowSpan === 1) {
        if (op.rowStart === idx) return { ...op, rowStart: target };
        if (op.rowStart === target) return { ...op, rowStart: idx };
      }
      return op;
    });

    setIngredients(nextIngs);
    setDiagram((d) => normalizeRecipeDiagram({ ...d, operations: nextOps }, nextIngs.length));
  };

  const addPrepHeader = () => {
    const text = newPrep.trim();
    if (!text) return;
    setDiagram((d) => ({ ...d, prepHeaders: [...d.prepHeaders, text] }));
    setNewPrep('');
  };

  const updatePrepHeader = (idx: number, value: string) => {
    setDiagram((d) => ({
      ...d,
      prepHeaders: d.prepHeaders.map((h, i) => (i === idx ? value : h)),
    }));
  };

  const removePrepHeader = (idx: number) => {
    setDiagram((d) => ({
      ...d,
      prepHeaders: d.prepHeaders.filter((_, i) => i !== idx),
    }));
  };

  const addColumn = () => {
    setDiagram((d) => ({ ...d, columnCount: Math.min(12, d.columnCount + 1) }));
  };

  const removeLastColumn = () => {
    if (diagram.columnCount <= 1) return;
    const nextCount = diagram.columnCount - 1;
    setDiagram((d) =>
      normalizeRecipeDiagram(
        {
          ...d,
          columnCount: nextCount,
          operations: d.operations.filter((op) => op.col < nextCount),
        },
        ingredients.length
      )
    );
  };

  const openNewOperationAt = (row: number, col: number) => {
    setEditingOp({
      id: `op-${Date.now()}`,
      col,
      rowStart: row,
      rowSpan: 1,
      label: 'mix',
      stepNumber: null,
    });
  };

  const saveEditingOp = () => {
    if (!editingOp || !editingOp.label.trim()) return;
    const filtered = diagram.operations.filter((o) => o.id !== editingOp.id);
    // Remove operations in the same column that would overlap the edited span
    const r0 = Math.max(0, Math.min(ingredients.length - 1, editingOp.rowStart));
    const r1 = Math.min(ingredients.length, r0 + Math.max(1, editingOp.rowSpan));
    const nonConflicting = filtered.filter((o) => {
      if (o.col !== editingOp.col) return true;
      const o0 = o.rowStart;
      const o1 = o.rowStart + o.rowSpan;
      return o1 <= r0 || o0 >= r1;
    });

    const next = normalizeRecipeDiagram(
      {
        ...diagram,
        columnCount: Math.max(diagram.columnCount, editingOp.col + 1),
        operations: [
          ...nonConflicting,
          { ...editingOp, rowStart: r0, rowSpan: r1 - r0, label: editingOp.label.trim() },
        ],
      },
      ingredients.length
    );
    setDiagram(next);
    setEditingOp(null);
  };

  const deleteEditingOp = () => {
    if (!editingOp) return;
    setDiagram((d) => ({
      ...d,
      operations: d.operations.filter((o) => o.id !== editingOp.id),
    }));
    setEditingOp(null);
  };

  const handleAutoGenerate = () => {
    setDiagram(synthesizeDiagramFromSteps(ingredients, recipe.steps, diagram.prepHeaders));
    setEditingOp(null);
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      await onSave(ingredients, normalizeRecipeDiagram(diagram, ingredients.length));
    } finally {
      setSaving(false);
    }
  };

  const handleAiRebuild = async () => {
    setRebuilding(true);
    try {
      await onRebuildAi();
    } finally {
      setRebuilding(false);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-stone-900">Diagram Visual Editor</h3>
          <p className="text-xs text-stone-500">
            Click any cell in the grid to add, merge (`rowSpan`), or edit an operation. Reorder
            ingredients so combined items sit adjacent.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAutoGenerate}
            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
          >
            <Wand2 className="h-3.5 w-3.5" /> Auto-Generate
          </button>
          <button
            type="button"
            disabled={rebuilding}
            onClick={handleAiRebuild}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {rebuilding ? 'Rebuilding...' : 'AI Rebuild'}
          </button>
        </div>
      </div>

      {/* Prep Headers */}
      <div className="space-y-1.5 rounded-xl border border-stone-200 bg-white p-3">
        <div className="text-xs font-semibold text-stone-700">Top Prep Header Rows</div>
        {diagram.prepHeaders.map((hdr, i) => (
          <div key={i} className="flex items-center gap-2">
            <input
              type="text"
              value={hdr}
              onChange={(e) => updatePrepHeader(i, e.target.value)}
              className="flex-1 rounded-lg border border-stone-200 px-2.5 py-1 text-xs focus:border-emerald-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => removePrepHeader(i)}
              className="rounded-lg p-1 text-stone-400 hover:bg-red-50 hover:text-red-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        <div className="flex items-center gap-2 pt-1">
          <input
            type="text"
            value={newPrep}
            onChange={(e) => setNewPrep(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addPrepHeader())}
            placeholder="e.g., Preheat oven to 350°F (170°C)"
            className="flex-1 rounded-lg border border-stone-200 px-2.5 py-1 text-xs focus:border-emerald-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={addPrepHeader}
            className="inline-flex items-center gap-1 rounded-lg bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-200"
          >
            <Plus className="h-3.5 w-3.5" /> Add Header
          </button>
        </div>
      </div>

      {/* Columns bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-medium text-stone-600">
          Operation Columns: <strong>{colCount}</strong>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={removeLastColumn}
            disabled={colCount <= 1}
            className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
          >
            - Remove Last Col
          </button>
          <button
            type="button"
            onClick={addColumn}
            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50"
          >
            <Plus className="h-3.5 w-3.5" /> Add Col
          </button>
        </div>
      </div>

      {/* Interactive Grid */}
      <div className="cfe-halo overflow-x-auto">
        <table className="cfe-table">
          <thead>
            <tr>
              <th className="cfe-prep text-xs text-stone-500">Ingredient Row (Reorder)</th>
              {Array.from({ length: colCount }, (_, c) => (
                <th key={c} className="cfe-prep text-xs text-stone-500">
                  Col {c + 1}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ingredients.map((ing, r) => (
              <tr key={ing.id || r}>
                <td className="cfe-ing">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs">
                      <span className="mr-1.5 font-mono text-[10px] text-stone-400">#{r + 1}</span>
                      {formatIngredient(ing, scale, unitMode).full}
                    </span>
                    <span className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        disabled={r === 0}
                        onClick={() => moveIngredient(r, -1)}
                        className="rounded p-0.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700 disabled:opacity-30"
                        title="Move up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={r === ingredients.length - 1}
                        onClick={() => moveIngredient(r, 1)}
                        className="rounded p-0.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700 disabled:opacity-30"
                        title="Move down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  </div>
                </td>

                {(grid[r] || []).map((cell) => {
                  if (cell.kind === 'operation') {
                    const op = cell.operation;
                    const selected = editingOp?.id === op.id;
                    return (
                      <td
                        key={`${cell.row}-${cell.col}`}
                        rowSpan={cell.rowSpan}
                        colSpan={1}
                        onClick={() => setEditingOp({ ...op })}
                        className={`cfe-op cursor-pointer ${
                          selected ? 'ring-2 ring-emerald-600 ring-inset bg-emerald-50!' : 'hover:bg-emerald-50/70!'
                        }`}
                        title="Click to edit operation"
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

                  // For spacers, render clickable sub-cells per row/col inside editor? No, keep exact colspan/rowspan and open on click!
                  return (
                    <td
                      key={`${cell.row}-${cell.col}`}
                      rowSpan={cell.rowSpan}
                      colSpan={cell.colSpan}
                      onClick={() => openNewOperationAt(cell.row, cell.col)}
                      className="cfe-spacer cursor-pointer text-center text-[11px] text-stone-300 hover:bg-emerald-50/50! hover:text-emerald-700"
                      title={`Click to add operation at row ${cell.row + 1}, col ${cell.col + 1}`}
                    >
                      +
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Operation Inspector */}
      {editingOp && (
        <div className="rounded-xl border border-emerald-300 bg-white p-3.5 shadow-xs">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-xs font-bold text-stone-800">
              Edit Operation Cell (Col {editingOp.col + 1})
            </span>
            <button
              type="button"
              onClick={deleteEditingOp}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Remove Cell
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <label className="block text-xs">
              <span className="font-medium text-stone-600">Column (1–{colCount})</span>
              <input
                type="number"
                min={1}
                max={colCount}
                value={editingOp.col + 1}
                onChange={(e) =>
                  setEditingOp({
                    ...editingOp,
                    col: Math.max(0, Math.min(colCount - 1, Number(e.target.value) - 1)),
                  })
                }
                className="mt-1 w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-stone-600">Start Row (1–{ingredients.length})</span>
              <input
                type="number"
                min={1}
                max={ingredients.length}
                value={editingOp.rowStart + 1}
                onChange={(e) =>
                  setEditingOp({
                    ...editingOp,
                    rowStart: Math.max(0, Math.min(ingredients.length - 1, Number(e.target.value) - 1)),
                  })
                }
                className="mt-1 w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-stone-600">Rows Merged (rowSpan)</span>
              <input
                type="number"
                min={1}
                max={Math.max(1, ingredients.length - editingOp.rowStart)}
                value={editingOp.rowSpan}
                onChange={(e) =>
                  setEditingOp({
                    ...editingOp,
                    rowSpan: Math.max(
                      1,
                      Math.min(ingredients.length - editingOp.rowStart, Number(e.target.value) || 1)
                    ),
                  })
                }
                className="mt-1 w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-stone-600">Linked Step #</span>
              <input
                type="number"
                min={1}
                value={editingOp.stepNumber ?? ''}
                placeholder="Optional"
                onChange={(e) =>
                  setEditingOp({
                    ...editingOp,
                    stepNumber: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className="mt-1 w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs"
              />
            </label>
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
            <label className="block flex-1 text-xs">
              <span className="font-medium text-stone-600">
                Cell Label (use Enter for line breaks, e.g., bake / 350°F / 30 min)
              </span>
              <textarea
                rows={3}
                value={editingOp.label}
                onChange={(e) => setEditingOp({ ...editingOp, label: e.target.value })}
                className="mt-1 w-full rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-mono"
              />
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditingOp(null)}
                className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveEditingOp}
                className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                Apply Cell
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={handleSaveAll}
          className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save Diagram Changes'}
        </button>
      </div>
    </div>
  );
}
