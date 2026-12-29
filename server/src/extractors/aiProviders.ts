import http from 'node:http';
import https from 'node:https';
import { StringDecoder } from 'node:string_decoder';
import {
  estimateMetricFromUs,
  estimateUsFromMetric,
  normalizeRecipeDiagram,
  parseAiJsonObject,
  parseDurationMinutes,
  synthesizeDiagramFromSteps,
  type AIProviderId,
  type AISettings,
  type AIUsageSummary,
  type Ingredient,
  type Recipe,
  type RecipeDiagram,
  type RecipeStep,
  type SourceType,
} from '@recipes/shared';
import { normalizeOllamaBaseUrl } from '../db.js';
import { getValidGoogleAccessToken } from '../routes/auth.js';

export interface AIImageInput {
  filename: string;
  mimeType: string;
  base64: string;
}

export interface AIExtractInput {
  promptContext: string;
  images?: AIImageInput[];
  ocrBands?: AIImageInput[];
  youtubeUrl?: string;
  hasTranscript?: boolean;
  onLog?: (level: 'INFO' | 'WARN' | 'ERROR', msg: string) => void;
}

export function formatDetailedError(err: unknown, context?: string): string {
  const parts: string[] = [];
  if (context) parts.push(context);

  const visited = new Set<unknown>();
  let cur: unknown = err;
  while (cur && !visited.has(cur)) {
    visited.add(cur);
    if (cur instanceof Error) {
      const e = cur as Error & {
        code?: string;
        errno?: number;
        syscall?: string;
        address?: string;
        port?: number;
        cause?: unknown;
        errors?: unknown[];
      };
      const meta = [
        e.code ? `code=${e.code}` : '',
        e.syscall ? `syscall=${e.syscall}` : '',
        e.address ? `address=${e.address}${e.port ? `:${e.port}` : ''}` : '',
      ]
        .filter(Boolean)
        .join(' ');
      const line = meta ? `${e.message} (${meta})` : e.message;
      if (line && !parts.includes(line)) parts.push(line);

      if (Array.isArray(e.errors) && e.errors.length > 0 && !cur.cause) {
        cur = e.errors[0];
      } else {
        cur = e.cause;
      }
    } else if (typeof cur === 'object') {
      const o = cur as Record<string, unknown>;
      const meta = [
        o.code ? `code=${o.code}` : '',
        o.syscall ? `syscall=${o.syscall}` : '',
        o.address ? `address=${o.address}${o.port ? `:${o.port}` : ''}` : '',
        typeof o.message === 'string' ? o.message : '',
      ]
        .filter(Boolean)
        .join(' ');
      if (meta && !parts.includes(meta)) parts.push(meta);
      cur = o.cause;
    } else {
      const s = String(cur);
      if (s && !parts.includes(s)) parts.push(s);
      break;
    }
  }

  const joined = parts.join(' -> ');
  return joined || 'Unknown error';
}

export interface AIExtractResult {
  data: Record<string, unknown>;
  usage: AIUsageSummary;
}

export interface RecipeBuildDefaults {
  sourceType: SourceType;
  sourceUrl?: string | null;
  sourceAuthor?: string | null;
  imageUrl?: string | null;
  aiUsage?: AIUsageSummary | null;
  onLog?: (level: 'INFO' | 'WARN' | 'ERROR', msg: string) => void;
}

export const RECIPE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    description: { type: 'string' },
    servings: { type: 'number' },
    yieldText: { type: 'string' },
    prepTimeMinutes: { type: 'number', nullable: true },
    cookTimeMinutes: { type: 'number', nullable: true },
    totalTimeMinutes: { type: 'number', nullable: true },
    sourceAuthor: { type: 'string', nullable: true },
    tags: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string', nullable: true },
    ingredients: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          usQty: { type: 'number', nullable: true },
          usUnit: { type: 'string', nullable: true },
          usText: { type: 'string', nullable: true },
          metricQty: { type: 'number', nullable: true },
          metricUnit: { type: 'string', nullable: true },
          metricText: { type: 'string', nullable: true },
          prepNote: { type: 'string', nullable: true },
        },
        required: ['name'],
      },
    },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          number: { type: 'number' },
          text: { type: 'string' },
          durationMinutes: { type: 'number', nullable: true },
          temperature: { type: 'string', nullable: true },
        },
        required: ['number', 'text'],
      },
    },
    diagram: {
      type: 'object',
      properties: {
        prepHeaders: { type: 'array', items: { type: 'string' } },
        columnCount: { type: 'number' },
        operations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              col: { type: 'number' },
              rowStart: { type: 'number' },
              rowSpan: { type: 'number' },
              label: { type: 'string' },
              temperature: { type: 'string', nullable: true },
              duration: { type: 'string', nullable: true },
              stepNumber: { type: 'number', nullable: true },
            },
            required: ['col', 'rowStart', 'rowSpan', 'label'],
          },
        },
      },
      required: ['prepHeaders', 'columnCount', 'operations'],
    },
  },
  required: ['title', 'servings', 'ingredients', 'steps', 'diagram'],
};

