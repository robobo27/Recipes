import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  createStarterRecipes,
  normalizeRecipeDiagram,
  type AISettings,
  type AIUsageSummary,
  type GoogleOAuthTokens,
  type ImportJob,
  type PublicAISettings,
  type Recipe,
  type RecipeSummary,
} from '@recipes/shared';
import { decryptSecret, encryptSecret } from './security.js';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const dbPath = path.join(DATA_DIR, 'recipes.db');
export const db = new DatabaseSync(dbPath);
try {
  fs.chmodSync(dbPath, 0o600);
} catch {
  // Best-effort on POSIX filesystems
}

db.exec(`
  PRAGMA busy_timeout = 5000;
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS recipes (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_jobs (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    stage TEXT NOT NULL,
    provider TEXT NOT NULL,
    source_type TEXT NOT NULL,
    recipe_id TEXT,
    error TEXT,
    usage TEXT,
    logs TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

try {
  db.exec('ALTER TABLE ai_jobs ADD COLUMN logs TEXT');
} catch {
  // Column already exists
}
try {
  db.exec('ALTER TABLE ai_jobs ADD COLUMN usage TEXT');
} catch {
  // Column already exists
}

// Seed starter recipes when DB is empty
const countRow = db.prepare('SELECT COUNT(*) as cnt FROM recipes').get() as { cnt: number };
if (countRow.cnt === 0) {
  const starters = createStarterRecipes();
  const stmt = db.prepare(
    'INSERT OR IGNORE INTO recipes (id, title, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  );
  for (const r of starters) {
    stmt.run(r.id, r.title, JSON.stringify(r), r.createdAt, r.updatedAt);
  }
}

export function normalizeOllamaBaseUrl(raw?: string | null): string {
  const fallback = fs.existsSync('/.dockerenv')
    ? 'http://host.docker.internal:11434'
    : 'http://127.0.0.1:11434';
  const input = (raw || '').trim() || fallback;
  return input
    .replace(/\/+$/, '')
    .replace(/\/api\/(generate|chat|tags)$/i, '')
    .replace(/\/api$/i, '');
}

function getDefaultSettings(): AISettings {
  const ollamaEnv = process.env.OLLAMA_BASE_URL || process.env.OLLAMA_API_BASE || '';
  return {
    defaultProvider: 'gemini',
    geminiAuthMode: 'api_key',
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    googleRedirectUri:
      process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3090/api/auth/google/callback',
    googleOAuthTokens: null,
    ollamaBaseUrl: normalizeOllamaBaseUrl(ollamaEnv),
    ollamaApiKey: process.env.OLLAMA_API_KEY || '',
    ollamaModel: process.env.OLLAMA_MODEL || 'gemma4:12b',
  };
}

function decryptOAuthTokens(raw: unknown): GoogleOAuthTokens | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const decrypted = decryptSecret(raw);
    if (!decrypted) return null;
    try {
      return JSON.parse(decrypted) as GoogleOAuthTokens;
    } catch {
      return null;
    }
  }
  if (typeof raw === 'object') {
    return raw as GoogleOAuthTokens;
  }
  return null;
}

export function getSettings(): AISettings {
  const defaults = getDefaultSettings();
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('ai_settings') as
    | { value: string }
    | undefined;

  if (!row) return defaults;

  try {
    const stored = JSON.parse(row.value) as Partial<AISettings> & {
      googleOAuthTokens?: GoogleOAuthTokens | string | null;
    };
    const defaultProvider =
      stored.defaultProvider === 'gemini' || stored.defaultProvider === 'ollama'
        ? stored.defaultProvider
        : defaults.defaultProvider;
    return {
      ...defaults,
      ...stored,
      geminiApiKey:
        typeof stored.geminiApiKey === 'string'
          ? decryptSecret(stored.geminiApiKey)
          : defaults.geminiApiKey,
      googleClientSecret:
        typeof stored.googleClientSecret === 'string'
          ? decryptSecret(stored.googleClientSecret)
          : defaults.googleClientSecret,
      ollamaApiKey:
        typeof stored.ollamaApiKey === 'string'
          ? decryptSecret(stored.ollamaApiKey)
          : defaults.ollamaApiKey,
      googleOAuthTokens: decryptOAuthTokens(stored.googleOAuthTokens),
      defaultProvider,
      ollamaBaseUrl: normalizeOllamaBaseUrl(stored.ollamaBaseUrl ?? defaults.ollamaBaseUrl),
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(patch: Partial<AISettings>): AISettings {
  const current = getSettings();
  const next: AISettings = {
    ...current,
    ...patch,
  };
  next.ollamaBaseUrl = normalizeOllamaBaseUrl(next.ollamaBaseUrl);
  const now = new Date().toISOString();

  const encryptedTokens = next.googleOAuthTokens
    ? process.env.SETTINGS_ENCRYPTION_KEY?.trim()
      ? encryptSecret(JSON.stringify(next.googleOAuthTokens))
      : next.googleOAuthTokens
    : null;

  const toStore = {
    ...next,
    geminiApiKey: encryptSecret(next.geminiApiKey),
    googleClientSecret: encryptSecret(next.googleClientSecret),
    ollamaApiKey: encryptSecret(next.ollamaApiKey),
    googleOAuthTokens: encryptedTokens,
  };

  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run('ai_settings', JSON.stringify(toStore), now);

  return next;
}

export function saveGoogleOAuthTokens(tokens: GoogleOAuthTokens | null): AISettings {
  return saveSettings({ googleOAuthTokens: tokens });
}

export function toPublicSettings(s: AISettings): PublicAISettings {
  const key = s.geminiApiKey?.trim() || '';
  const hint = key.length >= 6 ? `••••${key.slice(-4)}` : key ? '••••' : undefined;
  const ollamaKey = s.ollamaApiKey?.trim() || '';
  const ollamaHint =
    ollamaKey.length >= 6 ? `••••${ollamaKey.slice(-4)}` : ollamaKey ? '••••' : undefined;
  return {
    defaultProvider: s.defaultProvider,
    geminiAuthMode: s.geminiAuthMode,
    hasGeminiApiKey: Boolean(key),
    geminiKeyHint: hint,
    geminiModel: s.geminiModel,
    googleClientId: s.googleClientId,
    hasGoogleClientSecret: Boolean(s.googleClientSecret?.trim()),
    googleRedirectUri: s.googleRedirectUri,
    googleConnected: Boolean(s.googleOAuthTokens?.accessToken || s.googleOAuthTokens?.refreshToken),
    googleEmail: s.googleOAuthTokens?.email,
    googleName: s.googleOAuthTokens?.name,
    googlePicture: s.googleOAuthTokens?.picture,
    ollamaBaseUrl: s.ollamaBaseUrl,
    hasOllamaApiKey: Boolean(ollamaKey),
    ollamaKeyHint: ollamaHint,
    ollamaModel: s.ollamaModel,
  };
}

export function listRecipes(query?: string, tag?: string): RecipeSummary[] {
  const rows = db
    .prepare('SELECT id, title, data, created_at, updated_at FROM recipes ORDER BY updated_at DESC')
    .all() as Array<{
    id: string;
    title: string;
    data: string;
    created_at: string;
    updated_at: string;
  }>;

  const q = (query || '').trim().toLowerCase();
  const t = (tag || '').trim().toLowerCase();

  const summaries: RecipeSummary[] = [];
  for (const row of rows) {
    const parsed = JSON.parse(row.data) as Recipe;
    if (t && !(parsed.tags || []).some((tg) => tg.toLowerCase() === t)) {
      continue;
    }
    if (q) {
      const hay = [
        parsed.title,
        parsed.description || '',
        ...(parsed.tags || []),
        ...(parsed.ingredients || []).map((i) => i.name),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) continue;
    }
    summaries.push({
      id: row.id,
      title: parsed.title,
      description: parsed.description ?? null,
      servings: parsed.servings ?? 4,
      yieldText: parsed.yieldText ?? null,
      prepTimeMinutes: parsed.prepTimeMinutes ?? null,
      cookTimeMinutes: parsed.cookTimeMinutes ?? null,
      totalTimeMinutes: parsed.totalTimeMinutes ?? null,
      sourceType: parsed.sourceType ?? 'manual',
      sourceUrl: parsed.sourceUrl ?? null,
      imageUrl: parsed.imageUrl ?? null,
      tags: Array.isArray(parsed.tags) ? parsed.tags : [],
      ingredientCount: Array.isArray(parsed.ingredients) ? parsed.ingredients.length : 0,
      stepCount: Array.isArray(parsed.steps) ? parsed.steps.length : 0,
      isFavorite: Boolean(parsed.isFavorite),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }
  return summaries;
}

export function getRecipe(id: string): Recipe | null {
  const row = db.prepare('SELECT data FROM recipes WHERE id = ?').get(id) as
    | { data: string }
    | undefined;
  if (!row) return null;
  const parsed = JSON.parse(row.data) as Recipe;
  parsed.diagram = normalizeRecipeDiagram(parsed.diagram, parsed.ingredients?.length || 0);
  return parsed;
}

export function createRecipe(recipe: Recipe): Recipe {
  const now = new Date().toISOString();
  const normalized: Recipe = {
    ...recipe,
    diagram: normalizeRecipeDiagram(recipe.diagram, recipe.ingredients?.length || 0),
    createdAt: recipe.createdAt || now,
    updatedAt: now,
  };
  db.prepare(
    'INSERT INTO recipes (id, title, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(
    normalized.id,
    normalized.title,
    JSON.stringify(normalized),
    normalized.createdAt,
    normalized.updatedAt
  );
  return normalized;
}

export function updateRecipe(id: string, recipe: Recipe): Recipe | null {
  const existing = db.prepare('SELECT id, created_at FROM recipes WHERE id = ?').get(id) as
    | { id: string; created_at: string }
    | undefined;
  if (!existing) return null;

  const now = new Date().toISOString();
  const updated: Recipe = {
    ...recipe,
    id,
    diagram: normalizeRecipeDiagram(recipe.diagram, recipe.ingredients?.length || 0),
    createdAt: existing.created_at || recipe.createdAt || now,
    updatedAt: now,
  };

  db.prepare('UPDATE recipes SET title = ?, data = ?, updated_at = ? WHERE id = ?').run(
    updated.title,
    JSON.stringify(updated),
    updated.updatedAt,
    id
  );
  return updated;
}

export function toggleRecipeFavorite(id: string, isFavorite?: boolean): Recipe | null {
  const existing = getRecipe(id);
  if (!existing) return null;
  const nextFav = typeof isFavorite === 'boolean' ? isFavorite : !Boolean(existing.isFavorite);
  const updated: Recipe = { ...existing, isFavorite: nextFav };
  db.prepare('UPDATE recipes SET data = ? WHERE id = ?').run(JSON.stringify(updated), id);
  return updated;
}

export function deleteRecipe(id: string): boolean {
  const res = db.prepare('DELETE FROM recipes WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

function parseJobLogs(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function parseJobUsage(raw: string | null | undefined): AIUsageSummary | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AIUsageSummary;
  } catch {
    return null;
  }
}

export function createImportJob(job: ImportJob): ImportJob {
  const logs = Array.isArray(job.logs) ? job.logs : [];
  db.prepare(
    `INSERT INTO ai_jobs (id, status, stage, provider, source_type, recipe_id, error, usage, logs, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    job.id,
    job.status,
    job.stage,
    job.provider,
    job.sourceType,
    job.recipeId ?? null,
    job.error ?? null,
    job.aiUsage ? JSON.stringify(job.aiUsage) : null,
    JSON.stringify(logs),
    job.createdAt,
    job.updatedAt
  );
  return { ...job, logs };
}

