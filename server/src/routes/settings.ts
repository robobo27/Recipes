import { Router } from 'express';
import type { AIProviderId, AISettings } from '@recipes/shared';
import {
  getSettings,
  listImportJobs,
  normalizeOllamaBaseUrl,
  saveSettings,
  toPublicSettings,
} from '../db.js';
import { formatDetailedError } from '../extractors/aiProviders.js';
import { sanitizeHttpUrl } from '../security.js';
import { getValidGoogleAccessToken } from './auth.js';
import { formatJobDiagnosticLog } from './import.js';

export const settingsRouter = Router();

settingsRouter.get('/', (_req, res) => {
  res.json(toPublicSettings(getSettings()));
});

settingsRouter.put('/', (req, res) => {
  const body = (req.body || {}) as Partial<AISettings>;
  const patch: Partial<AISettings> = {};

  if (body.defaultProvider && ['gemini', 'ollama'].includes(body.defaultProvider)) {
    patch.defaultProvider = body.defaultProvider;
  }
  if (body.geminiAuthMode && ['api_key', 'google_oauth'].includes(body.geminiAuthMode)) {
    patch.geminiAuthMode = body.geminiAuthMode;
  }
  if (typeof body.geminiApiKey === 'string') patch.geminiApiKey = body.geminiApiKey.trim();
  if (typeof body.geminiModel === 'string' && body.geminiModel.trim()) {
    patch.geminiModel = body.geminiModel.trim();
  }
  if (typeof body.googleClientId === 'string') patch.googleClientId = body.googleClientId.trim();
  if (typeof body.googleClientSecret === 'string') {
    patch.googleClientSecret = body.googleClientSecret.trim();
  }
  if (typeof body.googleRedirectUri === 'string') {
    const trimmed = body.googleRedirectUri.trim();
    if (trimmed) {
      const safe = sanitizeHttpUrl(trimmed);
      if (!safe) {
        res.status(400).json({ error: 'Google Redirect URI must be a valid http(s) URL.' });
        return;
      }
      patch.googleRedirectUri = safe;
    } else {
      patch.googleRedirectUri = '';
    }
  }
  if (typeof body.ollamaBaseUrl === 'string' && body.ollamaBaseUrl.trim()) {
    const normalized = normalizeOllamaBaseUrl(body.ollamaBaseUrl);
    if (!sanitizeHttpUrl(normalized)) {
      res.status(400).json({ error: 'Ollama Base URL must be a valid http(s) URL.' });
      return;
    }
    patch.ollamaBaseUrl = normalized;
  }
  if (typeof body.ollamaApiKey === 'string') patch.ollamaApiKey = body.ollamaApiKey.trim();
  if (typeof body.ollamaModel === 'string' && body.ollamaModel.trim()) {
    patch.ollamaModel = body.ollamaModel.trim();
  }

  const updated = saveSettings(patch);
  res.json(toPublicSettings(updated));
});

function buildOllamaAuthHeaders(settings: AISettings): Record<string, string> {
  const key = settings.ollamaApiKey?.trim();
  return key ? { Authorization: `Bearer ${key}` } : {};
}

settingsRouter.get('/ollama-models', async (req, res) => {
  try {
    const settings = getSettings();
    const overrideUrl = typeof req.query.baseUrl === 'string' ? req.query.baseUrl : undefined;
    const baseUrl = normalizeOllamaBaseUrl(overrideUrl || settings.ollamaBaseUrl);
    const safeUrl = sanitizeHttpUrl(baseUrl);
    if (!safeUrl) {
      res.status(400).json({ error: 'Ollama Base URL must be a valid http(s) URL.' });
      return;
    }

    const savedUrl = sanitizeHttpUrl(normalizeOllamaBaseUrl(settings.ollamaBaseUrl));
    const includeAuth =
      Boolean(savedUrl) && new URL(safeUrl).origin === new URL(savedUrl!).origin;

    const response = await fetch(`${baseUrl}/api/tags`, {
      headers: includeAuth ? buildOllamaAuthHeaders(settings) : {},
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) {
      res.status(502).json({ error: `Ollama returned HTTP ${response.status}` });
      return;
    }
    const json = (await response.json()) as {
      models?: Array<{ name: string; size?: number; modified_at?: string }>;
    };
    res.json({
      baseUrl,
      models: (json.models || []).map((m) => ({
        name: m.name,
        size: m.size,
      })),
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to connect to Ollama',
    });
  }
});

settingsRouter.get('/diagnostics-log', (_req, res) => {
  const pub = toPublicSettings(getSettings());
  const jobs = listImportJobs(10);
  const sections = [
    `=== Recipes System Diagnostics ===`,
    `Generated:               ${new Date().toISOString()}`,
    `Default Provider:        ${pub.defaultProvider}`,
    `Gemini Auth / Model:     ${pub.geminiAuthMode} / ${pub.geminiModel} (key=${pub.hasGeminiApiKey}, googleConnected=${pub.googleConnected})`,
    `Ollama URL / Model:      ${pub.ollamaBaseUrl} / ${pub.ollamaModel} (key=${pub.hasOllamaApiKey})`,
    ``,
    `=== Recent Import Jobs (${jobs.length}) ===`,
    ...jobs.map((j) => formatJobDiagnosticLog(j)),
  ];
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.send(sections.join('\n'));
});

settingsRouter.post('/test', async (req, res) => {
  const provider = (req.body?.provider || getSettings().defaultProvider) as AIProviderId;
  const settings = getSettings();
  const started = Date.now();

  try {
    if (provider === 'ollama') {
      const baseUrl = normalizeOllamaBaseUrl(settings.ollamaBaseUrl);
      const r = await fetch(`${baseUrl}/api/tags`, {
        headers: buildOllamaAuthHeaders(settings),
        signal: AbortSignal.timeout(6000),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const json = (await r.json()) as { models?: Array<{ name: string }> };
      const count = json.models?.length ?? 0;
      res.json({
        ok: true,
        message: `Connected to Ollama at ${baseUrl} (${count} model${count === 1 ? '' : 's'} available).`,
        latencyMs: Date.now() - started,
      });
      return;
    }

    if (provider === 'gemini') {
      const model = (settings.geminiModel || 'gemini-2.5-flash').trim();
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`;
      const headers: Record<string, string> = {};
      if (settings.geminiAuthMode === 'google_oauth') {
        const token = await getValidGoogleAccessToken();
        headers['Authorization'] = `Bearer ${token}`;
      } else {
        if (!settings.geminiApiKey?.trim()) {
          throw new Error('Gemini API key is empty.');
        }
        headers['x-goog-api-key'] = settings.geminiApiKey.trim();
      }
      const r = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
      const json = (await r.json()) as { displayName?: string; name?: string; error?: { message?: string } };
      if (!r.ok) {
        throw new Error(json.error?.message || `HTTP ${r.status}`);
      }
      res.json({
        ok: true,
        message: `Gemini API ready (${json.displayName || model}).`,
        latencyMs: Date.now() - started,
      });
      return;
    }

    res.status(400).json({ ok: false, message: `Unknown provider: ${provider}` });
  } catch (err) {
    res.status(502).json({
      ok: false,
      message: formatDetailedError(err),
      latencyMs: Date.now() - started,
    });
  }
});
