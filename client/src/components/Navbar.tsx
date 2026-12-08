import { Plus, Search, Settings, UtensilsCrossed } from 'lucide-react';
import type { PublicAISettings } from '@recipes/shared';

interface NavbarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  showSearch: boolean;
  onGoHome: () => void;
  onOpenImport: () => void;
  onOpenSettings: () => void;
  settings: PublicAISettings | null;
}

export function Navbar({
  searchQuery,
  onSearchChange,
  showSearch,
  onGoHome,
  onOpenImport,
  onOpenSettings,
  settings,
}: NavbarProps) {
  const activeProviderLabel = settings
    ? settings.defaultProvider === 'gemini'
      ? settings.geminiAuthMode === 'google_oauth'
        ? settings.googleConnected
          ? 'Gemini (Google)'
          : 'Gemini (Sign-in needed)'
        : settings.hasGeminiApiKey
          ? 'Gemini API'
          : 'Gemini (No key)'
      : `Ollama (${settings.ollamaModel})`
    : 'AI';

  return (
    <header className="no-print sticky top-0 z-30 border-b border-stone-200 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <button
          type="button"
          onClick={onGoHome}
          className="flex items-center gap-2.5 text-left transition-opacity hover:opacity-80"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm">
            <UtensilsCrossed className="h-5 w-5" />
          </span>
          <div>
            <div className="text-base font-bold tracking-tight text-stone-900 sm:text-lg">
              Recipes
            </div>
            <div className="hidden text-[11px] font-medium text-stone-500 sm:block">
              Recipe Box &amp; Diagram Studio
            </div>
          </div>
        </button>

        {showSearch && (
          <div className="relative hidden max-w-md flex-1 sm:block">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search recipes, ingredients, or tags..."
              className="w-full rounded-xl border border-stone-200 bg-stone-50 py-2 pr-3 pl-9 text-sm text-stone-900 placeholder:text-stone-400 focus:border-emerald-600 focus:bg-white focus:outline-none"
            />
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700 shadow-xs transition hover:border-stone-300 hover:bg-stone-50 sm:text-sm"
            title="AI Provider & Import Settings"
          >
            <Settings className="h-4 w-4 text-stone-500" />
            <span className="hidden md:inline">{activeProviderLabel}</span>
          </button>

          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-800 sm:text-sm"
          >
            <Plus className="h-4 w-4" />
            <span>Add Recipe</span>
          </button>
        </div>
      </div>

      {showSearch && (
        <div className="border-t border-stone-100 px-4 py-2 sm:hidden">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search recipes or ingredients..."
              className="w-full rounded-xl border border-stone-200 bg-stone-50 py-1.5 pr-3 pl-9 text-sm text-stone-900 placeholder:text-stone-400 focus:border-emerald-600 focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      )}
    </header>
  );
}