export function updateImportJob(
  id: string,
  patch: Partial<Pick<ImportJob, 'status' | 'stage' | 'recipeId' | 'error' | 'aiUsage' | 'logs'>>
): ImportJob | null {
  const existing = getImportJob(id);
  if (!existing) return null;

  const updated: ImportJob = {
    ...existing,
    ...patch,
    aiUsage: patch.aiUsage !== undefined ? patch.aiUsage : existing.aiUsage,
    logs: patch.logs ?? existing.logs,
    updatedAt: new Date().toISOString(),
  };

  db.prepare(
    `UPDATE ai_jobs SET status = ?, stage = ?, recipe_id = ?, error = ?, usage = ?, logs = ?, updated_at = ? WHERE id = ?`
  ).run(
    updated.status,
    updated.stage,
    updated.recipeId ?? null,
    updated.error ?? null,
    updated.aiUsage ? JSON.stringify(updated.aiUsage) : null,
    JSON.stringify(updated.logs || []),
    updated.updatedAt,
    id
  );
  return updated;
}

export function appendImportJobLog(
  id: string,
  level: 'INFO' | 'WARN' | 'ERROR',
  message: string
): void {
  const line = `[${new Date().toISOString()}] [${level}] ${message}`;
  if (level === 'ERROR') console.error(`[job:${id.slice(0, 8)}] ${message}`);
  else console.log(`[job:${id.slice(0, 8)}] ${message}`);

  const existing = getImportJob(id);
  if (!existing) return;
  const nextLogs = [...existing.logs, line].slice(-200);
  db.prepare(`UPDATE ai_jobs SET logs = ?, updated_at = ? WHERE id = ?`).run(
    JSON.stringify(nextLogs),
    new Date().toISOString(),
    id
  );
}