function buildRecipePrompt(contextText: string, hasImages = false): string {
  const imageInstruction = hasImages
    ? '\n7. **Image Reading**: Extract all visible text, ingredients, measurements, temperatures, and steps from every attached recipe photo.'
    : '';
  return `You are an expert culinary editor and information designer specializing in Michael Chu's "Cooking for Engineers" Recipe Summary Table format.

Extract or structure the recipe from the provided source into a single JSON object matching the schema.

CRITICAL RULES:
1. **Dual Measurements**: For EVERY ingredient, provide BOTH US customary (usQty, usUnit) and metric (metricQty, metricUnit) measurements when applicable (e.g., 4 oz / 115 g, 1 cup / 200 g, 1/4 tsp. / 1.5 g, 350°F / 170°C). Keep ingredient "name" concise (e.g., "unsalted butter", "all-purpose flour") and put prep like "minced" or "room temperature" in "prepNote".
2. **Ingredient Ordering for Diagram**: Order the "ingredients" array deliberately so ingredients that are combined together at each stage sit in ADJACENT rows (no crossing lines!). For example: butter, sugar, vanilla, espresso, eggs, then dry ingredients (flour, cocoa, baking soda, salt).
3. **Cooking-for-Engineers Diagram ("diagram")**:
   - "prepHeaders": full-width top setup lines (pan prep, oven preheating with both °F and °C), e.g., ["Butter and flour an 8x8-in pan", "Preheat oven to 350°F (170°C)"].
   - "columnCount": number of sequential operation columns (typically 3 to 7).
   - "operations": array of culinary steps arranged left-to-right chronologically by "col" (0-based).
     - Each operation spans contiguous ingredient rows [rowStart .. rowStart + rowSpan - 1] (0-based).
     - When a previous operation's output combines with new adjacent ingredients in the next column, the new operation's rowStart/rowSpan MUST cover ALL combined rows!
     - Keep "label" terse lowercase verbs with line breaks for narrow columns, including dual temperature and duration inside heating/baking/cooking cells (e.g., "melt", "mix", "fold\\nin", "bake\\n350°F\\n(170°C)\\n30 to 40\\nmin").
     - NEVER overlap two operations in the same column ("col").
     - Set "stepNumber" to the matching 1-based step number.
4. **Instructions ("steps")**: Clear, numbered steps matching the diagram sequence.
5. **Strict Source Fidelity (No Hallucination)**: For social video / webpage sources, extract the posted recipe from **Video Description / Posted Recipe / Post Caption** first, and cross-reference **Spoken Captions / Transcript** for any extra quantities, temperatures, timings, or steps mentioned in the video. NEVER invent or fabricate an unrelated recipe if the source material does not actually contain recipe information—return empty "ingredients": [] and "steps": [] instead.
6. Return ONLY valid JSON (no markdown fences or commentary).${imageInstruction}

SOURCE MATERIAL:
${contextText}`;
}

export function extractJsonObjectFromText(raw: string): Record<string, unknown> {
  const parsed = parseAiJsonObject(raw);
  return unwrapKnownEnvelopes(parsed);
}

function unwrapKnownEnvelopes(obj: Record<string, unknown>): Record<string, unknown> {
  if (obj.status === 'ERROR') {
    throw new Error(typeof obj.error === 'string' ? obj.error : 'AI CLI returned ERROR status');
  }
  if (obj.structured_output && typeof obj.structured_output === 'object') {
    return obj.structured_output as Record<string, unknown>;
  }
  if (typeof obj.response === 'string' && obj.response.trim()) {
    return extractJsonObjectFromText(obj.response);
  }
  if (obj.response && typeof obj.response === 'object') {
    return obj.response as Record<string, unknown>;
  }
  if (typeof obj.result === 'string' && obj.result.trim()) {
    return extractJsonObjectFromText(obj.result);
  }
  if (obj.result && typeof obj.result === 'object') {
    return obj.result as Record<string, unknown>;
  }
  return obj;
}

function estimateGeminiCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number
): number | null {
  const m = model.toLowerCase();
  let inPerM = 0.15;
  let outPerM = 0.6;
  if (m.includes('pro')) {
    inPerM = 1.25;
    outPerM = 10.0;
  } else if (m.includes('2.0-flash')) {
    inPerM = 0.1;
    outPerM = 0.4;
  }
  const usd = (inputTokens / 1_000_000) * inPerM + (outputTokens / 1_000_000) * outPerM;
  return Math.round(usd * 100000) / 100000;
}

