import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChefHat,
  Clock,
  Download,
  ExternalLink,
  FileCode,
  Flame,
  ListChecks,
  Minus,
  Pencil,
  Pin,
  Plus,
  Printer,
  RotateCcw,
  Sparkles,
  Star,
  Timer,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  extractTimerChips,
  formatIngredient,
  type Ingredient,
  type Recipe,
  type RecipeDiagram as RecipeDiagramType,
  type UnitDisplayMode,
} from '@recipes/shared';
import { DiagramEditor } from './DiagramEditor.tsx';
import { RecipeDiagram, exportDiagramToPng } from './RecipeDiagram.tsx';

interface ActiveTimer {
  id: string;
  label: string;
  remainingSeconds: number;
  totalSeconds: number;
  running: boolean;
  done: boolean;
}

interface RecipeDetailProps {
  recipe: Recipe;
  onBack: () => void;
  onEditRecipe: () => void;
  onSaveDiagram: (ingredients: Ingredient[], diagram: RecipeDiagramType) => Promise<void>;
  onRebuildDiagramAi: () => Promise<void>;
  onToggleFavorite?: () => void;
  onShowUsage?: () => void;
  onDelete: () => void;
}

function playTimerChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.14 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.14);
      osc.stop(ctx.currentTime + idx * 0.14 + 0.5);
    });
  } catch {
    // Ignore audio errors when autoplay restricted
  }
}

