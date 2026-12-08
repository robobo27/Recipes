import { useEffect, useState } from 'react';
import {
  ArrowUpDown,
  Clock,
  FileText,
  Globe,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  Users,
  Youtube,
} from 'lucide-react';
import {
  deduplicateTagCounts,
  filterAndSortRecipes,
  getEffectiveTotalMinutes,
  type RecipeSortOption,
  type RecipeSummary,
  type SourceType,
} from '@recipes/shared';

interface RecipeGridProps {
  recipes: RecipeSummary[];
  loading: boolean;
  selectedTag: string;
  onSelectTag: (tag: string) => void;
  onOpenRecipe: (id: string) => void;
  onToggleFavorite: (id: string, nextFavorite: boolean) => void;
  onDeleteRecipe: (id: string, title: string) => void;
  onOpenImport: () => void;
}

const SORT_STORAGE_KEY = 'recipes.sortBy';
const VIEW_STORAGE_KEY = 'recipes.viewMode';

const SORT_OPTIONS: Array<{ value: RecipeSortOption; label: string }> = [
  { value: 'updated_desc', label: 'Recently Updated' },
  { value: 'created_desc', label: 'Newest Added' },
  { value: 'title_asc', label: 'Title (A → Z)' },
  { value: 'title_desc', label: 'Title (Z → A)' },
  { value: 'time_asc', label: 'Quickest First' },
  { value: 'ingredients_asc', label: 'Fewest Ingredients' },
  { value: 'servings_desc', label: 'Most Servings' },
];

function sourceBadge(type: SourceType) {
  switch (type) {
    case 'youtube':
      return { icon: Youtube, label: 'YouTube' };
    case 'url':
      return { icon: Globe, label: 'Web' };
    case 'photo':
      return { icon: ImageIcon, label: 'Photo' };
    default:
      return { icon: FileText, label: 'Manual' };
  }
}

