import { useState } from 'react';
import { Plus, Trash2, Upload, Wand2, X } from 'lucide-react';
import {
  estimateMetricFromUs,
  estimateUsFromMetric,
  parseDurationMinutes,
  synthesizeDiagramFromSteps,
  type Ingredient,
  type Recipe,
  type RecipeStep,
} from '@recipes/shared';
import { api } from '../api/client.ts';

interface RecipeEditorModalProps {
  initialRecipe?: Recipe | null;
  onClose: () => void;
  onSaved: (recipe: Recipe) => void;
}

function emptyIngredient(idx: number): Ingredient {
  return {
    id: `ing-${Date.now()}-${idx}`,
    name: '',
    usQty: null,
    usUnit: '',
    metricQty: null,
    metricUnit: '',
    prepNote: '',
  };
}

function emptyStep(num: number): RecipeStep {
  return {
    id: `step-${Date.now()}-${num}`,
    number: num,
    text: '',
    durationMinutes: null,
    temperature: null,
  };
}

export function RecipeEditorModal({
  initialRecipe,
  onClose,
  onSaved,
}: RecipeEditorModalProps) {
  const isEditing = Boolean(initialRecipe);

  const [title, setTitle] = useState(initialRecipe?.title || '');
  const [description, setDescription] = useState(initialRecipe?.description || '');
  const [servings, setServings] = useState(initialRecipe?.servings || 4);
  const [yieldText, setYieldText] = useState(initialRecipe?.yieldText || '');
  const [prepTimeMinutes, setPrepTimeMinutes] = useState<string>(
    initialRecipe?.prepTimeMinutes != null ? String(initialRecipe.prepTimeMinutes) : ''
  );
  const [cookTimeMinutes, setCookTimeMinutes] = useState<string>(
    initialRecipe?.cookTimeMinutes != null ? String(initialRecipe.cookTimeMinutes) : ''
  );
  const [sourceUrl, setSourceUrl] = useState(initialRecipe?.sourceUrl || '');
  const [sourceAuthor, setSourceAuthor] = useState(initialRecipe?.sourceAuthor || '');
  const [imageUrl, setImageUrl] = useState(initialRecipe?.imageUrl || '');
  const [tagsInput, setTagsInput] = useState((initialRecipe?.tags || []).join(', '));
  const [notes, setNotes] = useState(initialRecipe?.notes || '');
  const [ingredients, setIngredients] = useState<Ingredient[]>(() =>
    initialRecipe?.ingredients?.length
      ? initialRecipe.ingredients
      : [emptyIngredient(1), emptyIngredient(2)]
  );
  const [steps, setSteps] = useState<RecipeStep[]>(() =>
    initialRecipe?.steps?.length ? initialRecipe.steps : [emptyStep(1), emptyStep(2)]
  );
  const [uploadingImg, setUploadingImg] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingImg(true);
    try {
      const res = await api.uploadImage(file);
      setImageUrl(res.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setUploadingImg(false);
    }
  };

  const updateIng = (idx: number, patch: Partial<Ingredient>) => {
    setIngredients((prev) => prev.map((ing, i) => (i === idx ? { ...ing, ...patch } : ing)));
  };

  const autoConvertIng = (idx: number) => {
    const ing = ingredients[idx];
    if (!ing) return;
    if (ing.usQty != null && ing.usUnit && ing.metricQty == null) {
      const est = estimateMetricFromUs(ing.usQty, ing.usUnit, ing.name);
      if (est) updateIng(idx, { metricQty: est.qty, metricUnit: est.unit });
    } else if (ing.metricQty != null && ing.metricUnit && ing.usQty == null) {
      const est = estimateUsFromMetric(ing.metricQty, ing.metricUnit, ing.name);
      if (est) updateIng(idx, { usQty: est.qty, usUnit: est.unit });
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Recipe title is required.');
      return;
    }

    const cleanIngs = ingredients
      .filter((i) => i.name.trim().length > 0)
      .map((i) => ({
        ...i,
        name: i.name.trim(),
        usUnit: i.usUnit?.trim() || null,
        metricUnit: i.metricUnit?.trim() || null,
        prepNote: i.prepNote?.trim() || null,
      }));

    const cleanSteps = steps
      .filter((s) => s.text.trim().length > 0)
      .map((s, idx) => ({
        ...s,
        number: idx + 1,
        text: s.text.trim(),
        durationMinutes: s.durationMinutes ?? parseDurationMinutes(s.text),
      }));

    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const prepNum = prepTimeMinutes.trim() ? Number(prepTimeMinutes) : null;
    const cookNum = cookTimeMinutes.trim() ? Number(cookTimeMinutes) : null;
    const totalNum =
      prepNum != null || cookNum != null ? (prepNum || 0) + (cookNum || 0) : null;

    const diagram =
      initialRecipe?.diagram &&
      initialRecipe.diagram.operations.length > 0 &&
      cleanIngs.length === initialRecipe.ingredients.length
        ? initialRecipe.diagram
        : synthesizeDiagramFromSteps(
            cleanIngs,
            cleanSteps,
            initialRecipe?.diagram?.prepHeaders || []
          );

    setSaving(true);
    setError(null);
    try {
      const payload: Partial<Recipe> = {
        title: title.trim(),
        description: description.trim() || null,
        servings: Math.max(1, Number(servings) || 4),
        yieldText: yieldText.trim() || null,
        prepTimeMinutes: prepNum,
        cookTimeMinutes: cookNum,
        totalTimeMinutes: totalNum,
        sourceType: initialRecipe?.sourceType || 'manual',
        sourceUrl: sourceUrl.trim() || null,
        sourceAuthor: sourceAuthor.trim() || null,
        imageUrl: imageUrl.trim() || null,
        tags,
        ingredients: cleanIngs,
        steps: cleanSteps,
        diagram,
        notes: notes.trim() || null,
      };

      const saved = isEditing
        ? await api.updateRecipe(initialRecipe!.id, payload)
        : await api.createRecipe(payload);
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
          <h2 className="text-lg font-bold text-stone-900">
            {isEditing ? 'Edit Recipe' : 'Create Recipe Manually'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 space-y-5 overflow-y-auto p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-xs sm:col-span-2">
              <span className="font-semibold text-stone-700">Title *</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Classic Espresso Fudge Brownies"
                className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </label>

            <label className="block text-xs sm:col-span-2">
              <span className="font-semibold text-stone-700">Description</span>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="block text-xs">
                <span className="font-semibold text-stone-700">Servings</span>
                <input
                  type="number"
                  min={1}
                  value={servings}
                  onChange={(e) => setServings(Number(e.target.value) || 1)}
                  className="mt-1 w-full rounded-xl border border-stone-200 px-2.5 py-2 text-xs"
                />
              </label>
              <label className="block text-xs">
                <span className="font-semibold text-stone-700">Prep (min)</span>
                <input
                  type="number"
                  min={0}
                  value={prepTimeMinutes}
                  onChange={(e) => setPrepTimeMinutes(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-200 px-2.5 py-2 text-xs"
                />
              </label>
              <label className="block text-xs">
                <span className="font-semibold text-stone-700">Cook (min)</span>
                <input
                  type="number"
                  min={0}
                  value={cookTimeMinutes}
                  onChange={(e) => setCookTimeMinutes(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-200 px-2.5 py-2 text-xs"
                />
              </label>
            </div>

            <label className="block text-xs">
              <span className="font-semibold text-stone-700">Yield Note (optional)</span>
              <input
                type="text"
                value={yieldText}
                onChange={(e) => setYieldText(e.target.value)}
                placeholder="e.g., 16 squares (8×8-in pan)"
                className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs"
              />
            </label>

            <label className="block text-xs">
              <span className="font-semibold text-stone-700">Tags (comma-separated)</span>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="Dessert, Baking, Chocolate"
                className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs"
              />
            </label>

            <div className="block text-xs">
              <span className="font-semibold text-stone-700">Recipe Photo</span>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="text"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="/uploads/... or https://..."
                  className="flex-1 rounded-xl border border-stone-200 px-3 py-2 text-xs"
                />
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-100">
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingImg ? '...' : 'Upload'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handlePhotoUpload(e.target.files?.[0])}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <label className="block text-xs">
              <span className="font-semibold text-stone-700">Source URL</span>
              <input
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs"
              />
            </label>

            <label className="block text-xs">
              <span className="font-semibold text-stone-700">Author / Channel</span>
              <input
                type="text"
                value={sourceAuthor}
                onChange={(e) => setSourceAuthor(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs"
              />
            </label>
          </div>

          {/* Ingredients */}
          <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-stone-800">
                  Ingredients (Dual US &amp; Metric)
                </div>
                <div className="text-[11px] text-stone-500">
                  Click the wand icon to estimate metric from US (or vice-versa).
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setIngredients((prev) => [...prev, emptyIngredient(prev.length + 1)])
                }
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <Plus className="h-3.5 w-3.5" /> Add Ingredient
              </button>
            </div>

            <div className="space-y-2">
              {ingredients.map((ing, idx) => (
                <div
                  key={ing.id}
                  className="grid grid-cols-12 items-center gap-1.5 rounded-lg bg-white p-2 shadow-2xs"
                >
                  <input
                    type="number"
                    step="any"
                    value={ing.usQty ?? ''}
                    onChange={(e) =>
                      updateIng(idx, { usQty: e.target.value ? Number(e.target.value) : null })
                    }
                    placeholder="US Qty"
                    className="col-span-2 rounded border border-stone-200 px-2 py-1 text-xs"
                  />
                  <input
                    type="text"
                    value={ing.usUnit ?? ''}
                    onChange={(e) => updateIng(idx, { usUnit: e.target.value })}
                    placeholder="cup/oz"
                    className="col-span-2 rounded border border-stone-200 px-2 py-1 text-xs"
                  />
                  <input
                    type="number"
                    step="any"
                    value={ing.metricQty ?? ''}
                    onChange={(e) =>
                      updateIng(idx, {
                        metricQty: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    placeholder="Metric"
                    className="col-span-2 rounded border border-stone-200 px-2 py-1 text-xs"
                  />
                  <input
                    type="text"
                    value={ing.metricUnit ?? ''}
                    onChange={(e) => updateIng(idx, { metricUnit: e.target.value })}
                    placeholder="g/mL"
                    className="col-span-1 rounded border border-stone-200 px-1.5 py-1 text-xs"
                  />
                  <input
                    type="text"
                    value={ing.name}
                    onChange={(e) => updateIng(idx, { name: e.target.value })}
                    placeholder="Ingredient name (e.g., unsalted butter)"
                    className="col-span-4 rounded border border-stone-200 px-2 py-1 text-xs"
                  />
                  <div className="col-span-1 flex items-center justify-end gap-0.5">
                    <button
                      type="button"
                      onClick={() => autoConvertIng(idx)}
                      title="Estimate missing US/Metric unit"
                      className="rounded p-1 text-emerald-700 hover:bg-emerald-50"
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setIngredients((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="rounded p-1 text-stone-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Steps */}
          <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-stone-800">Instructions</div>
              <button
                type="button"
                onClick={() => setSteps((prev) => [...prev, emptyStep(prev.length + 1)])}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <Plus className="h-3.5 w-3.5" /> Add Step
              </button>
            </div>
            <div className="space-y-2">
              {steps.map((step, idx) => (
                <div key={step.id} className="flex items-start gap-2">
                  <span className="mt-2 w-5 text-center text-xs font-bold text-emerald-700">
                    {idx + 1}.
                  </span>
                  <textarea
                    rows={2}
                    value={step.text}
                    onChange={(e) =>
                      setSteps((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, text: e.target.value } : s))
                      )
                    }
                    placeholder="Describe this step..."
                    className="flex-1 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                    className="mt-1 rounded p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <label className="block text-xs">
            <span className="font-semibold text-stone-700">Notes</span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-sm"
            />
          </label>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-stone-100 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Recipe'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
