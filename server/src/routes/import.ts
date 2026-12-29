import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import type {
  AIProviderId,
  ImportJob,
  ImportProviderChoice,
  SourceType,
} from '@recipes/shared';
import {
  UPLOADS_DIR,
  appendImportJobLog,
  createImportJob,
  createRecipe,
  getImportJob,
  getSettings,
  listImportJobs,
  toPublicSettings,
  updateImportJob,
} from '../db.js';
import {
  buildRecipeFromExtractedData,
  formatDetailedError,
  runRecipeAI,
  type AIImageInput,
} from '../extractors/aiProviders.js';
import {
  EXT_TO_IMAGE_MIME,
  detectSafeImageExtension,
  type SafeImageExt,
} from '../security.js';
import { extractFromWebsite } from '../extractors/webExtractor.js';
import { extractFromYouTube, extractYouTubeVideoId } from '../extractors/youtubeExtractor.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 24 },
});

export const importRouter = Router();

importRouter.get('/jobs', (_req, res) => {
  res.json(listImportJobs(25));
});

importRouter.get('/jobs/:id', (req, res) => {
  const job = getImportJob(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Import job not found' });
    return;
  }
  res.json(job);
});

export function formatJobDiagnosticLog(job: ImportJob): string {
  const pub = toPublicSettings(getSettings());
  const lines = [
    `=== Recipes Import Job Diagnostic Log ===`,
    `Job ID:      ${job.id}`,
    `Status:      ${job.status}`,
    `Stage:       ${job.stage}`,
    `Provider:    ${job.provider}`,
    `Source Type: ${job.sourceType}`,
    `Recipe ID:   ${job.recipeId || '(none)'}`,
    `Created:     ${job.createdAt}`,
    `Updated:     ${job.updatedAt}`,
    ``,
    `--- Active Settings (Sanitized) ---`,
    `Default Provider:        ${pub.defaultProvider}`,
    `Gemini Auth / Model:     ${pub.geminiAuthMode} / ${pub.geminiModel} (key=${pub.hasGeminiApiKey})`,
    `Ollama URL / Model:      ${pub.ollamaBaseUrl} / ${pub.ollamaModel} (key=${pub.hasOllamaApiKey})`,
    ``,
    `--- Error ---`,
    job.error || '(none)',
    ``,
    `--- AI Usage / Credits ---`,
    job.aiUsage ? JSON.stringify(job.aiUsage, null, 2) : '(not recorded)',
    ``,
    `--- Event Log (${job.logs.length} entries) ---`,
    ...(job.logs.length > 0 ? job.logs : ['(No detailed log entries recorded for this job)']),
    ``,
  ];
  return lines.join('\n');
}