export function RecipeGrid({
  recipes,
  loading,
  selectedTag,
  onSelectTag,
  onOpenRecipe,
  onToggleFavorite,
  onDeleteRecipe,
  onOpenImport,
}: RecipeGridProps) {
  const [sortBy, setSortBy] = useState<RecipeSortOption>(() => {
    try {
      const saved = localStorage.getItem(SORT_STORAGE_KEY) as RecipeSortOption | null;
      return saved && SORT_OPTIONS.some((o) => o.value === saved) ? saved : 'updated_desc';
    } catch {
      return 'updated_desc';
    }
  });
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
    try {
      return localStorage.getItem(VIEW_STORAGE_KEY) === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const [sourceFilter, setSourceFilter] = useState<'all' | SourceType>('all');
  const [maxMinutes, setMaxMinutes] = useState<number | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [showAllTags, setShowAllTags] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(SORT_STORAGE_KEY, sortBy);
    } catch {
      // Ignore storage errors
    }
  }, [sortBy]);

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, viewMode);
    } catch {
      // Ignore storage errors
    }
  }, [viewMode]);

  const tagCounts = deduplicateTagCounts(recipes);
  const favoriteCount = recipes.filter((r) => r.isFavorite).length;
  const visibleTags = showAllTags ? tagCounts : tagCounts.slice(0, 10);
  const hiddenTagCount = Math.max(0, tagCounts.length - 10);

  const visible = filterAndSortRecipes(recipes, {
    selectedTag,
    sourceFilter,
    maxMinutes,
    favoritesOnly,
    sortBy,
  });

  const hasActiveFilters = Boolean(
    selectedTag || sourceFilter !== 'all' || maxMinutes != null || favoritesOnly
  );

  const resetFilters = () => {
    onSelectTag('');
    setSourceFilter('all');
    setMaxMinutes(null);
    setFavoritesOnly(false);
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">
            My Recipe Box
          </h1>
          <p className="mt-1 text-sm text-stone-500">
            Import from photos, websites, or YouTube videos into clean webpages with sticky
            ingredients and Cooking-for-Engineers diagrams.
          </p>
        </div>
      </div>

      {/* Sort & Filter Toolbar */}
      <section className="mb-5 space-y-3 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          {/* Sort Selector */}
          <label className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-medium text-stone-700">
            <ArrowUpDown className="h-3.5 w-3.5 text-emerald-700" />
            <span className="hidden sm:inline text-stone-500">Sort:</span>
            <select
              aria-label="Sort recipes"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as RecipeSortOption)}
              className="bg-transparent font-semibold text-stone-800 focus:outline-none"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {/* Source Filter */}
          <select
            aria-label="Filter by source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'all' | SourceType)}
            className="rounded-xl border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-medium text-stone-700 focus:border-emerald-600 focus:outline-none"
          >
            <option value="all">All Sources</option>
            <option value="photo">Photo</option>
            <option value="youtube">YouTube</option>
            <option value="url">Web</option>
            <option value="manual">Manual</option>
            <option value="text">Text</option>
          </select>

          {/* Time Filter */}
          <select
            aria-label="Filter by cook time"
            value={maxMinutes == null ? '' : String(maxMinutes)}
            onChange={(e) => setMaxMinutes(e.target.value ? Number(e.target.value) : null)}
            className="rounded-xl border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-medium text-stone-700 focus:border-emerald-600 focus:outline-none"
          >
            <option value="">Any Time</option>
            <option value="15">≤ 15 min</option>
            <option value="30">≤ 30 min</option>
            <option value="60">≤ 60 min</option>
          </select>

          {/* Favorites Pill */}
          <button
            type="button"
            onClick={() => setFavoritesOnly((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              favoritesOnly
                ? 'border-amber-400 bg-amber-50 text-amber-900'
                : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
            }`}
          >
            <Star
              className={`h-3.5 w-3.5 ${
                favoritesOnly ? 'fill-amber-400 text-amber-500' : 'text-stone-400'
              }`}
            />
            <span>Favorites ({favoriteCount})</span>
          </button>

          {/* Grid / List View Toggle */}
          <div className="ml-auto inline-flex rounded-xl border border-stone-200 bg-stone-50 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              title="Grid view"
              aria-label="Grid view"
              className={`rounded-lg p-1.5 transition ${
                viewMode === 'grid'
                  ? 'bg-white text-emerald-700 shadow-2xs'
                  : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              title="List view"
              aria-label="List view"
              className={`rounded-lg p-1.5 transition ${
                viewMode === 'list'
                  ? 'bg-white text-emerald-700 shadow-2xs'
                  : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <List className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Deduplicated Smart Tag Pills */}
        {tagCounts.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-stone-100 pt-2.5">
            <button
              type="button"
              onClick={() => onSelectTag('')}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                selectedTag === ''
                  ? 'bg-emerald-700 text-white'
                  : 'border border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
              }`}
            >
              All ({recipes.length})
            </button>
            {visibleTags.map(({ tag, count }) => {
              const active = selectedTag.toLowerCase() === tag.toLowerCase();
              return (
                <button
                  key={tag.toLowerCase()}
                  type="button"
                  onClick={() => onSelectTag(active ? '' : tag)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-emerald-700 text-white'
                      : 'border border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                  }`}
                >
                  {tag}{' '}
                  <span className={active ? 'text-emerald-100' : 'text-stone-400'}>({count})</span>
                </button>
              );
            })}
            {hiddenTagCount > 0 && (
              <button
                type="button"
                onClick={() => setShowAllTags((v) => !v)}
                className="rounded-full border border-dashed border-stone-300 px-3 py-1 text-xs font-medium text-stone-500 hover:border-stone-400 hover:text-stone-800"
              >
                {showAllTags ? 'Show fewer' : `+${hiddenTagCount} more`}
              </button>
            )}
          </div>
        )}

        {hasActiveFilters && (
          <div className="flex items-center justify-between border-t border-stone-100 pt-2 text-xs text-stone-500">
            <span>
              Showing <strong>{visible.length}</strong> of {recipes.length} recipes
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
            >
              <RotateCcw className="h-3 w-3" /> Reset filters
            </button>
          </div>
        )}
      </section>

      {loading ? (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-72 animate-pulse rounded-2xl border border-stone-200 bg-white p-4"
            />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-12 text-center">
          <h2 className="text-lg font-semibold text-stone-800">No recipes match yet</h2>
          <p className="mt-1 text-sm text-stone-500">
            {hasActiveFilters
              ? 'Try clearing your active filters or search query.'
              : 'Add your first recipe from a photo, website URL, YouTube video, or manual entry.'}
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              <RotateCcw className="h-4 w-4" /> Reset filters
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenImport}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              <Plus className="h-4 w-4" /> Add Recipe
            </button>
          )}
        </div>
      ) : viewMode === 'list' ? (
        <div className="space-y-2.5">
          {visible.map((recipe) => {
            const badge = sourceBadge(recipe.sourceType);
            const BadgeIcon = badge.icon;
            const totalMin = getEffectiveTotalMinutes(recipe);

            return (
              <article
                key={recipe.id}
                onClick={() => onOpenRecipe(recipe.id)}
                className="group flex cursor-pointer items-center gap-3.5 rounded-2xl border border-stone-200 bg-white p-3 shadow-xs transition hover:border-emerald-600/40 hover:shadow-sm"
              >
                <div className="h-16 w-20 shrink-0 overflow-hidden rounded-xl border border-stone-100 bg-[#fefce8]">
                  {recipe.imageUrl ? (
                    <img
                      src={recipe.imageUrl}
                      alt={recipe.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs font-medium text-emerald-800">
                      <BadgeIcon className="h-5 w-5" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate text-base font-bold text-stone-900 group-hover:text-emerald-800">
                      {recipe.title}
                    </h2>
                    <span className="hidden shrink-0 items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-600 sm:inline-flex">
                      <BadgeIcon className="h-3 w-3 text-emerald-700" />
                      {badge.label}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-stone-500">
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5 text-stone-400" />
                      {recipe.servings} servings
                    </span>
                    {totalMin != null && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-stone-400" />
                        {totalMin} min
                      </span>
                    )}
                    <span className="text-emerald-700 font-medium">
                      {recipe.ingredientCount} items
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(recipe.id, !recipe.isFavorite);
                    }}
                    title={recipe.isFavorite ? 'Remove favorite' : 'Favorite recipe'}
                    className={`rounded-full p-2 transition ${
                      recipe.isFavorite
                        ? 'text-amber-500 hover:bg-amber-50'
                        : 'text-stone-300 hover:bg-stone-100 hover:text-amber-500'
                    }`}
                  >
                    <Star className={`h-4 w-4 ${recipe.isFavorite ? 'fill-amber-400' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteRecipe(recipe.id, recipe.title);
                    }}
                    title="Delete recipe"
                    className="rounded-full p-2 text-stone-300 transition hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((recipe) => {
            const badge = sourceBadge(recipe.sourceType);
            const BadgeIcon = badge.icon;
            const totalMin = getEffectiveTotalMinutes(recipe);

            return (
              <article
                key={recipe.id}
                onClick={() => onOpenRecipe(recipe.id)}
                className="group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs transition hover:-translate-y-0.5 hover:border-emerald-600/40 hover:shadow-md"
              >
                <div className="relative h-44 w-full overflow-hidden bg-[#fefce8]">
                  {recipe.imageUrl ? (
                    <img
                      src={recipe.imageUrl}
                      alt={recipe.title}
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-103"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center border-b border-stone-100 p-4 text-center">
                      <div className="w-4/5 rounded border-2 border-[#1f9d45] bg-white p-2 text-[10px] text-stone-600 shadow-xs">
                        <div className="border-b border-[#1f9d45] pb-1 font-medium">
                          Recipe Summary Diagram
                        </div>
                        <div className="grid grid-cols-3 pt-1">
                          <div className="col-span-2 border-r border-[#1f9d45] pr-1 text-left">
                            {recipe.ingredientCount} ingredients
                          </div>
                          <div className="pl-1">{recipe.stepCount} steps</div>
                        </div>
                      </div>
                    </div>
                  )}

                  <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-medium text-stone-700 shadow-xs backdrop-blur-xs">
                    <BadgeIcon className="h-3 w-3 text-emerald-700" />
                    {badge.label}
                  </span>

                  <div className="absolute top-3 right-3 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(recipe.id, !recipe.isFavorite);
                      }}
                      title={recipe.isFavorite ? 'Remove favorite' : 'Favorite recipe'}
                      className={`rounded-full bg-white/90 p-1.5 shadow-xs transition ${
                        recipe.isFavorite
                          ? 'text-amber-500 opacity-100 hover:bg-amber-50'
                          : 'text-stone-400 opacity-0 group-hover:opacity-100 hover:bg-amber-50 hover:text-amber-500'
                      }`}
                    >
                      <Star className={`h-3.5 w-3.5 ${recipe.isFavorite ? 'fill-amber-400' : ''}`} />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteRecipe(recipe.id, recipe.title);
                      }}
                      title="Delete recipe"
                      className="rounded-full bg-white/90 p-1.5 text-stone-400 opacity-0 shadow-xs transition group-hover:opacity-100 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-1 flex-col p-4">
                  <h2 className="line-clamp-2 text-lg font-bold text-stone-900 group-hover:text-emerald-800">
                    {recipe.title}
                  </h2>
                  {recipe.description && (
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-stone-500">
                      {recipe.description}
                    </p>
                  )}

                  <div className="mt-auto flex flex-wrap items-center gap-3 pt-4 text-xs text-stone-500">
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5 text-stone-400" />
                      {recipe.servings} servings
                    </span>
                    {totalMin != null && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-stone-400" />
                        {totalMin} min
                      </span>
                    )}
                    <span className="ml-auto text-[11px] font-medium text-emerald-700">
                      {recipe.ingredientCount} items
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
