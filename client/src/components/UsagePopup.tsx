import { useEffect } from 'react';
import { Clock, Coins, Cpu, Sparkles, X } from 'lucide-react';
import type { AIUsageSummary } from '@recipes/shared';

interface UsagePopupProps {
  recipeTitle: string;
  usage: AIUsageSummary;
  onClose: () => void;
}

function formatNum(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return v.toLocaleString();
}

function formatProviderName(provider: AIUsageSummary['provider']): string {
  if (provider === 'gemini') return 'Gemini Cloud API';
  if (provider === 'ollama') return 'Local Ollama';
  if (provider === 'scraper') return 'Web Scraper';
  return 'AI Provider';
}

export function UsagePopup({ recipeTitle, usage, onClose }: UsagePopupProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const hasCredits = usage.credits != null && Number.isFinite(usage.credits);
  const durationStr =
    usage.durationMs != null
      ? usage.durationMs >= 1000
        ? `${(usage.durationMs / 1000).toFixed(1)}s`
        : `${usage.durationMs}ms`
      : '—';

  const costBadge =
    usage.estimatedCostUsd === 0
      ? 'Free / Local'
      : usage.estimatedCostUsd != null
        ? `~$${usage.estimatedCostUsd.toFixed(4)} est.`
        : null;

  return (
    <div
      onClick={onClose}
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="usage-popup-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-stone-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
              {hasCredits ? <Coins className="h-5 w-5" /> : <Sparkles className="h-5 w-5" />}
            </span>
            <div>
              <h2 id="usage-popup-title" className="text-base font-bold text-stone-900">
                Recipe Creation Credits &amp; Usage
              </h2>
              <p className="line-clamp-1 text-xs text-stone-500">{recipeTitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            aria-label="Close popup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Provider & Model pills */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-2.5 py-1 text-xs font-semibold text-stone-800">
              <Cpu className="h-3.5 w-3.5 text-emerald-700" />
              {formatProviderName(usage.provider)}
            </span>
            {usage.model && (
              <span className="rounded-full border border-stone-200 bg-white px-2.5 py-1 font-mono text-[11px] text-stone-600">
                {usage.model}
              </span>
            )}
            {costBadge && (
              <span className="ml-auto rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                {costBadge}
              </span>
            )}
          </div>

          {/* Primary Headline Metric */}
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-center">
            {hasCredits ? (
              <>
                <div className="text-xs font-semibold tracking-wide text-emerald-800 uppercase">
                  Credits Used
                </div>
                <div className="mt-1 text-3xl font-extrabold text-emerald-950">
                  {formatNum(usage.credits)}
                </div>
                {usage.totalTokens != null && (
                  <div className="mt-1 text-xs text-emerald-800">
                    {formatNum(usage.totalTokens)} total tokens
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="text-xs font-semibold tracking-wide text-emerald-800 uppercase">
                  Total Tokens Used
                </div>
                <div className="mt-1 text-3xl font-extrabold text-emerald-950">
                  {formatNum(usage.totalTokens)}
                </div>
                <div className="mt-1 text-xs text-emerald-800">
                  {usage.estimatedCostUsd != null
                    ? `Estimated API cost: ~$${usage.estimatedCostUsd.toFixed(4)}`
                    : 'Token usage summary'}
                </div>
              </>
            )}
          </div>

          {/* Detailed Breakdown Grid */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2">
              <div className="text-[11px] font-medium text-stone-500">Input Tokens</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-stone-900">
                {formatNum(usage.inputTokens)}
              </div>
            </div>
            <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2">
              <div className="text-[11px] font-medium text-stone-500">Output Tokens</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-stone-900">
                {formatNum(usage.outputTokens)}
              </div>
            </div>
            <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2">
              <div className="text-[11px] font-medium text-stone-500">Thinking Tokens</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-stone-900">
                {formatNum(usage.thinkingTokens)}
              </div>
            </div>
            <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2">
              <div className="text-[11px] font-medium text-stone-500">Cache Read</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-stone-900">
                {formatNum(usage.cacheReadTokens)}
              </div>
            </div>
            <div className="col-span-2 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 sm:col-span-2">
              <div className="flex items-center gap-1 text-[11px] font-medium text-stone-500">
                <Clock className="h-3 w-3" /> Processing Time
              </div>
              <div className="mt-0.5 font-mono text-sm font-bold text-stone-900">{durationStr}</div>
            </div>
          </div>

          {usage.note && (
            <p className="rounded-xl border border-stone-100 bg-stone-50 px-3 py-2 text-[11px] leading-relaxed text-stone-600">
              {usage.note}
            </p>
          )}
        </div>

        <div className="flex justify-end border-t border-stone-100 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
