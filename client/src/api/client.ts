import type {
  AIProviderId,
  AISettings,
  ImportJob,
  ImportProviderChoice,
  PublicAISettings,
  Recipe,
  RecipeSummary,
  SourceType,
} from '@recipes/shared';

async function handleJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const errMsg =
      (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : null) ||
      (data && typeof data === 'object' && 'message' in data && typeof (data as { message: unknown }).message === 'string'
        ? (data as { message: string }).message
        : null) ||
      `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const api = {
  async listRecipes(q?: string, tag?: string): Promise<RecipeSummary[]> {
    const params = new URLSearchParams();
    if (q?.trim()) params.set('q', q.trim());
    if (tag?.trim()) params.set('tag', tag.trim());
    const qs = params.toString();
    const res = await fetch(`/api/recipes${qs ? `?${qs}` : ''}`);
    return handleJson<RecipeSummary[]>(res);
  },

  async getRecipe(id: string): Promise<Recipe> {
    const res = await fetch(`/api/recipes/${encodeURIComponent(id)}`);
    return handleJson<Recipe>(res);
  },

  async createRecipe(recipe: Partial<Recipe>): Promise<Recipe> {
    const res = await fetch('/api/recipes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(recipe),
    });
    return handleJson<Recipe>(res);
  },

  async updateRecipe(id: string, recipe: Partial<Recipe>): Promise<Recipe> {
    const res = await fetch(`/api/recipes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(recipe),
    });
    return handleJson<Recipe>(res);
  },

  async toggleFavorite(id: string, isFavorite?: boolean): Promise<Recipe> {
    const res = await fetch(`/api/recipes/${encodeURIComponent(id)}/favorite`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(typeof isFavorite === 'boolean' ? { isFavorite } : {}),
    });
    return handleJson<Recipe>(res);
  },

  async deleteRecipe(id: string): Promise<void> {
    const res = await fetch(`/api/recipes/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await handleJson<{ deleted: boolean }>(res);
  },

  async rebuildDiagram(
    id: string,
    mode: 'ai' | 'deterministic',
    provider?: AIProviderId
  ): Promise<Recipe> {
    const res = await fetch(
      `/api/recipes/${encodeURIComponent(id)}/rebuild-diagram?mode=${mode}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      }
    );
    return handleJson<Recipe>(res);
  },

  async uploadImage(file: File): Promise<{ url: string; filename: string }> {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/uploads', { method: 'POST', body: fd });
    return handleJson<{ url: string; filename: string }>(res);
  },

  async startImport(payload: {
    sourceType: SourceType;
    provider: ImportProviderChoice;
    url?: string;
    rawText?: string;
    notes?: string;
    photos?: File[];
    ocrBands?: File[];
  }): Promise<{ jobId: string; job: ImportJob }> {
    const fd = new FormData();
    fd.append('sourceType', payload.sourceType);
    fd.append('provider', payload.provider);
    if (payload.url) fd.append('url', payload.url);
    if (payload.rawText) fd.append('rawText', payload.rawText);
    if (payload.notes) fd.append('notes', payload.notes);
    if (payload.photos) {
      for (const f of payload.photos) {
        fd.append('photos', f);
      }
    }
    if (payload.ocrBands) {
      for (const f of payload.ocrBands) {
        fd.append('ocrBands', f);
      }
    }
    const res = await fetch('/api/import/extract', { method: 'POST', body: fd });
    return handleJson<{ jobId: string; job: ImportJob }>(res);
  },

  async listImportJobs(): Promise<ImportJob[]> {
    const res = await fetch('/api/import/jobs');
    return handleJson<ImportJob[]>(res);
  },

  async getImportJob(id: string): Promise<ImportJob> {
    const res = await fetch(`/api/import/jobs/${encodeURIComponent(id)}`);
    return handleJson<ImportJob>(res);
  },

  async getImportJobLog(id: string): Promise<string> {
    const res = await fetch(`/api/import/jobs/${encodeURIComponent(id)}/log`);
    if (!res.ok) throw new Error(`Failed to fetch job log (${res.status})`);
    return res.text();
  },

  async getDiagnosticsLog(): Promise<string> {
    const res = await fetch('/api/settings/diagnostics-log');
    if (!res.ok) throw new Error(`Failed to fetch diagnostics log (${res.status})`);
    return res.text();
  },

  async getSettings(): Promise<PublicAISettings> {
    const res = await fetch('/api/settings');
    return handleJson<PublicAISettings>(res);
  },

  async updateSettings(patch: Partial<AISettings>): Promise<PublicAISettings> {
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    return handleJson<PublicAISettings>(res);
  },

  async testProvider(
    provider: AIProviderId
  ): Promise<{ ok: boolean; message: string; latencyMs?: number }> {
    const res = await fetch('/api/settings/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider }),
    });
    const data = await res.json();
    return data as { ok: boolean; message: string; latencyMs?: number };
  },

  async getOllamaModels(baseUrl?: string): Promise<{
    baseUrl: string;
    models: Array<{ name: string; size?: number }>;
  }> {
    const qs = baseUrl ? `?baseUrl=${encodeURIComponent(baseUrl)}` : '';
    const res = await fetch(`/api/settings/ollama-models${qs}`);
    return handleJson(res);
  },

  async startGoogleAuth(): Promise<{ authUrl: string; redirectUri: string }> {
    const res = await fetch('/api/auth/google/start');
    return handleJson(res);
  },

  async disconnectGoogleAuth(): Promise<PublicAISettings> {
    const res = await fetch('/api/auth/google/disconnect', { method: 'POST' });
    return handleJson<PublicAISettings>(res);
  },
};
