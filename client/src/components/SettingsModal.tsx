import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  RefreshCw,
  Server,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AIProviderId,
  GeminiAuthMode,
  PublicAISettings,
} from '@recipes/shared';
import { api } from '../api/client.ts';

interface SettingsModalProps {
  settings: PublicAISettings | null;
  onClose: () => void;
  onUpdated: (next: PublicAISettings) => void;
}

export function SettingsModal({ settings, onClose, onUpdated }: SettingsModalProps) {
  const [defaultProvider, setDefaultProvider] = useState<AIProviderId>(
    settings?.defaultProvider || 'gemini'
  );
  const [geminiAuthMode, setGeminiAuthMode] = useState<GeminiAuthMode>(
    settings?.geminiAuthMode || 'api_key'
  );
  const [geminiApiKeyInput, setGeminiApiKeyInput] = useState('');
  const [clearGeminiKey, setClearGeminiKey] = useState(false);
  const [geminiModel, setGeminiModel] = useState(settings?.geminiModel || 'gemini-2.5-flash');

  const [googleClientId, setGoogleClientId] = useState(settings?.googleClientId || '');
  const [googleClientSecretInput, setGoogleClientSecretInput] = useState('');
  const [googleRedirectUri, setGoogleRedirectUri] = useState(
    settings?.googleRedirectUri || `${window.location.origin}/api/auth/google/callback`
  );

  const [ollamaBaseUrl, setOllamaBaseUrl] = useState(
    settings?.ollamaBaseUrl || 'http://host.docker.internal:11434'
  );
  const [ollamaApiKeyInput, setOllamaApiKeyInput] = useState('');
  const [clearOllamaKey, setClearOllamaKey] = useState(false);
  const [ollamaModel, setOllamaModel] = useState(settings?.ollamaModel || 'gemma4:12b');
  const [ollamaModels, setOllamaModels] = useState<Array<{ name: string }>>([]);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<AIProviderId | null>(null);
  const [testResult, setTestResult] = useState<{
    provider: AIProviderId;
    ok: boolean;
    message: string;
  } | null>(null);
  const [loadingOllama, setLoadingOllama] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);

  useEffect(() => {
    const handler = async (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data && ev.data.type === 'recipes-google-oauth') {
        const fresh = await api.getSettings();
        onUpdated(fresh);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [onUpdated]);

  const buildPatch = () => {
    const patch: Record<string, unknown> = {
      defaultProvider,
      geminiAuthMode,
      geminiModel: geminiModel.trim() || 'gemini-2.5-flash',
      googleClientId: googleClientId.trim(),
      googleRedirectUri: googleRedirectUri.trim(),
      ollamaBaseUrl: ollamaBaseUrl.trim(),
      ollamaModel: ollamaModel.trim() || 'gemma4:12b',
    };
    if (clearGeminiKey) patch.geminiApiKey = '';
    else if (geminiApiKeyInput.trim()) patch.geminiApiKey = geminiApiKeyInput.trim();

    if (googleClientSecretInput.trim()) {
      patch.googleClientSecret = googleClientSecretInput.trim();
    }
    if (clearOllamaKey) patch.ollamaApiKey = '';
    else if (ollamaApiKeyInput.trim()) patch.ollamaApiKey = ollamaApiKeyInput.trim();
    return patch;
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await api.updateSettings(buildPatch());
      setGeminiApiKeyInput('');
      setClearGeminiKey(false);
      setGoogleClientSecretInput('');
      setOllamaApiKeyInput('');
      setClearOllamaKey(false);
      onUpdated(updated);
      return updated;
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (provider: AIProviderId) => {
    setTesting(provider);
    setTestResult(null);
    try {
      await handleSave();
      const res = await api.testProvider(provider);
      setTestResult({ provider, ok: res.ok, message: res.message });
    } catch (err) {
      setTestResult({
        provider,
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(null);
    }
  };

  const handleFetchOllamaModels = async () => {
    setLoadingOllama(true);
    try {
      if (ollamaApiKeyInput.trim() || clearOllamaKey) {
        await handleSave();
      }
      const res = await api.getOllamaModels(ollamaBaseUrl);
      setOllamaModels(res.models);
      if (res.models.length > 0 && !res.models.some((m) => m.name === ollamaModel)) {
        setOllamaModel(res.models[0].name);
      }
    } catch (err) {
      setTestResult({
        provider: 'ollama',
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoadingOllama(false);
    }
  };

  const handleGoogleSignIn = async () => {
    try {
      await handleSave();
      const res = await api.startGoogleAuth();
      window.open(res.authUrl, 'recipes-google-oauth', 'width=520,height=640');
    } catch (err) {
      setTestResult({
        provider: 'gemini',
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleGoogleDisconnect = async () => {
    const updated = await api.disconnectGoogleAuth();
    onUpdated(updated);
  };

  const copyText = (txt: string, label: string) => {
    void navigator.clipboard?.writeText(txt);
    setCopiedMsg(label);
    window.setTimeout(() => setCopiedMsg(null), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-stone-900">AI &amp; Import Settings</h2>
            <p className="text-xs text-stone-500">
              Primary route uses Gemini Cloud; Local Ollama is ready whenever you want private
              on-device extraction.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Default provider */}
          <div>
            <div className="text-xs font-bold text-stone-700">Default AI Provider</div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'gemini', label: 'Gemini Cloud', icon: KeyRound },
                  { id: 'ollama', label: 'Local Ollama', icon: Server },
                ] as const
              ).map((p) => {
                const Icon = p.icon;
                const active = defaultProvider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setDefaultProvider(p.id)}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                      active
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                        : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          {testResult && (
            <div
              className={`flex items-start justify-between gap-2 rounded-xl border p-3 text-xs ${
                testResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-red-200 bg-red-50 text-red-800'
              }`}
            >
              <div className="flex items-start gap-2">
                {testResult.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                )}
                <div className="whitespace-pre-wrap break-words">
                  <span className="font-semibold uppercase">{testResult.provider}:</span>{' '}
                  {testResult.message}
                </div>
              </div>
              {!testResult.ok && (
                <button
                  type="button"
                  onClick={() => copyText(testResult.message, 'Error details')}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-red-200 bg-white px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-100"
                >
                  <Copy className="h-3 w-3" /> Copy
                </button>
              )}
            </div>
          )}

          {/* GEMINI CLOUD */}
          <section className="space-y-3 rounded-2xl border border-stone-200 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-stone-900">1. Gemini Cloud API (Primary)</h3>
              <button
                type="button"
                disabled={testing === 'gemini'}
                onClick={() => handleTest('gemini')}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                {testing === 'gemini' && <Loader2 className="h-3 w-3 animate-spin" />}
                Test Gemini
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs">
                <span className="font-medium text-stone-600">Authentication Mode</span>
                <select
                  value={geminiAuthMode}
                  onChange={(e) => setGeminiAuthMode(e.target.value as GeminiAuthMode)}
                  className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-2.5 py-2 text-xs"
                >
                  <option value="api_key">Gemini API Key</option>
                  <option value="google_oauth">Google Account Sign-In (OAuth 2.0)</option>
                </select>
              </label>

              <label className="block text-xs">
                <span className="font-medium text-stone-600">Gemini Model</span>
                <input
                  type="text"
                  list="gemini-models-list"
                  value={geminiModel}
                  onChange={(e) => setGeminiModel(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-200 px-2.5 py-2 text-xs"
                />
                <datalist id="gemini-models-list">
                  <option value="gemini-2.5-flash" />
                  <option value="gemini-2.5-pro" />
                  <option value="gemini-2.0-flash" />
                </datalist>
              </label>
            </div>

            {geminiAuthMode === 'api_key' ? (
              <div className="flex items-end gap-2">
                <label className="block flex-1 text-xs">
                  <span className="font-medium text-stone-600">Gemini API Key</span>
                  <input
                    type="password"
                    value={geminiApiKeyInput}
                    onChange={(e) => {
                      setGeminiApiKeyInput(e.target.value);
                      setClearGeminiKey(false);
                    }}
                    placeholder={
                      settings?.hasGeminiApiKey && !clearGeminiKey
                        ? `Saved (${settings.geminiKeyHint}) — enter to replace`
                        : 'AIza...'
                    }
                    className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs"
                  />
                </label>
                {settings?.hasGeminiApiKey && (
                  <button
                    type="button"
                    onClick={() => {
                      setClearGeminiKey(true);
                      setGeminiApiKeyInput('');
                    }}
                    className="rounded-xl border border-stone-200 px-3 py-2 text-xs text-stone-600 hover:bg-red-50 hover:text-red-600"
                  >
                    Clear
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2.5 rounded-xl bg-stone-50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {settings?.googleConnected ? (
                    <div className="flex items-center gap-2 text-xs text-emerald-800">
                      <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                      <span>
                        Connected as <strong>{settings.googleEmail || 'Google Account'}</strong>
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs text-stone-600">
                      Connect your Google account via OAuth 2.0 (Cloud Console Desktop/Web Client).
                    </span>
                  )}

                  {settings?.googleConnected ? (
                    <button
                      type="button"
                      onClick={handleGoogleDisconnect}
                      className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                    >
                      Disconnect
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      Sign in with Google
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="block text-xs">
                    <span className="font-medium text-stone-600">OAuth Client ID</span>
                    <input
                      type="text"
                      value={googleClientId}
                      onChange={(e) => setGoogleClientId(e.target.value)}
                      placeholder="xxx.apps.googleusercontent.com"
                      className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="font-medium text-stone-600">OAuth Client Secret</span>
                    <input
                      type="password"
                      value={googleClientSecretInput}
                      onChange={(e) => setGoogleClientSecretInput(e.target.value)}
                      placeholder={settings?.hasGoogleClientSecret ? 'Saved — enter to replace' : 'GOCSPX-...'}
                      className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </label>
                </div>

                <div className="flex items-end gap-2">
                  <label className="block flex-1 text-xs">
                    <span className="font-medium text-stone-600">Authorized Redirect URI</span>
                    <input
                      type="text"
                      value={googleRedirectUri}
                      onChange={(e) => setGoogleRedirectUri(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => copyText(googleRedirectUri, 'Redirect URI')}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-stone-600 hover:bg-stone-100"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* LOCAL OLLAMA */}
          <section className="space-y-3 rounded-2xl border border-stone-200 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-stone-900">2. Local Ollama / Local LLM</h3>
              <button
                type="button"
                disabled={testing === 'ollama'}
                onClick={() => handleTest('ollama')}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                {testing === 'ollama' && <Loader2 className="h-3 w-3 animate-spin" />}
                Test Ollama
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs">
                <span className="font-medium text-stone-600">Ollama Base URL</span>
                <input
                  type="text"
                  value={ollamaBaseUrl}
                  onChange={(e) => setOllamaBaseUrl(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-200 px-2.5 py-2 text-xs"
                />
              </label>

              <div className="block text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-stone-600">Ollama Model</span>
                  <button
                    type="button"
                    onClick={handleFetchOllamaModels}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 hover:underline"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingOllama ? 'animate-spin' : ''}`} />
                    Refresh Models
                  </button>
                </div>
                <input
                  type="text"
                  list="ollama-models-list"
                  value={ollamaModel}
                  onChange={(e) => setOllamaModel(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-stone-200 px-2.5 py-2 text-xs"
                />
                <datalist id="ollama-models-list">
                  {ollamaModels.map((m) => (
                    <option key={m.name} value={m.name} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="flex items-end gap-2">
              <label className="block flex-1 text-xs">
                <span className="font-medium text-stone-600">
                  API Key (Optional — for Open WebUI, LiteLLM, or authenticated Ollama proxies)
                </span>
                <input
                  type="password"
                  value={ollamaApiKeyInput}
                  onChange={(e) => {
                    setOllamaApiKeyInput(e.target.value);
                    setClearOllamaKey(false);
                  }}
                  placeholder={
                    settings?.hasOllamaApiKey && !clearOllamaKey
                      ? `Saved (${settings.ollamaKeyHint}) — enter to replace`
                      : 'Leave empty for unauthenticated local Ollama'
                  }
                  className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs"
                />
              </label>
              {settings?.hasOllamaApiKey && (
                <button
                  type="button"
                  onClick={() => {
                    setClearOllamaKey(true);
                    setOllamaApiKeyInput('');
                  }}
                  className="rounded-xl border border-stone-200 px-3 py-2 text-xs text-stone-600 hover:bg-red-50 hover:text-red-600"
                >
                  Clear
                </button>
              )}
            </div>
          </section>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  const txt = await api.getDiagnosticsLog();
                  copyText(txt, 'Diagnostics log');
                } catch {
                  copyText('Failed to load diagnostics log', 'Error');
                }
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-50"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Diagnostics Log
            </button>
            <span className="text-xs text-emerald-700">
              {copiedMsg ? `${copiedMsg} copied!` : ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              Close
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                await handleSave();
                onClose();
              }}
              className="rounded-xl bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
