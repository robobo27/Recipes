import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardType,
  Copy,
  Download,
  FileEdit,
  Globe,
  History,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Settings,
  Sparkles,
  Terminal,
  Upload,
  X,
  Youtube,
} from 'lucide-react';
import type {
  AIUsageSummary,
  ImportJob,
  ImportProviderChoice,
  PublicAISettings,
  SourceType,
} from '@recipes/shared';
import { api } from '../api/client.ts';

interface ImportModalProps {
  settings: PublicAISettings | null;
  onClose: () => void;
  onManualEntry: () => void;
  onRecipeCreated: (recipeId: string, aiUsage?: AIUsageSummary | null) => void;
  onOpenSettings: () => void;
}

type TabId = 'photo' | 'url' | 'text' | 'manual';

type DetectedUrlKind = 'youtube' | 'facebook' | 'website' | null;

function detectUrlKind(rawUrl: string): DetectedUrlKind {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    const bareHost = host.replace(/^www\./, '');
    if (
      bareHost === 'youtu.be' ||
      bareHost === 'youtube.com' ||
      bareHost === 'm.youtube.com' ||
      bareHost === 'youtube-nocookie.com'
    ) {
      return 'youtube';
    }
    if (
      host === 'facebook.com' ||
      host.endsWith('.facebook.com') ||
      host === 'fb.watch' ||
      host.endsWith('.fb.watch')
    ) {
      return 'facebook';
    }
    return 'website';
  } catch {
    return null;
  }
}

async function optimizePhotoForUpload(
  file: File,
  maxDim = 2400,
  quality = 0.9
): Promise<File> {
  try {
    let width = 0;
    let height = 0;
    let drawSource: CanvasImageSource | null = null;
    let cleanup: (() => void) | null = null;

    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      width = img.naturalWidth;
      height = img.naturalHeight;
      drawSource = img;
      cleanup = () => URL.revokeObjectURL(url);
    } catch {
      if (typeof createImageBitmap === 'function') {
        const bitmap = await createImageBitmap(file);
        width = bitmap.width;
        height = bitmap.height;
        drawSource = bitmap;
        cleanup = () => bitmap.close();
      }
    }

    try {
      if (!drawSource || width <= 0 || height <= 0) return file;
      const largest = Math.max(width, height);
      if (largest <= maxDim && file.size <= 1.5 * 1024 * 1024) {
        return file;
      }
      const ratio = largest > maxDim ? maxDim / largest : 1;
      const targetW = Math.max(1, Math.round(width * ratio));
      const targetH = Math.max(1, Math.round(height * ratio));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(drawSource, 0, 0, targetW, targetH);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
      );
      if (!blob) return file;

      const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
      return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
    } finally {
      cleanup?.();
    }
  } catch {
    return file;
  }
}

async function loadImageSource(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
} | null> {
  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      return {
        source: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        cleanup: () => URL.revokeObjectURL(url),
      };
    }
    URL.revokeObjectURL(url);
  } catch {
    // Fallback to createImageBitmap
  }
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    if (bitmap.width > 0 && bitmap.height > 0) {
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    }
    bitmap.close();
  }
  return null;
}

async function slicePhotoIntoThreeBands(
  file: File,
  photoIndex: number,
  maxBandWidth = 1400,
  quality = 0.88
): Promise<File[]> {
  try {
    const loaded = await loadImageSource(file);
    if (!loaded) return [file];
    try {
      const { source, width, height } = loaded;
      // Only slice portrait/tall pages; landscape/short photos stay single-image
      if (height < 700 || height / width < 1.15) {
        return [file];
      }

      const bandHeight = Math.round(height * 0.4);
      const starts = [0, Math.round(height * 0.3), height - bandHeight];
      const labels = ['top', 'mid', 'bot'];
      const scale = width > maxBandWidth ? maxBandWidth / width : 1;
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(bandHeight * scale));

      const bands: File[] = [];
      for (let i = 0; i < 3; i++) {
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return [file];
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(source, 0, starts[i], width, bandHeight, 0, 0, targetW, targetH);

        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
        );
        if (!blob) return [file];
        bands.push(
          new File([blob], `page${photoIndex + 1}-${labels[i]}.jpg`, { type: 'image/jpeg' })
        );
      }
      return bands;
    } finally {
      loaded.cleanup();
    }
  } catch {
    return [file];
  }
}

const MAX_PHOTOS = 6;

