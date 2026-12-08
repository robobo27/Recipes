import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import {
  generateStandaloneRecipeHtml,
  normalizeRecipeDiagram,
  synthesizeDiagramFromSteps,
  type AIProviderId,
  type Recipe,
  type RecipeStep,
} from '@recipes/shared';
import {
  UPLOADS_DIR,
  createRecipe,
  deleteRecipe,
  getRecipe,
  getSettings,
  listRecipes,
  toggleRecipeFavorite,
  updateRecipe,
} from '../db.js';
import { buildRecipeFromExtractedData, runRecipeAI } from '../extractors/aiProviders.js';
import { sanitizeHttpUrl, sanitizeImageUrl } from '../security.js';

function toOptionalNumber(v: unknown, min = 0): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n >= min ? n : null;
}

function toPositiveNumber(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function sanitizeSteps(rawSteps: unknown): RecipeStep[] {
  if (!Array.isArray(rawSteps)) return [];
  return rawSteps
    .map((item, idx): RecipeStep | null => {
      if (!item || typeof item !== 'object') return null;
      const s = item as Partial<RecipeStep>;
      const text = typeof s.text === 'string' ? s.text.trim() : '';
      if (!text) return null;
      const num = toPositiveNumber(s.number, idx + 1);
      return {
        id: typeof s.id === 'string' && s.id.trim() ? s.id.trim() : `step-${idx + 1}`,
        number: Math.max(1, Math.round(num)),
        text,
        durationMinutes: toOptionalNumber(s.durationMinutes, 0),
        temperature: typeof s.temperature === 'string' && s.temperature.trim() ? s.temperature.trim() : null,
      };
    })
    .filter((x): x is RecipeStep => x !== null);
}

export const recipesRouter = Router();

recipesRouter.get('/', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const tag = typeof req.query.tag === 'string' ? req.query.tag : undefined;
  res.json(listRecipes(q, tag));
});

recipesRouter.get('/:id', (req, res) => {
  const recipe = getRecipe(req.params.id);
  if (!recipe) {
    res.status(404).json({ error: 'Recipe not found' });
    return;
  }
  res.json(recipe);
});

recipesRouter.post('/', (req, res) => {
  const body = req.body as Partial<Recipe>;
  if (!body || typeof body.title !== 'string' || !body.title.trim()) {
    res.status(400).json({ error: 'Recipe title is required' });
    return;
  }

  const now = new Date().toISOString();
  const ingredients = Array.isArray(body.ingredients) ? body.ingredients : [];
  const steps = sanitizeSteps(body.steps);
  const diagram =
    body.diagram && Array.isArray(body.diagram.operations) && body.diagram.operations.length > 0
      ? normalizeRecipeDiagram(body.diagram, ingredients.length)
      : synthesizeDiagramFromSteps(ingredients, steps, body.diagram?.prepHeaders || []);

  const created = createRecipe({
    id: typeof body.id === 'string' && body.id.trim() ? body.id.trim() : crypto.randomUUID(),
    title: body.title.trim(),
    description: typeof body.description === 'string' ? body.description.trim() || null : null,
    servings: toPositiveNumber(body.servings, 4),
    yieldText: typeof body.yieldText === 'string' ? body.yieldText.trim() || null : null,
    prepTimeMinutes: toOptionalNumber(body.prepTimeMinutes, 0),
    cookTimeMinutes: toOptionalNumber(body.cookTimeMinutes, 0),
    totalTimeMinutes: toOptionalNumber(body.totalTimeMinutes, 0),
    sourceType: body.sourceType || 'manual',
    sourceUrl: sanitizeHttpUrl(body.sourceUrl),
    sourceAuthor: typeof body.sourceAuthor === 'string' ? body.sourceAuthor.trim() || null : null,
    imageUrl: sanitizeImageUrl(body.imageUrl),
    tags: Array.isArray(body.tags) ? body.tags.map(String).map((t) => t.trim()).filter(Boolean) : [],
    ingredients,
    steps,
    diagram,
    notes: typeof body.notes === 'string' ? body.notes.trim() || null : null,
    createdAt: now,
    updatedAt: now,
  });

  res.status(201).json(created);
});