async function callGeminiCloud(
  input: AIExtractInput,
  settings: AISettings
): Promise<AIExtractResult> {
  const started = Date.now();
  const model = (settings.geminiModel || 'gemini-2.5-flash').trim();
  const prompt = buildRecipePrompt(input.promptContext, Boolean(input.images?.length));

  const buildRequestParts = (includeYoutubeFileData: boolean) => {
    const parts: Array<Record<string, unknown>> = [{ text: prompt }];
    if (includeYoutubeFileData && input.youtubeUrl) {
      parts.push({ fileData: { fileUri: input.youtubeUrl } });
    }
    if (input.images && input.images.length > 0) {
      for (const img of input.images) {
        parts.push({
          inlineData: {
            mimeType: img.mimeType || 'image/jpeg',
            data: img.base64,
          },
        });
      }
    }
    return parts;
  };

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };

  if (settings.geminiAuthMode === 'google_oauth') {
    const token = await getValidGoogleAccessToken();
    headers['Authorization'] = `Bearer ${token}`;
  } else {
    const apiKey = settings.geminiApiKey?.trim();
    if (!apiKey) {
      throw new Error(
        'Gemini API key is not configured. Add it in Settings or switch to Google Sign-In / Local Ollama.'
      );
    }
    headers['x-goog-api-key'] = apiKey;
  }

  const doCall = async (useYoutubeFileData: boolean) => {
    const body = {
      contents: [{ role: 'user', parts: buildRequestParts(useYoutubeFileData) }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: RECIPE_JSON_SCHEMA,
      },
    };
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    });
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        thoughtsTokenCount?: number;
        cachedContentTokenCount?: number;
        totalTokenCount?: number;
      };
      error?: { message?: string; status?: string };
    };
    return { res, json };
  };

  const tryYoutubeFile = Boolean(input.youtubeUrl && !input.hasTranscript);
  input.onLog?.('INFO', `Calling Gemini API (model=${model}, auth=${settings.geminiAuthMode}, youtubeFileData=${tryYoutubeFile})`);

  let res: Response;
  let json: {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      thoughtsTokenCount?: number;
      cachedContentTokenCount?: number;
      totalTokenCount?: number;
    };
    error?: { message?: string; status?: string };
  };
  try {
    ({ res, json } = await doCall(tryYoutubeFile));
    if (!res.ok && tryYoutubeFile) {
      input.onLog?.('WARN', `Gemini YouTube fileData failed (${res.status}), retrying text-only`);
      ({ res, json } = await doCall(false));
    }
  } catch (err) {
    throw new Error(formatDetailedError(err, 'Gemini API network failure'));
  }

  if (!res.ok) {
    throw new Error(
      `Gemini API error (${res.status}): ${json.error?.message || JSON.stringify(json).slice(0, 300)}`
    );
  }

  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n') || '';
  const data = extractJsonObjectFromText(text);
  const um = json.usageMetadata;
  const inputTokens = um?.promptTokenCount ?? null;
  const outputTokens = um?.candidatesTokenCount ?? null;
  const thinkingTokens = um?.thoughtsTokenCount ?? null;
  const cacheReadTokens = um?.cachedContentTokenCount ?? null;
  const totalTokens =
    um?.totalTokenCount ??
    (inputTokens != null || outputTokens != null ? (inputTokens || 0) + (outputTokens || 0) : null);

  return {
    data,
    usage: {
      provider: 'gemini',
      model,
      inputTokens,
      outputTokens,
      thinkingTokens,
      cacheReadTokens,
      totalTokens,
      credits: null,
      estimatedCostUsd:
        inputTokens != null && outputTokens != null
          ? estimateGeminiCostUsd(model, inputTokens, outputTokens + (thinkingTokens || 0))
          : null,
      durationMs: Date.now() - started,
      note:
        settings.geminiAuthMode === 'google_oauth'
          ? 'Google Account OAuth session'
          : 'Gemini Developer API',
    },
  };
}

const OLLAMA_JSON_TEMPLATE = `REQUIRED EXACT JSON STRUCTURE (use these exact camelCase key names):
{
  "title": "Recipe Title",
  "description": "Short 1-2 sentence summary",
  "servings": 4,
  "yieldText": "4 servings",
  "prepTimeMinutes": 10,
  "cookTimeMinutes": 25,
  "totalTimeMinutes": 35,
  "sourceAuthor": null,
  "tags": ["Dinner", "Weeknight"],
  "notes": "Optional tips or storage notes",
  "ingredients": [
    {
      "name": "unsalted butter",
      "usQty": 4,
      "usUnit": "oz",
      "usText": "4 oz",
      "metricQty": 115,
      "metricUnit": "g",
      "metricText": "115 g",
      "prepNote": null
    }
  ],
  "steps": [
    {
      "number": 1,
      "text": "Step instruction text",
      "durationMinutes": 10,
      "temperature": "350°F (170°C)"
    }
  ],
  "diagram": {
    "prepHeaders": ["Preheat oven to 350°F (170°C)"],
    "columnCount": 2,
    "operations": [
      {
        "col": 0,
        "rowStart": 0,
        "rowSpan": 1,
        "label": "melt",
        "temperature": null,
        "duration": null,
        "stepNumber": 1
      }
    ]
  }
}`;

export interface OllamaChatState {
  content: string;
  thinking: string;
  response: string;
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
  error?: string;
}

export function selectOllamaNumCtx(promptChars: number, hasImages: boolean): number {
  const envVal = Number(process.env.OLLAMA_NUM_CTX);
  if (Number.isFinite(envVal) && envVal >= 2048) {
    return Math.round(envVal);
  }
  const estimatedTokens = Math.ceil(promptChars / 3.5) + (hasImages ? 1500 : 0) + 4096;
  if (estimatedTokens <= 8192) return 8192;
  if (estimatedTokens <= 12288) return 12288;
  return 16384;
}