export function ImportModal({
  settings,
  onClose,
  onManualEntry,
  onRecipeCreated,
  onOpenSettings,
}: ImportModalProps) {
  const [tab, setTab] = useState<TabId>('photo');
  const [provider, setProvider] = useState<ImportProviderChoice>(
    settings?.defaultProvider || 'gemini'
  );
  const [photos, setPhotos] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);

  const photoPreviews = useMemo(
    () => photos.map((file) => ({ file, url: URL.createObjectURL(file) })),
    [photos]
  );

  useEffect(() => {
    return () => {
      for (const p of photoPreviews) URL.revokeObjectURL(p.url);
    };
  }, [photoPreviews]);

  const appendPhotos = (incoming: FileList | File[] | null, inputEl?: HTMLInputElement | null) => {
    if (!incoming || incoming.length === 0) return;
    const list = Array.from(incoming).filter((f) => !f.type || f.type.startsWith('image/'));
    if (list.length === 0) return;

    setPhotos((prev) => {
      if (prev.length >= MAX_PHOTOS) return prev;
      const usedNames = new Set(prev.map((f) => f.name));
      const next = [...prev];
      for (const file of list) {
        if (next.length >= MAX_PHOTOS) break;
        let finalFile = file;
        if (usedNames.has(file.name)) {
          const extMatch = file.name.match(/(\.[^.]+)$/);
          const ext = extMatch ? extMatch[1] : '.jpg';
          const base = file.name.slice(0, file.name.length - ext.length) || 'photo';
          let idx = next.length + 1;
          let candidate = `${base}-${idx}${ext}`;
          while (usedNames.has(candidate)) {
            idx++;
            candidate = `${base}-${idx}${ext}`;
          }
          finalFile = new File([file], candidate, {
            type: file.type || 'image/jpeg',
            lastModified: file.lastModified,
          });
        }
        usedNames.add(finalFile.name);
        next.push(finalFile);
      }
      return next;
    });

    if (inputEl) {
      inputEl.value = '';
    }
  };
  const [url, setUrl] = useState('');
  const urlKind = useMemo(() => (tab === 'url' ? detectUrlKind(url) : null), [tab, url]);
  const [rawText, setRawText] = useState('');
  const [notes, setNotes] = useState('');

  const [job, setJob] = useState<ImportJob | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showLogs, setShowLogs] = useState(false);
  const [copiedLogId, setCopiedLogId] = useState<string | null>(null);
  const [recentJobs, setRecentJobs] = useState<ImportJob[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [selectedHistoryJobId, setSelectedHistoryJobId] = useState<string | null>(null);

  useEffect(() => {
    void api.listImportJobs().then(setRecentJobs).catch(() => {});
  }, []);

  useEffect(() => {
    if (job?.status === 'failed') {
      setShowLogs(true);
      void api.listImportJobs().then(setRecentJobs).catch(() => {});
    }
  }, [job?.status]);

  const copyJobLog = async (targetJob: ImportJob | null, fallbackErr?: string | null) => {
    let text = '';
    if (targetJob) {
      try {
        text = await api.getImportJobLog(targetJob.id);
      } catch {
        text = [
          `Job ${targetJob.id} (${targetJob.status})`,
          `Provider: ${targetJob.provider} | Source: ${targetJob.sourceType}`,
          `Error: ${targetJob.error || fallbackErr || 'none'}`,
          '',
          ...(targetJob.logs || []),
        ].join('\n');
      }
    } else if (fallbackErr) {
      text = `Import submission error (${provider} / ${tab}):\n${fallbackErr}`;
    }
    if (!text) return;
    await navigator.clipboard?.writeText(text).catch(() => {});
    const marker = targetJob?.id || 'inline';
    setCopiedLogId(marker);
    window.setTimeout(() => setCopiedLogId((cur) => (cur === marker ? null : cur)), 2000);
  };

  useEffect(() => {
    if (settings?.defaultProvider && tab !== 'url') {
      setProvider(settings.defaultProvider);
    }
  }, [settings?.defaultProvider, tab]);

  useEffect(() => {
    if (provider === 'scraper' && (urlKind === 'youtube' || urlKind === 'facebook')) {
      setProvider(settings?.defaultProvider || 'gemini');
    }
  }, [provider, urlKind, settings?.defaultProvider]);

  // Poll active import job
  useEffect(() => {
    if (!job || job.status === 'completed' || job.status === 'failed') return;
    const id = window.setInterval(async () => {
      try {
        const updated = await api.getImportJob(job.id);
        setJob(updated);
        if (updated.status === 'completed' && updated.recipeId) {
          window.clearInterval(id);
          window.setTimeout(() => onRecipeCreated(updated.recipeId!, updated.aiUsage), 350);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [job, onRecipeCreated]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (tab === 'manual') {
      onManualEntry();
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const sourceType: SourceType = tab === 'url' && urlKind === 'youtube' ? 'youtube' : tab;
      const preparedPhotos =
        tab === 'photo'
          ? await Promise.all(photos.map((f) => optimizePhotoForUpload(f)))
          : undefined;
      const ocrBands =
        tab === 'photo' && provider === 'ollama' && preparedPhotos && preparedPhotos.length > 0
          ? (
              await Promise.all(
                preparedPhotos.map((f, idx) => slicePhotoIntoThreeBands(f, idx))
              )
            ).flat()
          : undefined;
      const res = await api.startImport({
        sourceType,
        provider,
        url: tab === 'url' ? url : undefined,
        rawText: tab === 'text' ? rawText : undefined,
        notes: notes.trim() || undefined,
        photos: preparedPhotos,
        ocrBands: ocrBands && ocrBands.length > 0 ? ocrBands : undefined,
      });
      setJob(res.job);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const tabs: Array<{ id: TabId; label: string; icon: typeof ImageIcon }> = [
    { id: 'photo', label: 'Photo(s)', icon: ImageIcon },
    { id: 'url', label: 'Link / URL', icon: Globe },
    { id: 'text', label: 'Paste Text', icon: ClipboardType },
    { id: 'manual', label: 'Manual Entry', icon: FileEdit },
  ];

  const isRunning = Boolean(job && job.status !== 'completed' && job.status !== 'failed');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-stone-900">Add a New Recipe</h2>
            <p className="text-xs text-stone-500">
              AI extracts ingredients, dual units, instructions, and builds the summary diagram.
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

        <div className="flex flex-wrap gap-1 border-b border-stone-100 bg-stone-50/70 px-5 py-2.5">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                disabled={isRunning}
                onClick={() => {
                  setTab(t.id);
                  setError(null);
                  setJob(null);
                  if (t.id !== 'url' && provider === 'scraper') {
                    setProvider(settings?.defaultProvider || 'gemini');
                  }
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-stone-600 hover:bg-white hover:text-stone-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {tab === 'manual' ? (
            <div className="rounded-xl border border-stone-200 bg-stone-50 p-6 text-center">
              <FileEdit className="mx-auto h-8 w-8 text-emerald-700" />
              <h3 className="mt-2 text-base font-bold text-stone-900">Create Recipe Manually</h3>
              <p className="mt-1 text-xs text-stone-500">
                Enter ingredients with dual US/metric auto-conversion, write steps, and auto-build
                or customize the Cooking-for-Engineers diagram.
              </p>
              <button
                type="button"
                onClick={onManualEntry}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                Open Manual Recipe Editor
              </button>
            </div>
          ) : (
            <>
              {tab === 'photo' && (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    appendPhotos(e.dataTransfer.files);
                  }}
                  className="space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-stone-700">
                      Recipe Photos ({photos.length}/{MAX_PHOTOS})
                    </label>
                    {photos.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPhotos([])}
                        className="text-[11px] font-medium text-stone-500 hover:text-red-600"
                      >
                        Clear all
                      </button>
                    )}
                  </div>

                  <div
                    className={`rounded-xl border-2 border-dashed p-3.5 transition ${
                      dragOver
                        ? 'border-emerald-600 bg-emerald-50/40'
                        : 'border-stone-300 bg-stone-50'
                    }`}
                  >
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <label
                        className={`flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-xs font-semibold text-emerald-800 shadow-2xs transition ${
                          photos.length >= MAX_PHOTOS
                            ? 'cursor-not-allowed opacity-50'
                            : 'cursor-pointer hover:border-emerald-500 hover:bg-emerald-50'
                        }`}
                      >
                        <Camera className="h-4 w-4 shrink-0" />
                        <span>{photos.length > 0 ? 'Take Another Photo' : 'Take Photo'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          disabled={photos.length >= MAX_PHOTOS}
                          onChange={(e) => appendPhotos(e.target.files, e.currentTarget)}
                          className="hidden"
                        />
                      </label>

                      <label
                        className={`flex items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-3 text-xs font-semibold text-stone-700 shadow-2xs transition ${
                          photos.length >= MAX_PHOTOS
                            ? 'cursor-not-allowed opacity-50'
                            : 'cursor-pointer hover:border-emerald-500 hover:bg-stone-50'
                        }`}
                      >
                        <Upload className="h-4 w-4 shrink-0" />
                        <span>Choose from Device</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          disabled={photos.length >= MAX_PHOTOS}
                          onChange={(e) => appendPhotos(e.target.files, e.currentTarget)}
                          className="hidden"
                        />
                      </label>
                    </div>
                    <p className="mt-2 text-center text-[11px] text-stone-400">
                      Take multiple camera shots one after another (e.g., front &amp; back of a
                      card) or drop up to {MAX_PHOTOS} images here.
                    </p>
                  </div>

                  {photoPreviews.length > 0 && (
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                      {photoPreviews.map(({ file, url: previewUrl }, i) => (
                        <div
                          key={`${file.name}-${i}`}
                          className="group relative overflow-hidden rounded-xl border border-stone-200 bg-white shadow-2xs"
                        >
                          <img
                            src={previewUrl}
                            alt={`Page ${i + 1}: ${file.name}`}
                            className="h-20 w-full object-cover"
                          />
                          <span className="absolute top-1 left-1 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            #{i + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => setPhotos((p) => p.filter((_, idx) => idx !== i))}
                            title={`Remove ${file.name}`}
                            className="absolute top-1 right-1 rounded-full bg-black/65 p-1 text-white transition hover:bg-red-600"
                          >
                            <X className="h-3 w-3" />
                          </button>
                          <div className="truncate border-t border-stone-100 px-1.5 py-1 text-[10px] text-stone-600">
                            {file.size / (1024 * 1024) >= 1
                              ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
                              : `${Math.max(1, Math.round(file.size / 1024))} KB`}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === 'url' && (
                <div>
                  <label className="block text-xs font-semibold text-stone-700">
                    Recipe or Video URL
                  </label>
                  <input
                    type="url"
                    required
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://www.seriouseats.com/..., YouTube, or Facebook link"
                    className="mt-1.5 w-full rounded-xl border border-stone-200 px-3 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                  />
                  {urlKind === 'youtube' ? (
                    <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-red-700">
                      <Youtube className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        YouTube video detected — fetches title, description, thumbnail, and
                        captions (plus direct video context on Gemini Cloud).
                      </span>
                    </p>
                  ) : urlKind === 'facebook' ? (
                    <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-blue-700">
                      <Globe className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        Facebook video/Reel detected — extracts public title, video summary,
                        caption, and thumbnail.
                      </span>
                    </p>
                  ) : (
                    <p className="mt-1 text-[11px] text-stone-500">
                      Paste any recipe website, YouTube video, or public Facebook Reel/video link.
                    </p>
                  )}
                </div>
              )}

              {tab === 'text' && (
                <div>
                  <label className="block text-xs font-semibold text-stone-700">
                    Paste Recipe Text or Notes
                  </label>
                  <textarea
                    rows={6}
                    required
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    placeholder="Paste ingredients and instructions here..."
                    className="mt-1.5 w-full rounded-xl border border-stone-200 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-stone-700">
                      AI Processing Route
                    </label>
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="text-[11px] font-medium text-emerald-700 hover:underline"
                    >
                      Configure
                    </button>
                  </div>
                  <select
                    value={provider}
                    onChange={(e) => setProvider(e.target.value as ImportProviderChoice)}
                    className="mt-1 w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-800 focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="gemini">
                      Gemini Cloud API ({settings?.geminiModel || 'gemini-2.5-flash'})
                    </option>
                    <option value="ollama">
                      Local Ollama ({settings?.ollamaModel || 'gemma4:12b'})
                    </option>
                    {tab === 'url' && urlKind !== 'youtube' && urlKind !== 'facebook' && (
                      <option value="scraper">Fast Schema.org Scraper (No AI)</option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700">
                    Optional Notes / Tweaks
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. convert to weight, double batch..."
                    className="mt-1 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>

              {(error || job?.status === 'failed') && (
                <div className="space-y-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-900">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                      <div>
                        <div className="font-bold text-red-900">
                          Import failed ({job?.provider || provider})
                        </div>
                        <div className="mt-1 whitespace-pre-wrap break-words leading-relaxed text-red-800">
                          {error || job?.error || 'An unknown error occurred during import.'}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void copyJobLog(job, error)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-100"
                    >
                      <Copy className="h-3 w-3" />
                      {copiedLogId === (job?.id || 'inline') ? 'Copied Log!' : 'Copy Log'}
                    </button>

                    {job && (
                      <a
                        href={`/api/import/jobs/${encodeURIComponent(job.id)}/log?download=1`}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-100"
                      >
                        <Download className="h-3 w-3" />
                        Download .log
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-100"
                    >
                      <Settings className="h-3 w-3" />
                      Open Settings
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setJob(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-100"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                  </div>
                </div>
              )}

              {job && job.status !== 'failed' && (
                <div className="flex items-center justify-between gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                  <div className="flex items-center gap-2.5">
                    {job.status === 'completed' ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                    ) : (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-emerald-700" />
                    )}
                    <div>
                      <div className="font-semibold capitalize">{job.status}</div>
                      <div>{job.stage}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowLogs((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                  >
                    <Terminal className="h-3 w-3" />
                    {showLogs ? 'Hide Log' : 'View Log'}
                  </button>
                </div>
              )}

              {job && (showLogs || job.status === 'failed') && (
                <div className="rounded-xl border border-stone-200 bg-stone-900 text-stone-100">
                  <div className="flex items-center justify-between border-b border-stone-800 px-3 py-1.5 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 font-mono text-stone-300">
                      <Terminal className="h-3 w-3" />
                      Diagnostic Log ({job.logs?.length || 0} lines)
                    </span>
                    <button
                      type="button"
                      onClick={() => void copyJobLog(job)}
                      className="inline-flex items-center gap-1 rounded bg-stone-800 px-2 py-0.5 text-[11px] text-stone-200 hover:bg-stone-700"
                    >
                      <Copy className="h-3 w-3" />
                      {copiedLogId === job.id ? 'Copied!' : 'Copy'}
                    </button>
                  </div>
                  <pre className="max-h-40 overflow-y-auto p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words">
                    {job.logs && job.logs.length > 0
                      ? job.logs.join('\n')
                      : `Job ${job.id} (${job.status}): ${job.error || job.stage}`}
                  </pre>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-stone-200 px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || isRunning}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {submitting || isRunning ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {isRunning ? 'Extracting...' : 'Extract & Build Recipe'}
                </button>
              </div>

              {recentJobs.length > 0 && (
                <div className="border-t border-stone-100 pt-3">
                  <button
                    type="button"
                    onClick={() => setShowHistory((v) => !v)}
                    className="flex w-full items-center justify-between text-xs font-medium text-stone-500 hover:text-stone-800"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <History className="h-3.5 w-3.5" />
                      Recent Import Logs ({recentJobs.length})
                    </span>
                    {showHistory ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>

                  {showHistory && (
                    <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto pr-1">
                      {recentJobs.slice(0, 8).map((hj) => {
                        const expanded = selectedHistoryJobId === hj.id;
                        return (
                          <div
                            key={hj.id}
                            className="rounded-lg border border-stone-200 bg-stone-50 p-2 text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedHistoryJobId(expanded ? null : hj.id)
                                }
                                className="flex flex-1 items-center gap-2 text-left"
                              >
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                    hj.status === 'failed'
                                      ? 'bg-red-100 text-red-700'
                                      : hj.status === 'completed'
                                        ? 'bg-emerald-100 text-emerald-700'
                                        : 'bg-stone-200 text-stone-700'
                                  }`}
                                >
                                  {hj.status}
                                </span>
                                <span className="font-medium text-stone-700">
                                  {hj.sourceType} via {hj.provider}
                                </span>
                                <span className="truncate text-stone-400">
                                  {new Date(hj.createdAt).toLocaleTimeString()}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void copyJobLog(hj)}
                                className="inline-flex items-center gap-1 rounded border border-stone-200 bg-white px-2 py-0.5 text-[10px] font-medium text-stone-700 hover:bg-stone-100"
                              >
                                <Copy className="h-2.5 w-2.5" />
                                {copiedLogId === hj.id ? 'Copied!' : 'Copy Log'}
                              </button>
                            </div>
                            {expanded && (
                              <pre className="mt-2 max-h-32 overflow-y-auto rounded bg-stone-900 p-2 font-mono text-[10px] whitespace-pre-wrap break-words text-stone-100">
                                {[
                                  hj.error ? `ERROR: ${hj.error}` : '',
                                  ...(hj.logs || []),
                                ]
                                  .filter(Boolean)
                                  .join('\n') || 'No detailed log entries recorded.'}
                              </pre>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </form>
      </div>
    </div>
  );
}