function formatCountdown(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function isSafeHttpUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function RecipeDetail({
  recipe,
  onBack,
  onEditRecipe,
  onSaveDiagram,
  onRebuildDiagramAi,
  onToggleFavorite,
  onShowUsage,
  onDelete,
}: RecipeDetailProps) {
  const [scale, setScale] = useState(1);
  const [unitMode, setUnitMode] = useState<UnitDisplayMode>('dual');
  const [checkedIngredients, setCheckedIngredients] = useState<Set<number>>(() => new Set());
  const [checkedSteps, setCheckedSteps] = useState<Set<number>>(() => new Set());
  const [editingDiagram, setEditingDiagram] = useState(false);
  const [cookMode, setCookMode] = useState(false);
  const [wakeLockStatus, setWakeLockStatus] = useState<string>('');
  const [scrolledPastTopIngs, setScrolledPastTopIngs] = useState(false);
  const [pinSidePanel, setPinSidePanel] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [highlightedStep, setHighlightedStep] = useState<number | null>(null);
  const [timers, setTimers] = useState<ActiveTimer[]>([]);

  const topIngredientsRef = useRef<HTMLElement | null>(null);
  const stepRefs = useRef<Map<number, HTMLLIElement>>(new Map());
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  // Reset per-recipe state when switching recipes
  useEffect(() => {
    setScale(1);
    setCheckedIngredients(new Set());
    setCheckedSteps(new Set());
    setEditingDiagram(false);
    setHighlightedStep(null);
  }, [recipe.id]);

  // Observe top ingredient list so sticky side panel engages as soon as top list scrolls off-screen
  useEffect(() => {
    const el = topIngredientsRef.current;
    if (!el) return;

    const updateFromRect = () => {
      const rect = el.getBoundingClientRect();
      setScrolledPastTopIngs(rect.bottom < 84);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setScrolledPastTopIngs(!entry.isIntersecting && entry.boundingClientRect.top < 84);
      },
      { rootMargin: '-76px 0px 0px 0px', threshold: 0.05 }
    );
    observer.observe(el);
    window.addEventListener('scroll', updateFromRect, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', updateFromRect);
    };
  }, [recipe.id]);

  // Screen Wake Lock for Cook Mode
  useEffect(() => {
    let cancelled = false;
    async function syncWakeLock() {
      if (cookMode) {
        try {
          const nav = navigator as Navigator & {
            wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
          };
          if (nav.wakeLock) {
            const lock = await nav.wakeLock.request('screen');
            if (cancelled) {
              await lock.release();
            } else {
              wakeLockRef.current = lock;
              setWakeLockStatus('Screen awake');
            }
          } else {
            setWakeLockStatus('Cook mode active');
          }
        } catch {
          setWakeLockStatus('Cook mode active');
        }
      } else {
        if (wakeLockRef.current) {
          await wakeLockRef.current.release().catch(() => {});
          wakeLockRef.current = null;
        }
        setWakeLockStatus('');
      }
    }
    void syncWakeLock();
    return () => {
      cancelled = true;
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [cookMode]);

  // Countdown timers tick
  useEffect(() => {
    const hasRunning = timers.some((t) => t.running && t.remainingSeconds > 0);
    if (!hasRunning) return;
    const id = window.setInterval(() => {
      setTimers((prev) =>
        prev.map((t) => {
          if (!t.running || t.remainingSeconds <= 0) return t;
          const next = t.remainingSeconds - 1;
          if (next === 0) {
            playTimerChime();
            return { ...t, remainingSeconds: 0, running: false, done: true };
          }
          return { ...t, remainingSeconds: next };
        })
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, [timers]);

  const toggleIngredient = (idx: number) => {
    setCheckedIngredients((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const toggleStep = (stepNumber: number) => {
    setCheckedSteps((prev) => {
      const next = new Set(prev);
      if (next.has(stepNumber)) next.delete(stepNumber);
      else next.add(stepNumber);
      return next;
    });
  };

  const startTimer = (label: string, seconds: number) => {
    setTimers((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label,
        remainingSeconds: seconds,
        totalSeconds: seconds,
        running: true,
        done: false,
      },
    ]);
  };

  const jumpToStep = (stepNumber: number) => {
    setHighlightedStep(stepNumber);
    const node = stepRefs.current.get(stepNumber);
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    window.setTimeout(() => {
      setHighlightedStep((cur) => (cur === stepNumber ? null : cur));
    }, 2400);
  };

  const scaledServings = useMemo(() => {
    const val = recipe.servings * scale;
    return Number.isInteger(val) ? String(val) : val.toFixed(1).replace(/\.0$/, '');
  }, [recipe.servings, scale]);

  const sideVisible = scrolledPastTopIngs || pinSidePanel;

  const renderIngredientControls = (compact = false) => (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex items-center rounded-lg border border-stone-200 bg-stone-50 p-0.5 text-xs">
        {[0.5, 1, 2].map((mult) => (
          <button
            key={mult}
            type="button"
            onClick={() => setScale(mult)}
            className={`rounded-md px-2 py-1 font-medium transition ${
              Math.abs(scale - mult) < 1e-6
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            {mult}×
          </button>
        ))}
        {!compact && (
          <>
            <button
              type="button"
              onClick={() => setScale((s) => Math.max(0.25, Math.round((s - 0.25) * 4) / 4))}
              className="px-1.5 py-1 text-stone-500 hover:text-stone-900"
              title="Decrease scale"
            >
              <Minus className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => setScale((s) => Math.min(10, Math.round((s + 0.25) * 4) / 4))}
              className="px-1.5 py-1 text-stone-500 hover:text-stone-900"
              title="Increase scale"
            >
              <Plus className="h-3 w-3" />
            </button>
          </>
        )}
      </div>

      <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-0.5 text-xs">
        {(['dual', 'us', 'metric'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => setUnitMode(mode)}
            className={`rounded-md px-2 py-1 font-medium capitalize transition ${
              unitMode === mode
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            {mode === 'us' ? 'US' : mode === 'metric' ? 'Metric' : 'Dual'}
          </button>
        ))}
      </div>
    </div>
  );

  const renderIngredientItems = (compact = false) => (
    <ul className={compact ? 'space-y-2' : 'grid grid-cols-1 gap-2 sm:grid-cols-2'}>
      {recipe.ingredients.map((ing, idx) => {
        const checked = checkedIngredients.has(idx);
        const formatted = formatIngredient(ing, scale, unitMode);
        return (
          <li key={ing.id || idx}>
            <label
              className={`flex cursor-pointer items-start gap-2.5 rounded-xl px-2.5 py-1.5 transition hover:bg-stone-50 ${
                checked ? 'text-stone-400 line-through' : 'text-stone-800'
              } ${cookMode ? 'text-base' : 'text-sm'}`}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggleIngredient(idx)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-stone-300 text-emerald-700 accent-emerald-700"
              />
              <span className="leading-snug">{formatted.full}</span>
            </label>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      {/* Top Toolbar */}
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 shadow-xs hover:bg-stone-50 sm:text-sm"
        >
          <ArrowLeft className="h-4 w-4" /> All Recipes
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {onToggleFavorite && (
            <button
              type="button"
              onClick={onToggleFavorite}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold shadow-xs transition sm:text-sm ${
                recipe.isFavorite
                  ? 'border-amber-400 bg-amber-50 text-amber-900'
                  : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
              }`}
              title={recipe.isFavorite ? 'Remove favorite' : 'Favorite recipe'}
            >
              <Star
                className={`h-4 w-4 ${recipe.isFavorite ? 'fill-amber-400 text-amber-500' : ''}`}
              />
              <span className="hidden sm:inline">
                {recipe.isFavorite ? 'Favorited' : 'Favorite'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setCookMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold shadow-xs transition sm:text-sm ${
              cookMode
                ? 'border-amber-500 bg-amber-50 text-amber-900'
                : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
            }`}
          >
            <Flame className="h-4 w-4" />
            <span>{wakeLockStatus || 'Cook Mode'}</span>
          </button>

          <button
            type="button"
            onClick={onEditRecipe}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 shadow-xs hover:bg-stone-50 sm:text-sm"
          >
            <Pencil className="h-4 w-4" /> Edit
          </button>

          <a
            href={`/api/recipes/${encodeURIComponent(recipe.id)}/export/html`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 shadow-xs hover:bg-stone-50 sm:text-sm"
          >
            <FileCode className="h-4 w-4" /> Export HTML
          </a>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 shadow-xs hover:bg-stone-50 sm:text-sm"
          >
            <Printer className="h-4 w-4" /> Print
          </button>

          <button
            type="button"
            onClick={onDelete}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-600 shadow-xs hover:bg-red-50 sm:text-sm"
            title="Delete recipe"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Hero + Title Header + TOP INGREDIENT LIST */}
      <div className="mx-auto max-w-4xl">
        {recipe.imageUrl && (
          <div className="mb-5 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
            <img
              src={recipe.imageUrl}
              alt={recipe.title}
              className="max-h-80 w-full object-cover"
            />
          </div>
        )}

        <header className="mb-6">
          <div className="flex flex-wrap items-center gap-2">
            {recipe.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800"
              >
                {tag}
              </span>
            ))}
          </div>

          <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
            {recipe.title}
          </h1>

          {recipe.description && (
            <p className="mt-2 text-base leading-relaxed text-stone-600">{recipe.description}</p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-4 text-sm text-stone-600">
            <span className="inline-flex items-center gap-1.5">
              <Users className="h-4 w-4 text-emerald-700" />
              <strong>{scaledServings}</strong> servings
              {recipe.yieldText && Math.abs(scale - 1) < 1e-6 ? ` (${recipe.yieldText})` : ''}
            </span>
            {recipe.prepTimeMinutes != null && (
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-emerald-700" /> Prep {recipe.prepTimeMinutes} min
              </span>
            )}
            {recipe.cookTimeMinutes != null && (
              <span className="inline-flex items-center gap-1.5">
                <ChefHat className="h-4 w-4 text-emerald-700" /> Cook {recipe.cookTimeMinutes} min
              </span>
            )}
            {recipe.totalTimeMinutes != null && (
              <span className="inline-flex items-center gap-1.5">
                <Timer className="h-4 w-4 text-emerald-700" /> Total {recipe.totalTimeMinutes} min
              </span>
            )}
            {recipe.sourceUrl && isSafeHttpUrl(recipe.sourceUrl) && (
              <a
                href={recipe.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-emerald-700 hover:underline"
              >
                Source <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            {!recipe.sourceUrl && recipe.sourceAuthor && (
              <span className="text-stone-500">By {recipe.sourceAuthor}</span>
            )}
            {recipe.aiUsage && onShowUsage && (
              <button
                type="button"
                onClick={onShowUsage}
                className="no-print inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                title="View AI credits & token usage used to create this recipe"
              >
                <Sparkles className="h-3 w-3" />
                {recipe.aiUsage.credits != null
                  ? `${recipe.aiUsage.credits.toLocaleString()} credits`
                  : recipe.aiUsage.totalTokens != null
                    ? `${
                        recipe.aiUsage.totalTokens >= 1000
                          ? `${(recipe.aiUsage.totalTokens / 1000).toFixed(1)}k`
                          : recipe.aiUsage.totalTokens
                      } tokens`
                    : 'AI Usage'}
              </button>
            )}
          </div>
        </header>

        {/* TOP INGREDIENT LIST CARD */}
        <section
          ref={topIngredientsRef}
          className="mb-8 rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h2 className="text-lg font-bold text-stone-900">Ingredients</h2>
              <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-600">
                {checkedIngredients.size}/{recipe.ingredients.length} checked
              </span>
              {checkedIngredients.size > 0 && (
                <button
                  type="button"
                  onClick={() => setCheckedIngredients(new Set())}
                  className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 hover:text-stone-800"
                >
                  <RotateCcw className="h-3 w-3" /> Reset
                </button>
              )}
            </div>

            <div className="no-print flex flex-wrap items-center gap-2">
              {renderIngredientControls(false)}
              <button
                type="button"
                onClick={() => setPinSidePanel((v) => !v)}
                className={`hidden items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition lg:inline-flex ${
                  pinSidePanel
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                }`}
                title="Keep ingredient panel pinned on the side"
              >
                <Pin className="h-3.5 w-3.5" />
                {pinSidePanel ? 'Pinned' : 'Pin Side'}
              </button>
            </div>
          </div>

          {renderIngredientItems(false)}
        </section>
      </div>

      {/* LOWER RECIPE BODY: Sticky Side-Panel Ingredients (Left on lg+) + Diagram & Steps (Right) */}
      <div className="lg:flex lg:items-start lg:gap-7">
        {/* STICKY SIDE-PANEL INGREDIENT LIST (Desktop >= 1024px) */}
        <aside
          aria-label="Sticky side ingredient list"
          className={`no-print hidden lg:block lg:w-[290px] lg:shrink-0 lg:sticky lg:top-20 transition-all duration-200 ${
            sideVisible
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 -translate-y-2 pointer-events-none'
          }`}
        >
          <div className="max-h-[calc(100vh-6.5rem)] overflow-y-auto rounded-2xl border border-emerald-200 bg-white p-4 shadow-md">
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-stone-100 pb-2.5">
              <div>
                <h2 className="text-sm font-bold text-stone-900">Ingredients</h2>
                <div className="text-[11px] text-stone-500">
                  {scaledServings} servings • {checkedIngredients.size}/{recipe.ingredients.length}
                </div>
              </div>
              {checkedIngredients.size > 0 && (
                <button
                  type="button"
                  onClick={() => setCheckedIngredients(new Set())}
                  className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                  title="Reset checked ingredients"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="mb-3">{renderIngredientControls(true)}</div>

            {renderIngredientItems(true)}
          </div>
        </aside>

        {/* MAIN CONTENT: Diagram + Instructions + Notes */}
        <div className="min-w-0 flex-1 space-y-8 print-full">
          {/* COOKING FOR ENGINEERS DIAGRAM SECTION */}
          <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-stone-900">Recipe Summary Diagram</h2>
                <p className="text-xs text-stone-500">
                  Read left-to-right: click an ingredient to check it off, hover an operation to
                  highlight its inputs, or click an operation to jump to that step.
                </p>
              </div>

              <div className="no-print flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => exportDiagramToPng(recipe, scale, unitMode)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                >
                  <Download className="h-3.5 w-3.5" /> Download PNG
                </button>
                <button
                  type="button"
                  onClick={() => setEditingDiagram((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                    editingDiagram
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  {editingDiagram ? 'Close Editor' : 'Edit Diagram'}
                </button>
              </div>
            </div>

            {editingDiagram ? (
              <DiagramEditor
                recipe={recipe}
                scale={scale}
                unitMode={unitMode}
                onSave={async (nextIngs, nextDiagram) => {
                  await onSaveDiagram(nextIngs, nextDiagram);
                  setEditingDiagram(false);
                }}
                onRebuildAi={async () => {
                  await onRebuildDiagramAi();
                  setEditingDiagram(false);
                }}
                onCancel={() => setEditingDiagram(false)}
              />
            ) : (
              <RecipeDiagram
                recipe={recipe}
                scale={scale}
                unitMode={unitMode}
                checkedIngredients={checkedIngredients}
                onToggleIngredient={toggleIngredient}
                onSelectStep={jumpToStep}
              />
            )}
          </section>

          {/* INSTRUCTIONS SECTION */}
          <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-stone-900">Instructions</h2>
              <span className="text-xs text-stone-500">
                {checkedSteps.size}/{recipe.steps.length} done
              </span>
            </div>

            <ol className="space-y-3">
              {recipe.steps.map((step) => {
                const done = checkedSteps.has(step.number);
                const highlighted = highlightedStep === step.number;
                const chips = extractTimerChips(step.text);

                return (
                  <li
                    key={step.id || step.number}
                    ref={(el) => {
                      if (el) stepRefs.current.set(step.number, el);
                      else stepRefs.current.delete(step.number);
                    }}
                    className={`rounded-xl border p-3.5 transition ${
                      highlighted
                        ? 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-200'
                        : done
                          ? 'border-stone-100 bg-stone-50/70 text-stone-400'
                          : 'border-stone-200 bg-white'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => toggleStep(step.number)}
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-bold transition ${
                          done
                            ? 'border-emerald-700 bg-emerald-700 text-white'
                            : 'border-emerald-700/40 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        }`}
                        title="Mark step complete"
                      >
                        {done ? <Check className="h-3.5 w-3.5" /> : step.number}
                      </button>

                      <div className="flex-1">
                        <p
                          className={`leading-relaxed ${
                            cookMode ? 'text-lg font-medium' : 'text-sm sm:text-base'
                          } ${done ? 'line-through' : ''}`}
                        >
                          {step.text}
                        </p>

                        {chips.length > 0 && (
                          <div className="no-print mt-2 flex flex-wrap gap-1.5">
                            {chips.map((chip, ci) => (
                              <button
                                key={ci}
                                type="button"
                                onClick={() => startTimer(`Step ${step.number}: ${chip.label}`, chip.seconds)}
                                className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
                              >
                                <Timer className="h-3 w-3" /> Start {chip.label} timer
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>

          {recipe.notes && (
            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <h2 className="mb-2 text-lg font-bold text-stone-900">Notes</h2>
              <p className="whitespace-pre-line text-sm leading-relaxed text-stone-600">
                {recipe.notes}
              </p>
            </section>
          )}
        </div>
      </div>

      {/* MOBILE STICKY FLOATING INGREDIENT PILL + SLIDE-OVER DRAWER (< 1024px) */}
      {scrolledPastTopIngs && (
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          className="no-print fixed right-4 bottom-5 z-30 inline-flex items-center gap-2 rounded-full bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white shadow-lg transition hover:bg-emerald-800 lg:hidden"
        >
          <ListChecks className="h-4 w-4" />
          Ingredients ({checkedIngredients.size}/{recipe.ingredients.length})
        </button>
      )}

      {mobileDrawerOpen && (
        <div className="no-print fixed inset-0 z-50 flex justify-start bg-black/40 lg:hidden">
          <div className="flex h-full w-80 max-w-[88vw] flex-col bg-white p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-stone-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-stone-900">Ingredients</h2>
                <div className="text-xs text-stone-500">
                  {scaledServings} servings • {checkedIngredients.size}/{recipe.ingredients.length}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mb-3">{renderIngredientControls(true)}</div>
            <div className="flex-1 overflow-y-auto">{renderIngredientItems(true)}</div>
          </div>
          <div className="flex-1" onClick={() => setMobileDrawerOpen(false)} />
        </div>
      )}

      {/* FLOATING COUNTDOWN TIMERS BAR */}
      {timers.length > 0 && (
        <div className="no-print fixed bottom-5 left-4 z-40 flex flex-wrap gap-2">
          {timers.map((t) => (
            <div
              key={t.id}
              className={`flex items-center gap-2.5 rounded-2xl border px-3.5 py-2 shadow-lg ${
                t.done
                  ? 'animate-pulse border-red-400 bg-red-600 text-white'
                  : 'border-stone-200 bg-white text-stone-900'
              }`}
            >
              <Timer className="h-4 w-4 shrink-0" />
              <div className="text-xs">
                <div className="font-semibold">{t.label}</div>
                <div className="font-mono text-sm font-bold">
                  {t.done ? 'Done!' : formatCountdown(t.remainingSeconds)}
                </div>
              </div>
              {!t.done && (
                <button
                  type="button"
                  onClick={() =>
                    setTimers((prev) =>
                      prev.map((x) => (x.id === t.id ? { ...x, running: !x.running } : x))
                    )
                  }
                  className="rounded-lg bg-stone-100 px-2 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-200"
                >
                  {t.running ? 'Pause' : 'Resume'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setTimers((prev) => prev.filter((x) => x.id !== t.id))}
                className="rounded-lg p-1 opacity-70 hover:opacity-100"
                title="Dismiss timer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