export function accumulateOllamaNdjsonLine(state: OllamaChatState, rawLine: string): boolean {
  const line = rawLine.trim();
  if (!line) return false;
  let obj: {
    message?: { content?: string; thinking?: string };
    response?: string;
    done_reason?: string;
    prompt_eval_count?: number;
    eval_count?: number;
    error?: string;
  };
  try {
    obj = JSON.parse(line) as typeof obj;
  } catch {
    return false;
  }

  let producedToken = false;
  if (typeof obj.message?.content === 'string' && obj.message.content.length > 0) {
    state.content += obj.message.content;
    producedToken = true;
  }
  if (typeof obj.message?.thinking === 'string' && obj.message.thinking.length > 0) {
    state.thinking += obj.message.thinking;
    producedToken = true;
  }
  if (typeof obj.response === 'string' && obj.response.length > 0) {
    state.response += obj.response;
    producedToken = true;
  }
  if (typeof obj.done_reason === 'string') state.done_reason = obj.done_reason;
  if (typeof obj.prompt_eval_count === 'number') state.prompt_eval_count = obj.prompt_eval_count;
  if (typeof obj.eval_count === 'number') state.eval_count = obj.eval_count;
  if (typeof obj.error === 'string' && obj.error) state.error = obj.error;
  return producedToken;
}

export interface OllamaRetryProfile {
  label: string;
  numCtx: number;
  numGpu: number;
}

export function isOllamaOutOfMemoryError(status: number, errorText: string): boolean {
  if (status > 0 && status < 500) return false;
  return /out of memory|cudaMalloc failed|unable to allocate (?:CUDA|GPU|Vulkan|Metal|ROCm)|failed to allocate .* buffer/i.test(
    errorText
  );
}

export function buildOllamaOomRetryPlan(numCtx: number): OllamaRetryProfile[] {
  return [
    {
      label: 'reduced context + partial GPU offload (num_gpu=24)',
      numCtx: Math.min(numCtx, 6144),
      numGpu: 24,
    },
    {
      label: 'CPU-only fallback (num_gpu=0)',
      numCtx: Math.min(numCtx, 4096),
      numGpu: 0,
    },
  ];
}

function parseOptionalNonNegInt(raw: string | undefined): number | undefined {
  if (!raw || !raw.trim()) return undefined;
  const n = Number(raw.trim());
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
}

function parsePositiveMs(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1000 ? Math.round(n) : fallback;
}

async function postOllamaChatStream(
  urlStr: string,
  headers: Record<string, string>,
  bodyObj: Record<string, unknown>,
  onFirstToken?: () => void
): Promise<{ status: number; ok: boolean; state: OllamaChatState; rawBody: string }> {
  const parsedUrl = new URL(urlStr);
  const client = parsedUrl.protocol === 'https:' ? https : http;
  const payload = JSON.stringify(bodyObj);

  const overallTimeoutMs = parsePositiveMs(process.env.OLLAMA_TIMEOUT_MS, 600_000);
  const idleTimeoutMs = parsePositiveMs(process.env.OLLAMA_IDLE_TIMEOUT_MS, 180_000);
  const firstTokenTimeoutMs = Math.min(overallTimeoutMs, Math.max(360_000, idleTimeoutMs));

  return new Promise((resolve, reject) => {
    let settled = false;
    let firstTokenFired = false;
    let overallTimer: NodeJS.Timeout | undefined;
    let firstTokenTimer: NodeJS.Timeout | undefined;
    let idleTimer: NodeJS.Timeout | undefined;

    const clearTimers = () => {
      if (overallTimer) clearTimeout(overallTimer);
      if (firstTokenTimer) clearTimeout(firstTokenTimer);
      if (idleTimer) clearTimeout(idleTimer);
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimers();
      reject(err);
    };

    const req = client.request(
      parsedUrl,
      {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Length': String(Buffer.byteLength(payload, 'utf8')),
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const ok = status >= 200 && status < 300;
        const decoder = new StringDecoder('utf8');
        let lineBuffer = '';
        let rawBody = '';
        const state: OllamaChatState = {
          content: '',
          thinking: '',
          response: '',
        };

        const resetIdleTimer = () => {
          if (idleTimer) clearTimeout(idleTimer);
          idleTimer = setTimeout(() => {
            const err = new Error(
              `Ollama stream stalled for ${Math.round(idleTimeoutMs / 1000)}s without receiving data`
            );
            req.destroy(err);
            fail(err);
          }, idleTimeoutMs);
        };

        const processLine = (line: string) => {
          const produced = accumulateOllamaNdjsonLine(state, line);
          if (produced && !firstTokenFired) {
            firstTokenFired = true;
            if (firstTokenTimer) {
              clearTimeout(firstTokenTimer);
              firstTokenTimer = undefined;
            }
            onFirstToken?.();
          }
        };

        res.on('data', (chunk: Buffer) => {
          resetIdleTimer();
          const text = decoder.write(chunk);
          if (!ok || rawBody.length < 4096) {
            rawBody += text;
          }
          lineBuffer += text;
          let nlIdx = lineBuffer.indexOf('\n');
          while (nlIdx !== -1) {
            const line = lineBuffer.slice(0, nlIdx);
            lineBuffer = lineBuffer.slice(nlIdx + 1);
            processLine(line);
            nlIdx = lineBuffer.indexOf('\n');
          }
        });

        res.on('end', () => {
          if (settled) return;
          const tail = decoder.end();
          if (tail) {
            if (!ok || rawBody.length < 4096) rawBody += tail;
            lineBuffer += tail;
          }
          if (lineBuffer.trim()) {
            processLine(lineBuffer);
          }
          settled = true;
          clearTimers();
          resolve({ status, ok, state, rawBody });
        });

        res.on('error', (err) => {
          fail(err instanceof Error ? err : new Error(String(err)));
        });
      }
    );

    overallTimer = setTimeout(() => {
      const err = new Error(
        `Ollama overall timeout after ${Math.round(overallTimeoutMs / 1000)}s`
      );
      req.destroy(err);
      fail(err);
    }, overallTimeoutMs);

    firstTokenTimer = setTimeout(() => {
      const err = new Error(
        `Ollama produced no response within ${Math.round(firstTokenTimeoutMs / 1000)}s`
      );
      req.destroy(err);
      fail(err);
    }, firstTokenTimeoutMs);

    req.on('error', (err) => {
      fail(err instanceof Error ? err : new Error(String(err)));
    });

    req.write(payload);
    req.end();
  });
}

