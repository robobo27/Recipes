import { useCallback, useEffect, useState } from 'react';
import type {
  AIUsageSummary,
  Ingredient,
  PublicAISettings,
  Recipe,
  RecipeDiagram,
  RecipeSummary,
} from '@recipes/shared';
import { api } from './api/client.ts';
import { ImportModal } from './components/ImportModal.tsx';
import { Navbar } from './components/Navbar.tsx';
import { RecipeDetail } from './components/RecipeDetail.tsx';
import { RecipeEditorModal } from './components/RecipeEditorModal.tsx';
import { RecipeGrid } from './components/RecipeGrid.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { UsagePopup } from './components/UsagePopup.tsx';

function getRecipeIdFromPath(): string | null {
  const match = window.location.pathname.match(/^\/recipes\/([^/]+)$/);
  return match ? decodeURIComponent(match[1]) : null;
}

export default function App() {
  const [recipes, setRecipes] = useState<RecipeSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState('');

  const [activeRecipeId, setActiveRecipeId] = useState<string | null>(() => getRecipeIdFromPath());
  const [activeRecipe, setActiveRecipe] = useState<Recipe | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [settings, setSettings] = useState<PublicAISettings | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null | 'new'>(null);
  const [usagePopup, setUsagePopup] = useState<{
    title: string;
    usage: AIUsageSummary;
  } | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const loadRecipes = useCallback(async (q?: string) => {
    setLoadingList(true);
    try {
      const list = await api.listRecipes(q);
      setRecipes(list);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingList(false);
    }
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const s = await api.getSettings();
      setSettings(s);
    } catch {
      // Non-fatal on initial load
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadRecipes(searchQuery);
    }, 140);
    return () => window.clearTimeout(t);
  }, [searchQuery, loadRecipes]);

  useEffect(() => {
    const onPopState = () => {
      setActiveRecipeId(getRecipeIdFromPath());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!activeRecipeId) {
      setActiveRecipe(null);
      return;
    }
    let cancelled = false;
    setLoadingDetail(true);
    api
      .getRecipe(activeRecipeId)
      .then((r) => {
        if (!cancelled) {
          setActiveRecipe(r);
          setErrorBanner(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorBanner(err instanceof Error ? err.message : String(err));
          setActiveRecipeId(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeRecipeId]);

  const navigateToRecipe = (id: string) => {
    const targetPath = `/recipes/${encodeURIComponent(id)}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setActiveRecipeId(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigateHome = () => {
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
    setActiveRecipeId(null);
    setActiveRecipe(null);
    void loadRecipes(searchQuery);
  };

  const handleDeleteRecipe = async (id: string, title: string) => {
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return;
    try {
      await api.deleteRecipe(id);
      if (activeRecipeId === id) {
        navigateHome();
      } else {
        void loadRecipes(searchQuery);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveDiagram = async (ingredients: Ingredient[], diagram: RecipeDiagram) => {
    if (!activeRecipe) return;
    const updated = await api.updateRecipe(activeRecipe.id, {
      ...activeRecipe,
      ingredients,
      diagram,
    });
    setActiveRecipe(updated);
    void loadRecipes(searchQuery);
  };

  const handleRebuildDiagramAi = async () => {
    if (!activeRecipe) return;
    try {
      const updated = await api.rebuildDiagram(activeRecipe.id, 'ai');
      setActiveRecipe(updated);
      if (updated.aiUsage) {
        setUsagePopup({ title: `${updated.title} (Diagram Rebuild)`, usage: updated.aiUsage });
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleFavorite = async (id: string, nextFavorite?: boolean) => {
    setRecipes((prev) =>
      prev.map((r) =>
        r.id === id ? { ...r, isFavorite: nextFavorite ?? !r.isFavorite } : r
      )
    );
    setActiveRecipe((prev) =>
      prev && prev.id === id
        ? { ...prev, isFavorite: nextFavorite ?? !prev.isFavorite }
        : prev
    );
    try {
      const updated = await api.toggleFavorite(id, nextFavorite);
      setRecipes((prev) =>
        prev.map((r) => (r.id === id ? { ...r, isFavorite: Boolean(updated.isFavorite) } : r))
      );
      setActiveRecipe((prev) =>
        prev && prev.id === id ? { ...prev, isFavorite: Boolean(updated.isFavorite) } : prev
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
      void loadRecipes(searchQuery);
    }
  };

  return (
    <div className="min-h-screen bg-[#faf8f5] text-stone-900">
      <Navbar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        showSearch={!activeRecipeId}
        onGoHome={navigateHome}
        onOpenImport={() => setShowImportModal(true)}
        onOpenSettings={() => setShowSettingsModal(true)}
        settings={settings}
      />

      {errorBanner && (
        <div className="no-print mx-auto mt-4 max-w-4xl px-4">
          <div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {activeRecipeId ? (
        loadingDetail || !activeRecipe ? (
          <div className="mx-auto max-w-4xl px-4 py-12 text-center text-sm text-stone-500">
            Loading recipe...
          </div>
        ) : (
          <RecipeDetail
            recipe={activeRecipe}
            onBack={navigateHome}
            onEditRecipe={() => setEditingRecipe(activeRecipe)}
            onSaveDiagram={handleSaveDiagram}
            onRebuildDiagramAi={handleRebuildDiagramAi}
            onToggleFavorite={() => void handleToggleFavorite(activeRecipe.id)}
            onShowUsage={() => {
              if (activeRecipe.aiUsage) {
                setUsagePopup({ title: activeRecipe.title, usage: activeRecipe.aiUsage });
              }
            }}
            onDelete={() => handleDeleteRecipe(activeRecipe.id, activeRecipe.title)}
          />
        )
      ) : (
        <RecipeGrid
          recipes={recipes}
          loading={loadingList}
          selectedTag={selectedTag}
          onSelectTag={setSelectedTag}
          onOpenRecipe={navigateToRecipe}
          onToggleFavorite={(id, nextFav) => void handleToggleFavorite(id, nextFav)}
          onDeleteRecipe={handleDeleteRecipe}
          onOpenImport={() => setShowImportModal(true)}
        />
      )}

      {showImportModal && (
        <ImportModal
          settings={settings}
          onClose={() => setShowImportModal(false)}
          onManualEntry={() => {
            setShowImportModal(false);
            setEditingRecipe('new');
          }}
          onRecipeCreated={(recipeId, aiUsage) => {
            setShowImportModal(false);
            void loadRecipes(searchQuery);
            navigateToRecipe(recipeId);
            if (aiUsage) {
              setUsagePopup({ title: 'New Imported Recipe', usage: aiUsage });
              void api
                .getRecipe(recipeId)
                .then((r) =>
                  setUsagePopup((cur) => (cur ? { ...cur, title: r.title } : null))
                )
                .catch(() => {});
            }
          }}
          onOpenSettings={() => {
            setShowImportModal(false);
            setShowSettingsModal(true);
          }}
        />
      )}

      {editingRecipe && (
        <RecipeEditorModal
          initialRecipe={editingRecipe === 'new' ? null : editingRecipe}
          onClose={() => setEditingRecipe(null)}
          onSaved={(saved) => {
            setEditingRecipe(null);
            setActiveRecipe(saved);
            void loadRecipes(searchQuery);
            navigateToRecipe(saved.id);
          }}
        />
      )}

      {showSettingsModal && (
        <SettingsModal
          settings={settings}
          onClose={() => setShowSettingsModal(false)}
          onUpdated={(next) => setSettings(next)}
        />
      )}

      {usagePopup && (
        <UsagePopup
          recipeTitle={usagePopup.title}
          usage={usagePopup.usage}
          onClose={() => setUsagePopup(null)}
        />
      )}
    </div>
  );
}
