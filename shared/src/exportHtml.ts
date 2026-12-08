import { computeDiagramGrid } from './diagram.js';
import type { Recipe, UnitDisplayMode } from './types.js';
import { formatIngredient } from './units.js';

export interface ExportHtmlOptions {
  embeddedImageDataUrl?: string | null;
  defaultUnitMode?: UnitDisplayMode;
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHeroSrc(src: string): string {
  const trimmed = (src || '').trim();
  if (!trimmed) return '';
  if (/^data:image\/(jpeg|png|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^\/uploads\/[A-Za-z0-9._-]+$/.test(trimmed) && !trimmed.includes('..')) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

export function generateStandaloneRecipeHtml(
  recipe: Recipe,
  options: ExportHtmlOptions = {}
): string {
  const unitMode = options.defaultUnitMode ?? 'dual';
  const grid = computeDiagramGrid(recipe.ingredients, recipe.diagram);
  const totalCols = 1 + Math.max(1, recipe.diagram.columnCount);
  const heroSrc = sanitizeHeroSrc(options.embeddedImageDataUrl || recipe.imageUrl || '');

  const prepHeaderRowsHtml = recipe.diagram.prepHeaders
    .map(
      (hdr) =>
        `<tr><th class="cfe-prep" colspan="${totalCols}">${escapeHtml(hdr)}</th></tr>`
    )
    .join('\n          ');

  const matrixRowsHtml = recipe.ingredients
    .map((ing, r) => {
      const formatted = formatIngredient(ing, 1, unitMode);
      const cellsHtml = (grid[r] || [])
        .map((cell) => {
          if (cell.kind === 'operation') {
            const lines = escapeHtml(cell.operation.label).replace(/\n/g, '<br/>');
            return `<td class="cfe-op" rowspan="${cell.rowSpan}" colspan="1">${lines}</td>`;
          }
          return `<td class="cfe-spacer" rowspan="${cell.rowSpan}" colspan="${cell.colSpan}"></td>`;
        })
        .join('');
      return `<tr><td class="cfe-ing" data-ing-idx="${r}">${escapeHtml(formatted.full)}</td>${cellsHtml}</tr>`;
    })
    .join('\n          ');

  const topIngredientsHtml = recipe.ingredients
    .map((ing, idx) => {
      const formatted = formatIngredient(ing, 1, unitMode);
      return `<li class="ing-item" data-idx="${idx}"><label><input type="checkbox" data-ing-check="${idx}" /> <span class="ing-text">${escapeHtml(formatted.full)}</span></label></li>`;
    })
    .join('\n          ');

  const sideIngredientsHtml = recipe.ingredients
    .map((ing, idx) => {
      const formatted = formatIngredient(ing, 1, unitMode);
      return `<li class="ing-item" data-idx="${idx}"><label><input type="checkbox" data-ing-check="${idx}" /> <span class="ing-text">${escapeHtml(formatted.full)}</span></label></li>`;
    })
    .join('\n          ');

  const stepsHtml = recipe.steps
    .map(
      (step) =>
        `<li class="step-item"><label class="step-check"><input type="checkbox" /> <span class="step-num">${escapeHtml(String(step.number))}.</span> <span>${escapeHtml(step.text)}</span></label></li>`
    )
    .join('\n        ');

  const serializedRecipe = JSON.stringify({
    servings: recipe.servings,
    ingredients: recipe.ingredients,
  }).replace(/</g, '\\u003c');

  const metaParts: string[] = [];
  if (recipe.servings) metaParts.push(`<span><strong>Servings:</strong> <span id="servings-display">${escapeHtml(String(recipe.servings))}</span></span>`);
  if (recipe.prepTimeMinutes) metaParts.push(`<span><strong>Prep:</strong> ${escapeHtml(String(recipe.prepTimeMinutes))} min</span>`);
  if (recipe.cookTimeMinutes) metaParts.push(`<span><strong>Cook:</strong> ${escapeHtml(String(recipe.cookTimeMinutes))} min</span>`);
  if (recipe.totalTimeMinutes) metaParts.push(`<span><strong>Total:</strong> ${escapeHtml(String(recipe.totalTimeMinutes))} min</span>`);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(recipe.title)}</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #faf8f5;
      --card: #ffffff;
      --text: #1c1917;
      --muted: #57534e;
      --border: #e7e5e4;
      --accent: #15803d;
      --cfe-green: #1f9d45;
      --cfe-halo: #fefce8;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.55;
      padding: 24px 16px 64px;
    }
    .page-shell {
      max-width: 1120px;
      margin: 0 auto;
      display: flex;
      align-items: flex-start;
      gap: 28px;
    }
    .side-panel {
      width: 290px;
      flex-shrink: 0;
      position: sticky;
      top: 20px;
      max-height: calc(100vh - 40px);
      overflow-y: auto;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 16px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.06);
      opacity: 0;
      pointer-events: none;
      transform: translateX(-10px);
      transition: opacity 0.2s ease, transform 0.2s ease;
    }
    .side-panel.visible {
      opacity: 1;
      pointer-events: auto;
      transform: translateX(0);
    }
    .main-col {
      flex: 1;
      min-width: 0;
      max-width: 820px;
    }
    .hero {
      width: 100%;
      max-height: 360px;
      object-fit: cover;
      border-radius: 18px;
      margin-bottom: 18px;
      border: 1px solid var(--border);
    }
    h1 {
      margin: 0 0 8px;
      font-size: clamp(26px, 4vw, 36px);
      line-height: 1.15;
    }
    .desc {
      margin: 0 0 14px;
      color: var(--muted);
      font-size: 16px;
    }
    .meta {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      font-size: 14px;
      color: var(--muted);
      margin-bottom: 20px;
    }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 20px;
      margin-bottom: 22px;
    }
    .card-header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      margin-bottom: 14px;
    }
    .card h2 {
      margin: 0;
      font-size: 19px;
    }
    .controls {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .btn-group {
      display: inline-flex;
      border: 1px solid var(--border);
      border-radius: 8px;
      overflow: hidden;
      background: #f5f5f4;
    }
    .btn-group button {
      border: none;
      background: transparent;
      padding: 4px 10px;
      font-size: 13px;
      cursor: pointer;
      color: var(--muted);
    }
    .btn-group button.active {
      background: var(--accent);
      color: #fff;
      font-weight: 600;
    }
    .ing-list {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      gap: 8px;
    }
    .ing-item label {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      cursor: pointer;
      font-size: 15px;
    }
    .ing-item.checked .ing-text {
      text-decoration: line-through;
      color: #a8a29e;
    }
    .cfe-halo {
      background: var(--cfe-halo);
      padding: 14px;
      border-radius: 12px;
      overflow-x: auto;
    }
    table.cfe-table {
      width: 100%;
      border-collapse: collapse;
      background: #ffffff;
      font-family: "Trebuchet MS", "Segoe UI", system-ui, sans-serif;
      font-size: 14px;
      color: #111827;
      border: 2px solid var(--cfe-green);
    }
    table.cfe-table th,
    table.cfe-table td {
      border: 1.5px solid var(--cfe-green);
      padding: 6px 10px;
      background: #ffffff;
      font-weight: 400;
    }
    table.cfe-table th.cfe-prep {
      text-align: center;
    }
    table.cfe-table td.cfe-ing {
      text-align: left;
      width: 46%;
    }
    table.cfe-table td.cfe-op {
      text-align: center;
      vertical-align: middle;
      white-space: normal;
      line-height: 1.3;
    }
    table.cfe-table td.cfe-spacer {
      background: #ffffff;
    }
    .steps-list {
      list-style: none;
      padding: 0;
      margin: 0;
      display: grid;
      gap: 12px;
    }
    .step-check {
      display: flex;
      gap: 10px;
      align-items: flex-start;
      cursor: pointer;
    }
    .step-num {
      font-weight: 700;
      color: var(--accent);
      min-width: 22px;
    }
    @media (max-width: 960px) {
      .side-panel { display: none; }
    }
    @media print {
      body { background: #fff; padding: 0; }
      .side-panel, .controls { display: none !important; }
      .card { border: none; padding: 8px 0; }
    }
  </style>
</head>
<body>
  <div class="page-shell">
    <aside id="side-panel" class="side-panel" aria-label="Pinned ingredients">
      <div class="card-header" style="margin-bottom:10px;">
        <h2 style="font-size:16px;">Ingredients</h2>
        <span id="side-scale-badge" style="font-size:12px;color:var(--muted);">1×</span>
      </div>
      <ul id="side-ing-list" class="ing-list">
        ${sideIngredientsHtml}
      </ul>
    </aside>

    <main class="main-col">
      ${heroSrc ? `<img class="hero" src="${escapeHtml(heroSrc)}" alt="${escapeHtml(recipe.title)}" />` : ''}
      <h1>${escapeHtml(recipe.title)}</h1>
      ${recipe.description ? `<p class="desc">${escapeHtml(recipe.description)}</p>` : ''}
      <div class="meta">${metaParts.join('')}</div>

      <section id="top-ingredients-card" class="card">
        <div class="card-header">
          <h2>Ingredients</h2>
          <div class="controls">
            <div class="btn-group" id="scale-buttons">
              <button type="button" data-scale="0.5">0.5×</button>
              <button type="button" data-scale="1" class="active">1×</button>
              <button type="button" data-scale="2">2×</button>
            </div>
            <div class="btn-group" id="unit-buttons">
              <button type="button" data-unit="dual" class="${unitMode === 'dual' ? 'active' : ''}">Dual</button>
              <button type="button" data-unit="us" class="${unitMode === 'us' ? 'active' : ''}">US</button>
              <button type="button" data-unit="metric" class="${unitMode === 'metric' ? 'active' : ''}">Metric</button>
            </div>
          </div>
        </div>
        <ul id="top-ing-list" class="ing-list">
          ${topIngredientsHtml}
        </ul>
      </section>

      <section class="card">
        <div class="card-header">
          <h2>Recipe Summary Diagram</h2>
        </div>
        <div class="cfe-halo">
          <table class="cfe-table">
            <thead>
              ${prepHeaderRowsHtml}
            </thead>
            <tbody>
              ${matrixRowsHtml}
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <h2>Instructions</h2>
        </div>
        <ol class="steps-list">
          ${stepsHtml}
        </ol>
      </section>

      ${recipe.notes ? `<section class="card"><h2>Notes</h2><p>${escapeHtml(recipe.notes)}</p></section>` : ''}
    </main>
  </div>

  <script>
    (function () {
      const data = ${serializedRecipe};
      let scale = 1;
      let unitMode = ${JSON.stringify(unitMode)};
      const checked = new Set();

      const topCard = document.getElementById('top-ingredients-card');
      const sidePanel = document.getElementById('side-panel');
      if (topCard && sidePanel && 'IntersectionObserver' in window) {
        const obs = new IntersectionObserver((entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting && entry.boundingClientRect.top < 0) {
              sidePanel.classList.add('visible');
            } else {
              sidePanel.classList.remove('visible');
            }
          });
        }, { threshold: 0.05 });
        obs.observe(topCard);
      }

      function fmtFrac(v) {
        const fracs = [[1/8,'1/8'],[1/4,'1/4'],[1/3,'1/3'],[3/8,'3/8'],[1/2,'1/2'],[5/8,'5/8'],[2/3,'2/3'],[3/4,'3/4'],[7/8,'7/8']];
        const w = Math.floor(v + 1e-6);
        const r = v - w;
        if (r < 0.03) return String(w);
        if (r > 0.97) return String(w + 1);
        for (const [fv, fs] of fracs) {
          if (Math.abs(r - fv) <= 0.03) return w > 0 ? w + ' ' + fs : fs;
        }
        return String(Math.round(v * 100) / 100);
      }
      function fmtDec(v) {
        if (v >= 100) return String(Math.round(v));
        if (v >= 10) return String(Math.round(v * 2) / 2);
        return String(Math.round(v * 10) / 10);
      }
      function fmtIng(ing) {
        const us = ing.usQty != null
          ? (Math.abs(scale - 1) < 1e-6 && ing.usText ? ing.usText : fmtFrac(ing.usQty * scale) + (ing.usUnit ? ' ' + ing.usUnit : ''))
          : (ing.usText || '');
        const metric = ing.metricQty != null
          ? (Math.abs(scale - 1) < 1e-6 && ing.metricText ? ing.metricText : fmtDec(ing.metricQty * scale) + (ing.metricUnit ? ' ' + ing.metricUnit : ''))
          : (ing.metricText || '');
        const name = [ing.name, ing.prepNote].filter(Boolean).join(', ');
        if (!us && !metric) return ing.rawText || name;
        if (unitMode === 'us') return ((us || metric) + ' ' + name).trim();
        if (unitMode === 'metric') return ((metric || us) + ' ' + name).trim();
        if (us && metric) return (us + ' (' + metric + ') ' + name).trim();
        return ((us || metric) + ' ' + name).trim();
      }

      function renderAll() {
        const sd = document.getElementById('servings-display');
        if (sd) sd.textContent = String(Math.round(data.servings * scale * 10) / 10);
        const sb = document.getElementById('side-scale-badge');
        if (sb) sb.textContent = scale + '×';
        data.ingredients.forEach((ing, idx) => {
          const text = fmtIng(ing);
          document.querySelectorAll('[data-idx="' + idx + '"] .ing-text').forEach((el) => { el.textContent = text; });
          document.querySelectorAll('td[data-ing-idx="' + idx + '"]').forEach((el) => { el.textContent = text; });
          const isChecked = checked.has(idx);
          document.querySelectorAll('[data-idx="' + idx + '"]').forEach((el) => {
            el.classList.toggle('checked', isChecked);
          });
          document.querySelectorAll('[data-ing-check="' + idx + '"]').forEach((cb) => {
            cb.checked = isChecked;
          });
        });
      }

      document.addEventListener('change', (e) => {
        const t = e.target;
        if (t && t.matches('[data-ing-check]')) {
          const idx = Number(t.getAttribute('data-ing-check'));
          if (t.checked) checked.add(idx);
          else checked.delete(idx);
          renderAll();
        }
      });

      document.querySelectorAll('#scale-buttons button').forEach((btn) => {
        btn.addEventListener('click', () => {
          scale = Number(btn.getAttribute('data-scale')) || 1;
          document.querySelectorAll('#scale-buttons button').forEach((b) => b.classList.toggle('active', b === btn));
          renderAll();
        });
      });

      document.querySelectorAll('#unit-buttons button').forEach((btn) => {
        btn.addEventListener('click', () => {
          unitMode = btn.getAttribute('data-unit') || 'dual';
          document.querySelectorAll('#unit-buttons button').forEach((b) => b.classList.toggle('active', b === btn));
          renderAll();
        });
      });
    })();
  </script>
</body>
</html>`;
}