export const OLLAMA_TRANSCRIPTION_PROMPT =
  'Transcribe ALL visible recipe text in this image verbatim. Preserve exact fractions, measurements, temperatures, ingredient names, step wording, and notes. Do not invent missing quantities or summarize. Output plain text only.';

export function buildOllamaBandTranscriptPrompt(
  baseContext: string,
  transcripts: Array<{ label: string; text: string }>
): string {
  const sections = transcripts
    .map((t) => `--- ${t.label} ---\n${t.text.trim()}`)
    .join('\n\n');
  return `${baseContext}

Verbatim OCR transcripts extracted from each overlapping photo section (adjacent bands overlap vertically by ~10% — merge and deduplicate repeated boundary lines into one clean recipe without duplicating ingredients or steps):

${sections}`;
}

async function callOllama(
  input: AIExtractInput,
  settings: AISettings
): Promise<AIExtractResult> {
  const started = Date.now();
  const baseUrl = normalizeOllamaBaseUrl(settings.ollamaBaseUrl);
  const model = (settings.ollamaModel || 'gemma4:12b').trim();
  const configuredNumGpu = parseOptionalNonNegInt(process.env.OLLAMA_NUM_GPU);

  const ollamaHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
  if (settings.ollamaApiKey?.trim()) {
    ollamaHeaders['Authorization'] = `Bearer ${settings.ollamaApiKey.trim()}`;
  }

  const postChat = async (
    messages: Array<Record<string, unknown>>,
    includeThinkFalse: boolean,
    opts: { numCtx: number; numGpu?: number; temperature?: number; format?: 'json'; numPredict?: number },
    onFirstToken?: () => void
  ) => {
    const numPredict = opts.numPredict ?? Math.min(6144, Math.floor(opts.numCtx * 0.5));
    const options: Record<string, unknown> = {
      temperature: opts.temperature ?? 0.2,
      num_ctx: opts.numCtx,
      num_predict: numPredict,
    };
    if (opts.numGpu !== undefined) {
      options.num_gpu = opts.numGpu;
    }
    const bodyObj: Record<string, unknown> = {
      model,
      stream: true,
      options,
      messages,
    };
    if (opts.format === 'json') {
      bodyObj.format = 'json';
    }
    if (includeThinkFalse) {
      bodyObj.think = false;
    }
    return postOllamaChatStream(`${baseUrl}/api/chat`, ollamaHeaders, bodyObj, onFirstToken);
  };

  let useThinkFalse = true;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let hasTokenCounts = false;

  const runWithFallback = async (
    messages: Array<Record<string, unknown>>,
    initialOpts: { numCtx: number; numGpu?: number; temperature?: number; format?: 'json'; numPredict?: number },
    onFirstToken?: () => void
  ) => {
    let active = initialOpts;
    const runThink = async (o: typeof initialOpts) => {
      let attemptRes = await postChat(messages, useThinkFalse, o, onFirstToken);
      if (useThinkFalse && attemptRes.status === 400 && /think/i.test(attemptRes.rawBody)) {
        input.onLog?.('WARN', `Model ${model} rejected think=false, retrying without think option`);
        useThinkFalse = false;
        attemptRes = await postChat(messages, false, o, onFirstToken);
      }
      return attemptRes;
    };

    let res = await runThink(active);
    const errText = res.state.error || res.rawBody;
    if ((!res.ok || res.state.error) && configuredNumGpu !== 0 && isOllamaOutOfMemoryError(res.status, errText)) {
      for (const profile of buildOllamaOomRetryPlan(initialOpts.numCtx)) {
        input.onLog?.(
          'WARN',
          `Ollama ran out of GPU VRAM; retrying with ${profile.label} (num_ctx=${profile.numCtx}, num_gpu=${profile.numGpu})`
        );
        active = { ...initialOpts, numCtx: profile.numCtx, numGpu: profile.numGpu };
        res = await runThink(active);
        const retryErrText = res.state.error || res.rawBody;
        if (res.ok && !res.state.error) break;
        if (!isOllamaOutOfMemoryError(res.status, retryErrText)) break;
      }
    }
    return { res, activeOpts: active };
  };

  // Two-stage OCR for Ollama photo imports: transcribe each 3-band tile (or photo) verbatim first,
  // then run a single text-only JSON + diagram structuring call to avoid the ~256-token image cap.
  const visionInputs =
    input.ocrBands && input.ocrBands.length > 0
      ? input.ocrBands
      : input.images && input.images.length > 0
        ? input.images
        : [];

  let effectivePromptContext = input.promptContext;
  if (visionInputs.length > 0) {
    const modeLabel = input.ocrBands?.length ? 'band(s)' : 'photo(s)';
    input.onLog?.(
      'INFO',
      `Running Ollama verbatim transcription across ${visionInputs.length} ${modeLabel} (${model})`
    );
    const transcripts: Array<{ label: string; text: string }> = [];
    for (let i = 0; i < visionInputs.length; i++) {
      const img = visionInputs[i];
      const label = img.filename || `image-${i + 1}`;
      const bandStarted = Date.now();
      const bandOpts = {
        numCtx: 4096,
        numPredict: 1800,
        temperature: 0,
        ...(configuredNumGpu !== undefined ? { numGpu: configuredNumGpu } : {}),
      };
      let bandRes: Awaited<ReturnType<typeof postChat>>;
      try {
        ({ res: bandRes } = await runWithFallback(
          [
            {
              role: 'user',
              content: OLLAMA_TRANSCRIPTION_PROMPT,
              images: [img.base64],
            },
          ],
          bandOpts
        ));
      } catch (err) {
        throw new Error(formatDetailedError(err, `Ollama OCR failed on ${label} (${baseUrl})`));
      }
      if (!bandRes.ok) {
        throw new Error(
          `Ollama OCR error on ${label} (${bandRes.status}): ${bandRes.state.error || bandRes.rawBody.slice(0, 300) || 'Failed to reach Ollama'}`
        );
      }
      if (bandRes.state.error) {
        throw new Error(`Ollama OCR stream error on ${label}: ${bandRes.state.error}`);
      }
      const bandText = (
        bandRes.state.content ||
        bandRes.state.response ||
        bandRes.state.thinking ||
        ''
      ).trim();
      const bandSec = ((Date.now() - bandStarted) / 1000).toFixed(1);
      if (typeof bandRes.state.prompt_eval_count === 'number') {
        totalInputTokens += bandRes.state.prompt_eval_count;
        hasTokenCounts = true;
      }
      if (typeof bandRes.state.eval_count === 'number') {
        totalOutputTokens += bandRes.state.eval_count;
        hasTokenCounts = true;
      }
      input.onLog?.(
        'INFO',
        `OCR ${label} (${i + 1}/${visionInputs.length}) completed in ${bandSec}s (promptTokens=${bandRes.state.prompt_eval_count ?? '?'}, evalTokens=${bandRes.state.eval_count ?? '?'}, chars=${bandText.length})`
      );
      if (bandText) {
        transcripts.push({ label, text: bandText });
      }
    }
    if (transcripts.length === 0) {
      throw new Error('Ollama OCR transcription returned empty text for all uploaded photo(s).');
    }
    effectivePromptContext = buildOllamaBandTranscriptPrompt(input.promptContext, transcripts);
  }

  const basePrompt = buildRecipePrompt(effectivePromptContext, false);
  const prompt = `${basePrompt}\n\n${OLLAMA_JSON_TEMPLATE}`;
  const numCtx = selectOllamaNumCtx(prompt.length, false);

  const initialMessages = [
    {
      role: 'system',
      content:
        'You are a structured culinary parser. Always reply with a single valid JSON object matching the exact camelCase keys shown in the template.',
    },
    {
      role: 'user',
      content: prompt,
    },
  ];

  const structOpts = {
    numCtx,
    format: 'json' as const,
    temperature: 0.2,
    ...(configuredNumGpu !== undefined ? { numGpu: configuredNumGpu } : {}),
  };

  input.onLog?.(
    'INFO',
    `Calling Ollama (${model}) at ${baseUrl} (num_ctx=${structOpts.numCtx}${structOpts.numGpu !== undefined ? `, num_gpu=${structOpts.numGpu}` : ''}, stream=true, textOnly=${visionInputs.length > 0})`
  );
  const attemptStarted = Date.now();
  const logFirstToken = () => {
    const sec = ((Date.now() - attemptStarted) / 1000).toFixed(1);
    input.onLog?.('INFO', `Ollama started streaming response after ${sec}s`);
  };

  let res: Awaited<ReturnType<typeof postChat>>;
  let activeOpts: {
    numCtx: number;
    numGpu?: number;
    temperature?: number;
    format?: 'json';
    numPredict?: number;
  };
  try {
    ({ res, activeOpts } = await runWithFallback(initialMessages, structOpts, logFirstToken));
  } catch (err) {
    throw new Error(formatDetailedError(err, `Ollama connection failed (${baseUrl})`));
  }

  if (!res.ok) {
    throw new Error(
      `Ollama error (${res.status}): ${res.state.error || res.rawBody.slice(0, 300) || 'Failed to reach Ollama'}`
    );
  }
  if (res.state.error) {
    throw new Error(`Ollama stream error: ${res.state.error}`);
  }

  let content = res.state.content || res.state.response || '';
  if (!content.trim() && res.state.thinking) {
    input.onLog?.('WARN', `Ollama returned empty content; extracting JSON from message.thinking`);
    content = res.state.thinking;
  }
  input.onLog?.(
    'INFO',
    `Ollama replied (done_reason=${res.state.done_reason || '?'}, promptTokens=${res.state.prompt_eval_count ?? '?'}, evalTokens=${res.state.eval_count ?? '?'}, chars=${content.length})`
  );

  let data: Record<string, unknown>;
  try {
    data = extractJsonObjectFromText(content);
  } catch (parseErr) {
    const parseMsg = parseErr instanceof Error ? parseErr.message : String(parseErr);
    input.onLog?.(
      'WARN',
      `Initial JSON parse/repair failed: ${parseMsg}. Attempting 1-shot text JSON repair via Ollama...`
    );
    const repairMessages = [
      {
        role: 'system',
        content: 'You fix malformed JSON. Output ONLY valid JSON, preserving all recipe data.',
      },
      {
        role: 'user',
        content: `The following JSON has a syntax error (${parseMsg}). Fix the syntax and return ONLY a single valid JSON object:\n\n${content.slice(0, 14000)}`,
      },
    ];
    const repairRes = await postChat(repairMessages, useThinkFalse, activeOpts);
    if (!repairRes.ok) {
      throw parseErr;
    }
    const repairedText =
      repairRes.state.content || repairRes.state.response || repairRes.state.thinking || '';
    data = extractJsonObjectFromText(repairedText);
  }

  if (typeof res.state.prompt_eval_count === 'number') {
    totalInputTokens += res.state.prompt_eval_count;
    hasTokenCounts = true;
  }
  if (typeof res.state.eval_count === 'number') {
    totalOutputTokens += res.state.eval_count;
    hasTokenCounts = true;
  }
  const inputTokens = hasTokenCounts ? totalInputTokens : null;
  const outputTokens = hasTokenCounts ? totalOutputTokens : null;
  const totalTokens =
    inputTokens != null || outputTokens != null ? (inputTokens || 0) + (outputTokens || 0) : null;

  return {
    data,
    usage: {
      provider: 'ollama',
      model,
      inputTokens,
      outputTokens,
      thinkingTokens: null,
      cacheReadTokens: null,
      totalTokens,
      credits: 0,
      estimatedCostUsd: 0,
      durationMs: Date.now() - started,
      note:
        visionInputs.length > 0
          ? `Local Ollama (${visionInputs.length}-part OCR + text structuring)`
          : 'Local Ollama (no cloud credits used)',
    },
  };
}