importRouter.get('/jobs/:id/log', (req, res) => {
  const job = getImportJob(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Import job not found' });
    return;
  }
  const logText = formatJobDiagnosticLog(job);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  if (req.query.download === '1') {
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="recipe-import-${job.id.slice(0, 8)}.log"`
    );
  }
  res.send(logText);
});

importRouter.post(
  '/extract',
  upload.fields([
    { name: 'photos', maxCount: 6 },
    { name: 'ocrBands', maxCount: 18 },
  ]),
  async (req, res) => {
  const fileFields = (req.files as Record<string, Express.Multer.File[]> | undefined) || {};
  const files = fileFields.photos || [];
  const rawOcrBands = fileFields.ocrBands || [];
  const rawSourceType = (String(req.body?.sourceType || 'text') as SourceType);
  const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const sourceType: SourceType =
    rawSourceType === 'url' && url && extractYouTubeVideoId(url) ? 'youtube' : rawSourceType;
  const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText.trim() : '';
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

  const settings = getSettings();
  const requestedProvider = String(req.body?.provider || settings.defaultProvider) as ImportProviderChoice;

  if (sourceType === 'photo' && files.length === 0) {
    res.status(400).json({ error: 'Please upload at least one image.' });
    return;
  }
  if ((sourceType === 'url' || sourceType === 'youtube') && !url) {
    res.status(400).json({ error: 'Please provide a valid URL.' });
    return;
  }
  if (sourceType === 'text' && !rawText) {
    res.status(400).json({ error: 'Please paste recipe text or notes.' });
    return;
  }

  const validatedPhotos: Array<{ file: Express.Multer.File; ext: SafeImageExt }> = [];
  const validatedOcrBands: Array<{ file: Express.Multer.File; ext: SafeImageExt }> = [];
  if (sourceType === 'photo') {
    for (const f of files) {
      const ext = detectSafeImageExtension(f.buffer);
      if (!ext) {
        res.status(400).json({
          error: 'Only valid JPEG, PNG, WebP, GIF, or AVIF image files are supported.',
        });
        return;
      }
      validatedPhotos.push({ file: f, ext });
    }
    for (const f of rawOcrBands) {
      const ext = detectSafeImageExtension(f.buffer);
      if (!ext) {
        res.status(400).json({
          error: 'Only valid JPEG, PNG, WebP, GIF, or AVIF image files are supported.',
        });
        return;
      }
      validatedOcrBands.push({ file: f, ext });
    }
  }

  const jobId = crypto.randomUUID();
  const now = new Date().toISOString();
  const job: ImportJob = createImportJob({
    id: jobId,
    status: 'queued',
    stage: 'Queued import job...',
    provider: requestedProvider,
    sourceType,
    recipeId: null,
    error: null,
    logs: [
      `[${now}] [INFO] Job queued (sourceType=${sourceType}, provider=${requestedProvider}${url ? `, url=${url}` : ''})`,
    ],
    createdAt: now,
    updatedAt: now,
  });

  // Snapshot images for async job
  const images: AIImageInput[] = validatedPhotos.map(({ file, ext }) => ({
    filename: path.basename(file.originalname || `photo${ext}`),
    mimeType: EXT_TO_IMAGE_MIME[ext],
    base64: file.buffer.toString('base64'),
  }));
  const ocrBands: AIImageInput[] = validatedOcrBands.map(({ file, ext }) => ({
    filename: path.basename(file.originalname || `band${ext}`),
    mimeType: EXT_TO_IMAGE_MIME[ext],
    base64: file.buffer.toString('base64'),
  }));

  res.status(202).json({ jobId: job.id, job });

  // Run extraction asynchronously
  void (async () => {
    try {
      let promptContext = '';
      let imageUrl: string | null = null;
      let sourceUrl: string | null = url || null;
      let sourceAuthor: string | null = null;
      let youtubeUrl: string | undefined;
      let hasTranscript = false;

      if (sourceType === 'photo') {
        updateImportJob(jobId, { status: 'fetching', stage: 'Saving uploaded photo(s)...' });
        const fileSummary = files
          .map((f) => `${f.originalname || 'photo.jpg'} (${Math.round(f.buffer.length / 1024)}KB)`)
          .join(', ');
        appendImportJobLog(jobId, 'INFO', `Received ${files.length} uploaded photo(s): ${fileSummary}`);
        if (validatedPhotos.length > 0) {
          const savedNames: string[] = [];
          const ts = Date.now();
          for (let i = 0; i < validatedPhotos.length; i++) {
            const p = validatedPhotos[i];
            const fname = `recipe-${ts}-${i + 1}-${crypto.randomUUID().slice(0, 6)}${p.ext}`;
            await fs.writeFile(path.join(UPLOADS_DIR, fname), p.file.buffer);
            savedNames.push(fname);
          }
          imageUrl = `/uploads/${savedNames[0]}`;
          appendImportJobLog(jobId, 'INFO', `Saved ${savedNames.length} photo(s) to disk: ${savedNames.join(', ')}`);
        }
        promptContext = `Extract the complete recipe from the ${files.length} attached photo(s).${notes ? `\nUser notes: ${notes}` : ''}`;
      } else if (sourceType === 'url') {
        updateImportJob(jobId, { status: 'fetching', stage: 'Fetching recipe webpage...' });
        appendImportJobLog(jobId, 'INFO', `Fetching webpage: ${url}`);
        const web = await extractFromWebsite(url);
        appendImportJobLog(
          jobId,
          'INFO',
          `Fetched webpage "${web.title || ''}" (structuredRecipe=${web.hasStructuredRecipe}, ingredients=${web.rawIngredients.length}, steps=${web.rawSteps.length}, author=${web.author || 'none'}, hasImage=${Boolean(web.imageUrl)}, pageTextChars=${web.pageText.length})`
        );
        imageUrl = web.imageUrl ?? null;
        sourceAuthor = web.author ?? null;
        sourceUrl = web.url;

        if (requestedProvider === 'scraper') {
          if (!web.hasStructuredRecipe) {
            throw new Error(
              'No Schema.org structured recipe found on that page. Choose an AI provider (Gemini or Ollama) to extract it.'
            );
          }
          updateImportJob(jobId, { status: 'saving', stage: 'Building recipe & diagram...' });
          const scraperUsage = {
            provider: 'scraper' as const,
            model: 'schema.org',
            totalTokens: 0,
            credits: 0,
            estimatedCostUsd: 0,
            durationMs: 0,
            note: 'Extracted via Schema.org scraper (no AI credits used)',
          };
          const recipe = buildRecipeFromExtractedData(
            {
              title: web.title || 'Web Recipe',
              description: web.description,
              servings: web.servings || 4,
              yieldText: web.yieldText,
              prepTimeMinutes: web.prepTimeMinutes,
              cookTimeMinutes: web.cookTimeMinutes,
              totalTimeMinutes: web.totalTimeMinutes,
              sourceAuthor: web.author,
              tags: web.tags,
              ingredients: web.rawIngredients,
              steps: web.rawSteps,
            },
            { sourceType: 'url', sourceUrl, sourceAuthor, imageUrl, aiUsage: scraperUsage }
          );
          createRecipe(recipe);
          appendImportJobLog(jobId, 'INFO', `Saved scraped recipe ${recipe.id} (${recipe.title})`);
          updateImportJob(jobId, {
            status: 'completed',
            stage: 'Done!',
            recipeId: recipe.id,
            aiUsage: scraperUsage,
          });
          return;
        }

        if (web.hasStructuredRecipe) {
          promptContext = `Website URL: ${web.url}
Title: ${web.title || ''}
Description: ${web.description || ''}
Servings / Yield: ${web.yieldText || web.servings || ''}
Prep/Cook/Total (min): ${web.prepTimeMinutes ?? '?'} / ${web.cookTimeMinutes ?? '?'} / ${web.totalTimeMinutes ?? '?'}
Tags: ${web.tags.join(', ')}

Scraped Ingredients:
${web.rawIngredients.map((i) => `- ${i}`).join('\n')}

Scraped Steps:
${web.rawSteps.map((s, idx) => `${idx + 1}. ${s}`).join('\n')}
${notes ? `\nUser notes: ${notes}` : ''}`;
        } else {
          const metaLines = [
            `Website URL: ${web.url}`,
            `Title: ${web.title || ''}`,
            web.author ? `Author / Creator: ${web.author}` : '',
            web.description && !web.pageText.includes(web.description)
              ? `Description: ${web.description}`
              : '',
          ].filter(Boolean);
          promptContext = `${metaLines.join('\n')}\n\nWebpage / Video Content:\n${web.pageText}${notes ? `\n\nUser notes: ${notes}` : ''}`;
        }
      } else if (sourceType === 'youtube') {
        updateImportJob(jobId, {
          status: 'fetching',
          stage: 'Fetching YouTube video details & captions...',
        });
        appendImportJobLog(jobId, 'INFO', `Fetching YouTube metadata & captions: ${url}`);
        const yt = await extractFromYouTube(url);
        imageUrl = yt.imageUrl ?? null;
        sourceAuthor = yt.author ?? null;
        sourceUrl = yt.url;
        youtubeUrl = yt.url;
        hasTranscript = yt.transcript.length > 80;
        appendImportJobLog(
          jobId,
          'INFO',
          `YouTube fetched "${yt.title}" (videoId=${yt.videoId}, descChars=${yt.description.length}, transcriptChars=${yt.transcript.length})`
        );

        promptContext = `YouTube Video URL: ${yt.url}
Video Title: ${yt.title}
Channel: ${yt.author || 'Unknown'}

Video Description:
${yt.description || '(No description provided)'}

${yt.transcript ? `Video Transcript:\n${yt.transcript}` : '(No captions/transcript available; infer from description/video if supported)'}
${notes ? `\nUser notes: ${notes}` : ''}`;
      } else {
        appendImportJobLog(jobId, 'INFO', `Processing pasted text (${rawText.length} chars)`);
        promptContext = `Recipe Text / Notes:\n${rawText}${notes ? `\n\nAdditional notes: ${notes}` : ''}`;
      }

      const aiProvider: AIProviderId =
        requestedProvider === 'gemini' || requestedProvider === 'ollama'
          ? requestedProvider
          : settings.defaultProvider;

      const providerLabel = aiProvider === 'gemini' ? 'Gemini Cloud' : 'Local Ollama';

      updateImportJob(jobId, {
        status: 'analyzing',
        stage: `Extracting recipe & building diagram via ${providerLabel}...`,
      });

      const { data: extracted, usage } = await runRecipeAI(
        aiProvider,
        {
          promptContext,
          images,
          ocrBands: ocrBands.length > 0 ? ocrBands : undefined,
          youtubeUrl,
          hasTranscript,
          onLog: (lvl, msg) => appendImportJobLog(jobId, lvl, msg),
        },
        settings
      );

      if (usage.totalTokens != null || usage.credits != null) {
        appendImportJobLog(
          jobId,
          'INFO',
          `AI usage: provider=${usage.provider}, model=${usage.model || 'default'}, tokens=${usage.totalTokens ?? '?'}, credits=${usage.credits ?? 'n/a'}, durationMs=${usage.durationMs ?? '?'}`
        );
      }

      updateImportJob(jobId, { status: 'saving', stage: 'Saving recipe to database...' });
      const recipe = buildRecipeFromExtractedData(extracted, {
        sourceType,
        sourceUrl,
        sourceAuthor,
        imageUrl,
        aiUsage: usage,
        onLog: (lvl, msg) => appendImportJobLog(jobId, lvl, msg),
      });

      if (recipe.ingredients.length === 0 && recipe.steps.length === 0) {
        throw new Error(
          'AI extraction returned no ingredients or steps. Please verify the source/photo is readable and check the diagnostic log.'
        );
      }

      createRecipe(recipe);
      appendImportJobLog(jobId, 'INFO', `Saved recipe "${recipe.title}" (${recipe.id})`);
      updateImportJob(jobId, {
        status: 'completed',
        stage: 'Recipe created!',
        recipeId: recipe.id,
        aiUsage: usage,
      });
    } catch (err) {
      const detailed = formatDetailedError(err);
      appendImportJobLog(jobId, 'ERROR', detailed);
      if (err instanceof Error && err.stack) {
        console.error(`[job:${jobId.slice(0, 8)}] Stack:`, err.stack);
      }
      updateImportJob(jobId, {
        status: 'failed',
        stage: 'Import failed',
        error: detailed,
      });
    }
  })();
});