recipesRouter.put('/:id', (req, res) => {
  const existing = getRecipe(req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Recipe not found' });
    return;
  }

  const body = (req.body || {}) as Partial<Recipe>;
  const nextTitle =
    body.title !== undefined
      ? typeof body.title === 'string'
        ? body.title.trim()
        : ''
      : existing.title;
  if (!nextTitle) {
    res.status(400).json({ error: 'Recipe title is required' });
    return;
  }

  const ingredients = Array.isArray(body.ingredients) ? body.ingredients : existing.ingredients;
  const steps = body.steps !== undefined ? sanitizeSteps(body.steps) : existing.steps;
  const diagram = body.diagram
    ? normalizeRecipeDiagram(body.diagram, ingredients.length)
    : existing.diagram;

  const updated = updateRecipe(req.params.id, {
    ...existing,
    ...body,
    id: existing.id,
    title: nextTitle,
    description:
      body.description !== undefined
        ? typeof body.description === 'string'
          ? body.description.trim() || null
          : null
        : existing.description,
    servings: body.servings !== undefined ? toPositiveNumber(body.servings, existing.servings) : existing.servings,
    yieldText:
      body.yieldText !== undefined
        ? typeof body.yieldText === 'string'
          ? body.yieldText.trim() || null
          : null
        : existing.yieldText,
    prepTimeMinutes:
      body.prepTimeMinutes !== undefined
        ? toOptionalNumber(body.prepTimeMinutes, 0)
        : existing.prepTimeMinutes,
    cookTimeMinutes:
      body.cookTimeMinutes !== undefined
        ? toOptionalNumber(body.cookTimeMinutes, 0)
        : existing.cookTimeMinutes,
    totalTimeMinutes:
      body.totalTimeMinutes !== undefined
        ? toOptionalNumber(body.totalTimeMinutes, 0)
        : existing.totalTimeMinutes,
    sourceUrl: body.sourceUrl !== undefined ? sanitizeHttpUrl(body.sourceUrl) : existing.sourceUrl,
    sourceAuthor:
      body.sourceAuthor !== undefined
        ? typeof body.sourceAuthor === 'string'
          ? body.sourceAuthor.trim() || null
          : null
        : existing.sourceAuthor,
    imageUrl: body.imageUrl !== undefined ? sanitizeImageUrl(body.imageUrl) : existing.imageUrl,
    tags:
      body.tags !== undefined
        ? Array.isArray(body.tags)
          ? body.tags.map(String).map((t) => t.trim()).filter(Boolean)
          : existing.tags
        : existing.tags,
    notes:
      body.notes !== undefined
        ? typeof body.notes === 'string'
          ? body.notes.trim() || null
          : null
        : existing.notes,
    ingredients,
    steps,
    diagram,
  });

  if (!updated) {
    res.status(404).json({ error: 'Recipe not found' });
    return;
  }
  res.json(updated);
});

recipesRouter.patch('/:id/favorite', (req, res) => {
  const explicit =
    typeof req.body?.isFavorite === 'boolean' ? (req.body.isFavorite as boolean) : undefined;
  const updated = toggleRecipeFavorite(req.params.id, explicit);
  if (!updated) {
    res.status(404).json({ error: 'Recipe not found' });
    return;
  }
  res.json(updated);
});

recipesRouter.delete('/:id', (req, res) => {
  const ok = deleteRecipe(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Recipe not found' });
    return;
  }
  res.json({ deleted: true });
});

recipesRouter.get('/:id/export/html', async (req, res) => {
  const recipe = getRecipe(req.params.id);
  if (!recipe) {
    res.status(404).json({ error: 'Recipe not found' });
    return;
  }

  let embeddedImageDataUrl: string | null = null;
  if (recipe.imageUrl && recipe.imageUrl.startsWith('/uploads/')) {
    const filename = path.basename(recipe.imageUrl);
    const fullPath = path.join(UPLOADS_DIR, filename);
    try {
      const buf = await fs.readFile(fullPath);
      const ext = path.extname(filename).toLowerCase();
      const mime =
        ext === '.png'
          ? 'image/png'
          : ext === '.webp'
            ? 'image/webp'
            : ext === '.gif'
              ? 'image/gif'
              : 'image/jpeg';
      embeddedImageDataUrl = `data:${mime};base64,${buf.toString('base64')}`;
    } catch {
      // Fallback to URL if file missing
    }
  }

  const html = generateStandaloneRecipeHtml(recipe, { embeddedImageDataUrl });
  const slug =
    recipe.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'recipe';

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${slug}.html"`);
  res.send(html);
});

recipesRouter.post('/:id/rebuild-diagram', async (req, res) => {
  const recipe = getRecipe(req.params.id);
  if (!recipe) {
    res.status(404).json({ error: 'Recipe not found' });
    return;
  }

  const mode = typeof req.query.mode === 'string' ? req.query.mode : 'ai';
  if (mode === 'deterministic') {
    const diagram = synthesizeDiagramFromSteps(
      recipe.ingredients,
      recipe.steps,
      recipe.diagram.prepHeaders
    );
    const saved = updateRecipe(recipe.id, { ...recipe, diagram });
    res.json(saved);
    return;
  }

  try {
    const settings = getSettings();
    const provider = ((req.body?.provider as AIProviderId | undefined) ||
      settings.defaultProvider) as AIProviderId;

    const contextText = `Existing Recipe Title: ${recipe.title}
Servings: ${recipe.servings}
Ingredients:
${recipe.ingredients.map((i) => `- ${i.usQty ?? ''} ${i.usUnit ?? ''} (${i.metricQty ?? ''} ${i.metricUnit ?? ''}) ${i.name} ${i.prepNote ?? ''}`).join('\n')}

Steps:
${recipe.steps.map((s) => `${s.number}. ${s.text}`).join('\n')}

Please preserve all ingredients (adding dual US/metric measurements if missing), order them so ingredients combined together are adjacent, and generate an accurate Cooking-for-Engineers Recipe Summary Diagram.`;

    const { data: extracted, usage } = await runRecipeAI(
      provider,
      { promptContext: contextText },
      settings
    );
    const rebuilt = buildRecipeFromExtractedData(extracted, {
      sourceType: recipe.sourceType,
      sourceUrl: recipe.sourceUrl,
      sourceAuthor: recipe.sourceAuthor,
      imageUrl: recipe.imageUrl,
      aiUsage: usage,
    });

    const saved = updateRecipe(recipe.id, {
      ...recipe,
      ingredients: rebuilt.ingredients.length > 0 ? rebuilt.ingredients : recipe.ingredients,
      steps: rebuilt.steps.length > 0 ? rebuilt.steps : recipe.steps,
      diagram: rebuilt.diagram,
      aiUsage: usage,
    });
    res.json(saved);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});