export async function runRecipeAI(
  provider: AIProviderId,
  input: AIExtractInput,
  settings: AISettings
): Promise<AIExtractResult> {
  if (provider === 'gemini') return callGeminiCloud(input, settings);
  if (provider === 'ollama') return callOllama(input, settings);
  throw new Error(`Unsupported AI provider: ${provider}`);
}

export function findUncoveredDiagramRows(
  diagram: RecipeDiagram,
  ingredientCount: number
): number[] {
  if (ingredientCount <= 0) return [];
  const covered = new Array<boolean>(ingredientCount).fill(false);
  for (const op of diagram.operations) {
    const start = Math.max(0, Math.floor(op.rowStart));
    const end = Math.min(ingredientCount, start + Math.max(1, Math.floor(op.rowSpan)));
    for (let r = start; r < end; r++) {
      covered[r] = true;
    }
  }
  const missing: number[] = [];
  for (let r = 0; r < ingredientCount; r++) {
    if (!covered[r]) missing.push(r);
  }
  return missing;
}

export function selectValidatedDiagram(
  rawDiag: RecipeDiagram | null | undefined,
  ingredients: Ingredient[],
  steps: RecipeStep[]
): { diagram: RecipeDiagram; usedFallback: boolean; uncoveredRows: number[] } {
  const prepHeaders = Array.isArray(rawDiag?.prepHeaders) ? rawDiag.prepHeaders : [];
  if (rawDiag && Array.isArray(rawDiag.operations) && rawDiag.operations.length > 0) {
    const normalized = normalizeRecipeDiagram(rawDiag, ingredients.length);
    if (normalized.operations.length > 0) {
      const uncoveredRows = findUncoveredDiagramRows(normalized, ingredients.length);
      if (uncoveredRows.length === 0) {
        return { diagram: normalized, usedFallback: false, uncoveredRows: [] };
      }
      return {
        diagram: synthesizeDiagramFromSteps(ingredients, steps, normalized.prepHeaders),
        usedFallback: true,
        uncoveredRows,
      };
    }
  }
  return {
    diagram: synthesizeDiagramFromSteps(ingredients, steps, prepHeaders),
    usedFallback: true,
    uncoveredRows: [],
  };
}

