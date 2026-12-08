import type { RecipeSortOption, RecipeSummary, SourceType } from './types.js';

export function getEffectiveTotalMinutes(
  recipe: Pick<RecipeSummary, 'totalTimeMinutes' | 'prepTimeMinutes' | 'cookTimeMinutes'>
): number | null {
  if (typeof recipe.totalTimeMinutes === 'number' && Number.isFinite(recipe.totalTimeMinutes)) {
    return recipe.totalTimeMinutes;
  }
  const prep = typeof recipe.prepTimeMinutes === 'number' ? recipe.prepTimeMinutes : 0;
  const cook = typeof recipe.cookTimeMinutes === 'number' ? recipe.cookTimeMinutes : 0;
  const sum = prep + cook;
  return sum > 0 ? sum : null;
}

function toDisplayTag(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed
    .split(/\s+/)
    .map((word) => {
      if (word.length >= 2 && /[A-Z]/.test(word.slice(1))) {
        return word; // Preserve intentional mixed case like HelloFresh / AMAFIL
      }
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

export function deduplicateTagCounts(
  recipes: RecipeSummary[]
): Array<{ tag: string; count: number }> {
  const map = new Map<string, { display: string; count: number }>();

  for (const r of recipes) {
    const seenInRecipe = new Set<string>();
    for (const rawTag of r.tags || []) {
      const clean = rawTag.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seenInRecipe.has(key)) continue;
      seenInRecipe.add(key);

      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        // Prefer an existing capitalized variant if the previous one was lowercase
        if (/^[A-Z]/.test(clean) && !/^[A-Z]/.test(existing.display)) {
          existing.display = clean;
        }
      } else {
        map.set(key, { display: toDisplayTag(clean), count: 1 });
      }
    }
  }

  return Array.from(map.values())
    .map((v) => ({ tag: v.display, count: v.count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export interface RecipeFilterAndSortOptions {
  selectedTag?: string;
  sourceFilter?: 'all' | SourceType;
  maxMinutes?: number | null;
  favoritesOnly?: boolean;
  sortBy: RecipeSortOption;
}

export function filterAndSortRecipes(
  recipes: RecipeSummary[],
  opts: RecipeFilterAndSortOptions
): RecipeSummary[] {
  const tagLower = (opts.selectedTag || '').trim().toLowerCase();
  const sourceFilter = opts.sourceFilter || 'all';
  const maxMinutes = opts.maxMinutes ?? null;
  const favoritesOnly = Boolean(opts.favoritesOnly);

  const filtered = recipes.filter((r) => {
    if (tagLower && !(r.tags || []).some((t) => t.trim().toLowerCase() === tagLower)) {
      return false;
    }
    if (sourceFilter !== 'all' && r.sourceType !== sourceFilter) {
      return false;
    }
    if (favoritesOnly && !r.isFavorite) {
      return false;
    }
    if (maxMinutes != null && maxMinutes > 0) {
      const total = getEffectiveTotalMinutes(r);
      if (total == null || total > maxMinutes) return false;
    }
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (opts.sortBy) {
      case 'created_desc': {
        const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
        return diff !== 0 ? diff : a.title.localeCompare(b.title);
      }
      case 'title_asc':
        return a.title.localeCompare(b.title);
      case 'title_desc':
        return b.title.localeCompare(a.title);
      case 'time_asc': {
        const ta = getEffectiveTotalMinutes(a);
        const tb = getEffectiveTotalMinutes(b);
        if (ta == null && tb == null) return a.title.localeCompare(b.title);
        if (ta == null) return 1;
        if (tb == null) return -1;
        return ta !== tb ? ta - tb : a.title.localeCompare(b.title);
      }
      case 'ingredients_asc': {
        const diff = (a.ingredientCount ?? 0) - (b.ingredientCount ?? 0);
        return diff !== 0 ? diff : a.title.localeCompare(b.title);
      }
      case 'servings_desc': {
        const diff = (b.servings ?? 0) - (a.servings ?? 0);
        return diff !== 0 ? diff : a.title.localeCompare(b.title);
      }
      case 'updated_desc':
      default: {
        const diff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
        return diff !== 0 ? diff : a.title.localeCompare(b.title);
      }
    }
  });

  return sorted;
}