export function getImportJob(id: string): ImportJob | null {
  const row = db
    .prepare(
      'SELECT id, status, stage, provider, source_type, recipe_id, error, usage, logs, created_at, updated_at FROM ai_jobs WHERE id = ?'
    )
    .get(id) as
    | {
        id: string;
        status: ImportJob['status'];
        stage: string;
        provider: ImportJob['provider'];
        source_type: ImportJob['sourceType'];
        recipe_id: string | null;
        error: string | null;
        usage: string | null;
        logs: string | null;
        created_at: string;
        updated_at: string;
      }
    | undefined;

  if (!row) return null;
  return {
    id: row.id,
    status: row.status,
    stage: row.stage,
    provider: row.provider,
    sourceType: row.source_type,
    recipeId: row.recipe_id,
    error: row.error,
    aiUsage: parseJobUsage(row.usage),
    logs: parseJobLogs(row.logs),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listImportJobs(limit = 20): ImportJob[] {
  const rows = db
    .prepare(
      'SELECT id, status, stage, provider, source_type, recipe_id, error, usage, logs, created_at, updated_at FROM ai_jobs ORDER BY created_at DESC LIMIT ?'
    )
    .all(limit) as Array<{
    id: string;
    status: ImportJob['status'];
    stage: string;
    provider: ImportJob['provider'];
    source_type: ImportJob['sourceType'];
    recipe_id: string | null;
    error: string | null;
    usage: string | null;
    logs: string | null;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    status: row.status,
    stage: row.stage,
    provider: row.provider,
    sourceType: row.source_type,
    recipeId: row.recipe_id,
    error: row.error,
    aiUsage: parseJobUsage(row.usage),
    logs: parseJobLogs(row.logs),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}