export function buildRecipeFromExtractedData(
  raw: Record<string, unknown>,
  defaults: RecipeBuildDefaults
): Recipe {
  const now = new Date().toISOString();
  const rawIngs = Array.isArray(raw.ingredients) ? raw.ingredients : [];

  const ingredients: Ingredient[] = rawIngs
    .map((item, idx): Ingredient | null => {
      if (typeof item === 'string') {
        return { id: `ing-${idx + 1}`, name: item.trim(), rawText: item.trim() };
      }
      if (!item || typeof item !== 'object') return null;
      const o = item as Record<string, unknown>;
      const name = String(o.name || o.rawText || '').trim();
      if (!name) return null;

      let usQty = typeof o.usQty === 'number' && Number.isFinite(o.usQty) ? o.usQty : null;
      let usUnit = typeof o.usUnit === 'string' && o.usUnit.trim() ? o.usUnit.trim() : null;
      const usText = typeof o.usText === 'string' && o.usText.trim() ? o.usText.trim() : null;

      let metricQty =
        typeof o.metricQty === 'number' && Number.isFinite(o.metricQty) ? o.metricQty : null;
      let metricUnit =
        typeof o.metricUnit === 'string' && o.metricUnit.trim() ? o.metricUnit.trim() : null;
      const metricText =
        typeof o.metricText === 'string' && o.metricText.trim() ? o.metricText.trim() : null;

      if (usQty != null && usUnit && metricQty == null) {
        const est = estimateMetricFromUs(usQty, usUnit, name);
        if (est) {
          metricQty = est.qty;
          metricUnit = est.unit;
        }
      } else if (metricQty != null && metricUnit && usQty == null) {
        const est = estimateUsFromMetric(metricQty, metricUnit, name);
        if (est) {
          usQty = est.qty;
          usUnit = est.unit;
        }
      }

      return {
        id: `ing-${idx + 1}-${crypto.randomUUID().slice(0, 4)}`,
        name,
        usQty,
        usUnit,
        usText,
        metricQty,
        metricUnit,
        metricText,
        prepNote: typeof o.prepNote === 'string' && o.prepNote.trim() ? o.prepNote.trim() : null,
        rawText: typeof o.rawText === 'string' ? o.rawText : null,
      };
    })
    .filter((x): x is Ingredient => x !== null);

  const rawSteps = Array.isArray(raw.steps) ? raw.steps : [];
  const steps: RecipeStep[] = rawSteps
    .map((item, idx): RecipeStep | null => {
      if (typeof item === 'string') {
        const text = item.trim();
        if (!text) return null;
        return {
          id: `step-${idx + 1}`,
          number: idx + 1,
          text,
          durationMinutes: parseDurationMinutes(text),
        };
      }
      if (!item || typeof item !== 'object') return null;
      const o = item as Record<string, unknown>;
      const text = String(o.text || '').trim();
      if (!text) return null;
      const num = typeof o.number === 'number' && o.number > 0 ? Math.round(o.number) : idx + 1;
      return {
        id: `step-${idx + 1}`,
        number: num,
        text,
        durationMinutes:
          typeof o.durationMinutes === 'number' && o.durationMinutes > 0
            ? o.durationMinutes
            : parseDurationMinutes(text),
        temperature: typeof o.temperature === 'string' && o.temperature.trim() ? o.temperature.trim() : null,
      };
    })
    .filter((x): x is RecipeStep => x !== null);

  const rawDiag = raw.diagram as RecipeDiagram | undefined;
  const { diagram, usedFallback, uncoveredRows } = selectValidatedDiagram(
    rawDiag,
    ingredients,
    steps
  );
  if (usedFallback && uncoveredRows.length > 0) {
    defaults.onLog?.(
      'WARN',
      `AI diagram omitted ingredient row(s) [${uncoveredRows.join(', ')}]; replaced with synthesized diagram covering all ${ingredients.length} ingredients.`
    );
  }

  const tags = Array.isArray(raw.tags)
    ? raw.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8)
    : [];

  const rawServings = raw.servings ?? raw.yield;
  const parsedServings =
    typeof rawServings === 'number'
      ? rawServings
      : typeof rawServings === 'string'
        ? parseFloat(rawServings)
        : NaN;
  const servings = Number.isFinite(parsedServings) && parsedServings > 0 ? parsedServings : 4;

  const parseNumField = (...keys: string[]): number | null => {
    for (const k of keys) {
      const v = raw[k];
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      if (typeof v === 'string') {
        const n = parseFloat(v);
        if (Number.isFinite(n)) return n;
      }
    }
    return null;
  };

  const titleCandidate =
    (typeof raw.title === 'string' && raw.title.trim()) ||
    (typeof raw.recipeTitle === 'string' && raw.recipeTitle.trim()) ||
    (typeof raw.recipe_name === 'string' && raw.recipe_name.trim()) ||
    (typeof raw.name === 'string' && raw.name.trim()) ||
    'Untitled Recipe';

  return {
    id: crypto.randomUUID(),
    title: titleCandidate,
    description: typeof raw.description === 'string' ? raw.description.trim() || null : null,
    servings,
    yieldText: typeof raw.yieldText === 'string' ? raw.yieldText.trim() || null : null,
    prepTimeMinutes: parseNumField('prepTimeMinutes', 'prep_time_minutes', 'prepTime'),
    cookTimeMinutes: parseNumField('cookTimeMinutes', 'cook_time_minutes', 'cookTime'),
    totalTimeMinutes: parseNumField('totalTimeMinutes', 'total_time_minutes', 'totalTime'),
    sourceType: defaults.sourceType,
    sourceUrl: defaults.sourceUrl ?? null,
    sourceAuthor:
      (typeof raw.sourceAuthor === 'string' ? raw.sourceAuthor.trim() : null) ??
      defaults.sourceAuthor ??
      null,
    imageUrl: defaults.imageUrl ?? null,
    tags,
    ingredients,
    steps,
    diagram,
    notes: typeof raw.notes === 'string' ? raw.notes.trim() || null : null,
    aiUsage: defaults.aiUsage ?? null,
    createdAt: now,
    updatedAt: now,
  };
}
