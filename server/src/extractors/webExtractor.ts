import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { UPLOADS_DIR } from '../db.js';
import { detectSafeImageExtension, safeFetchExternal } from '../security.js';

export interface WebExtractResult {
  url: string;
  title?: string;
  description?: string;
  author?: string;
  servings?: number;
  yieldText?: string;
  prepTimeMinutes?: number | null;
  cookTimeMinutes?: number | null;
  totalTimeMinutes?: number | null;
  imageUrl?: string | null;
  rawIngredients: string[];
  rawSteps: string[];
  tags: string[];
  pageText: string;
  hasStructuredRecipe: boolean;
}

export interface FacebookEmbeddedMetadata {
  videoId: string | null;
  title?: string;
  summary?: string;
  caption?: string;
  author?: string;
  description?: string;
  thumbnailUrl?: string;
  captionsUrl?: string;
}

export interface TikTokEmbeddedMetadata {
  videoId: string | null;
  title?: string;
  description?: string;
  author?: string;
  thumbnailUrl?: string;
  captionsUrl?: string;
  hashtags: string[];
}

const BROWSER_NAVIGATION_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-User': '?1',
  'Upgrade-Insecure-Requests': '1',
};

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
};

export async function downloadImageToUploads(imageUrl: string): Promise<string | null> {
  try {
    if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) return null;
    const { res } = await safeFetchExternal(imageUrl, {
      headers: {
        'User-Agent': BROWSER_NAVIGATION_HEADERS['User-Agent'],
      },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > 15 * 1024 * 1024) return null;

    const ext = detectSafeImageExtension(buf);
    if (!ext) return null;

    const filename = `img-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;
    await fs.writeFile(path.join(UPLOADS_DIR, filename), buf);
    return `/uploads/${filename}`;
  } catch {
    return null;
  }
}

export function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&hellip;/gi, '…')
    .replace(/&lsquo;/gi, '‘')
    .replace(/&rsquo;/gi, '’')
    .replace(/&ldquo;/gi, '“')
    .replace(/&rdquo;/gi, '”')
    .replace(/&deg;/gi, '°')
    .replace(/&frac12;/gi, '½')
    .replace(/&frac14;/gi, '¼')
    .replace(/&frac34;/gi, '¾')
    .replace(/&times;/gi, '×')
    .replace(/&#(\d+);/g, (_, code) => {
      const cp = Number(code);
      return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : _;
    });
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function extractMetaTag(
  html: string,
  attrName: 'property' | 'name',
  attrValue: string
): string | null {
  const escapedVal = escapeRegex(attrValue);
  const metaRegex = /<meta\b[^>]*>/gi;
  const attrPattern = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const contentPattern = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i;

  let match: RegExpExecArray | null;
  while ((match = metaRegex.exec(html)) !== null) {
    const tag = match[0];
    const attrMatch = tag.match(attrPattern);
    const matchedAttr = attrMatch?.[1] ?? attrMatch?.[2];
    if (!matchedAttr || !new RegExp(`^${escapedVal}$`, 'i').test(matchedAttr.trim())) {
      continue;
    }
    const contentMatch = tag.match(contentPattern);
    const rawContent = contentMatch?.[1] ?? contentMatch?.[2];
    if (typeof rawContent === 'string') {
      const decoded = decodeHtmlEntities(rawContent).trim();
      if (decoded) return decoded;
    }
  }
  return null;
}

export function isFacebookHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === 'facebook.com' ||
    lower.endsWith('.facebook.com') ||
    lower === 'fb.watch' ||
    lower.endsWith('.fb.watch')
  );
}

export function extractFacebookVideoId(urlStr: string): string | null {
  try {
    const parsed = new URL(urlStr);
    const pathMatch = parsed.pathname.match(/\/(?:reel|videos)\/(\d+)/i);
    if (pathMatch?.[1]) return pathMatch[1];
    const queryV = parsed.searchParams.get('v');
    if (queryV && /^\d+$/.test(queryV)) return queryV;
    return null;
  } catch {
    const fallbackMatch = urlStr.match(/\/(?:reel|videos)\/(\d+)|[?&]v=(\d+)/i);
    return fallbackMatch?.[1] || fallbackMatch?.[2] || null;
  }
}

export function parseSrtOrVttToText(raw: string): string {
  const lines = raw
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim());

  const out: string[] = [];
  for (const line of lines) {
    if (!line) continue;
    if (/^WEBVTT(?:\s|$)/i.test(line)) continue;
    if (/^(?:NOTE|STYLE|REGION)\b/i.test(line)) continue;
    if (/^\d+$/.test(line)) continue;
    if (
      /^(?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3}\s*-->\s*(?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3}/.test(line)
    ) {
      continue;
    }
    const clean = decodeHtmlEntities(line.replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) continue;
    if (out[out.length - 1] !== clean) {
      out.push(clean);
    }
  }
  return out.join(' ');
}

function asNonEmptyString(val: unknown): string | undefined {
  return typeof val === 'string' && val.trim() ? val.trim() : undefined;
}

function asHttpUrl(val: unknown): string | undefined {
  return typeof val === 'string' && /^https?:\/\//i.test(val.trim()) ? val.trim() : undefined;
}

function stripFacebookOgTitleStats(ogTitle: string): string {
  return ogTitle
    .replace(/^[\d.,]+[KMB]?\s+views\s*(?:·|\u00b7)\s*[\d.,]+[KMB]?\s+reactions\s*\|\s*/i, '')
    .trim();
}

function collectFacebookVideoNodes(
  node: unknown,
  videoId: string | null,
  out: Record<string, unknown>[],
  depth = 0
): void {
  if (!node || typeof node !== 'object' || depth > 28) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectFacebookVideoNodes(item, videoId, out, depth + 1);
    }
    return;
  }

  const obj = node as Record<string, unknown>;
  const matchesTargetId = videoId ? String(obj.id) === videoId : Boolean(obj.seo_llm_content || obj.creation_story);
  if (matchesTargetId) {
    out.push(obj);
  }

  for (const value of Object.values(obj)) {
    if (value && typeof value === 'object') {
      collectFacebookVideoNodes(value, videoId, out, depth + 1);
    }
  }
}

export function extractFacebookEmbeddedMetadata(
  html: string,
  finalUrl: string
): FacebookEmbeddedMetadata | null {
  const videoId = extractFacebookVideoId(finalUrl);
  const meta: FacebookEmbeddedMetadata = { videoId };

  const scriptRegex = /<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;

  while ((match = scriptRegex.exec(html)) !== null) {
    const rawJson = match[1];
    if (videoId && !rawJson.includes(videoId)) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      continue;
    }

    const matchedNodes: Record<string, unknown>[] = [];
    collectFacebookVideoNodes(parsed, videoId, matchedNodes);

    for (const node of matchedNodes) {
      if (node.seo_llm_content && typeof node.seo_llm_content === 'object') {
        const seo = node.seo_llm_content as Record<string, unknown>;
        meta.title ??= asNonEmptyString(seo.title);
        meta.summary ??= asNonEmptyString(seo.summary);
      }

      if (node.creation_story && typeof node.creation_story === 'object') {
        const story = node.creation_story as Record<string, unknown>;
        const msg = story.message as Record<string, unknown> | undefined;
        meta.caption ??= asNonEmptyString(msg?.text);

        const shortCtx = story.short_form_video_context as Record<string, unknown> | undefined;
        const videoOwner = shortCtx?.video_owner as Record<string, unknown> | undefined;
        meta.author ??= asNonEmptyString(videoOwner?.name);

        if (!meta.author && Array.isArray(story.actors) && story.actors[0]) {
          const firstActor = story.actors[0] as Record<string, unknown>;
          meta.author = asNonEmptyString(firstActor.name);
        }

        const playbackVideo = shortCtx?.playback_video as Record<string, unknown> | undefined;
        const playbackThumb = playbackVideo?.preferred_thumbnail as Record<string, unknown> | undefined;
        const playbackThumbImg = playbackThumb?.image as Record<string, unknown> | undefined;
        meta.thumbnailUrl ??= asHttpUrl(playbackThumbImg?.uri);
      }

      const prefThumb = node.preferred_thumbnail as Record<string, unknown> | undefined;
      const prefThumbImg = prefThumb?.image as Record<string, unknown> | undefined;
      meta.thumbnailUrl ??= asHttpUrl(prefThumbImg?.uri);

      const firstFrame = node.first_frame_thumbnail as Record<string, unknown> | string | undefined;
      if (typeof firstFrame === 'string') {
        meta.thumbnailUrl ??= asHttpUrl(firstFrame);
      } else if (firstFrame && typeof firstFrame === 'object') {
        meta.thumbnailUrl ??= asHttpUrl(firstFrame.uri);
      }

      meta.captionsUrl ??= asHttpUrl(node.captions_url);
      if (!meta.captionsUrl && Array.isArray(node.transcript_urls)) {
        for (const candidate of node.transcript_urls) {
          const url = asHttpUrl(candidate);
          if (url) {
            meta.captionsUrl = url;
            break;
          }
        }
      }
      if (!meta.captionsUrl && node.video_delivery_response && typeof node.video_delivery_response === 'object') {
        const delivery = node.video_delivery_response as Record<string, unknown>;
        if (Array.isArray(delivery.transcript_urls)) {
          for (const candidate of delivery.transcript_urls) {
            const url = asHttpUrl(candidate);
            if (url) {
              meta.captionsUrl = url;
              break;
            }
          }
        }
      }
    }
  }

  const ogTitle = extractMetaTag(html, 'property', 'og:title');
  const ogDesc = extractMetaTag(html, 'property', 'og:description');
  const metaDesc = extractMetaTag(html, 'name', 'description');
  const ogImg = extractMetaTag(html, 'property', 'og:image');

  if (!meta.title && ogTitle) {
    const cleaned = stripFacebookOgTitleStats(ogTitle);
    if (cleaned && !/^facebook$/i.test(cleaned)) {
      meta.title = cleaned;
    }
  }
  meta.description = ogDesc || metaDesc || undefined;
  if (!meta.caption && meta.description) {
    meta.caption = meta.description;
  }
  meta.thumbnailUrl ??= asHttpUrl(ogImg);

  const hasAny =
    Boolean(meta.title) ||
    Boolean(meta.summary) ||
    Boolean(meta.caption) ||
    Boolean(meta.author) ||
    Boolean(meta.description) ||
    Boolean(meta.thumbnailUrl) ||
    Boolean(meta.captionsUrl);

  return hasAny ? meta : null;
}

export function isTikTokHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'tiktok.com' || lower.endsWith('.tiktok.com');
}

export function extractTikTokVideoId(urlStr: string): string | null {
  try {
    const parsed = new URL(urlStr);
    const m = parsed.pathname.match(/\/(?:video|photo)\/(\d+)/i);
    return m?.[1] || null;
  } catch {
    const fallback = urlStr.match(/\/(?:video|photo)\/(\d+)/i);
    return fallback?.[1] || null;
  }
}

function extractScriptJsonById(html: string, id: string): Record<string, unknown> | null {
  const regex = new RegExp(
    `<script[^>]*\\bid\\s*=\\s*["']${escapeRegex(id)}["'][^>]*>([\\s\\S]*?)<\\/script>`,
    'i'
  );
  const match = html.match(regex);
  if (!match?.[1]) return null;
  try {
    const parsed = JSON.parse(match[1].trim());
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function deriveTitleFromTikTokDescription(description: string): string | undefined {
  const lines = description
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const line of lines) {
    // Strip trailing hashtags from title line
    const withoutTags = line.replace(/(?:\s+#[^\s#]+)+\s*$/g, '').trim();
    if (!withoutTags || /^#/i.test(withoutTags)) continue;
    return withoutTags.length > 90 ? `${withoutTags.slice(0, 87).trim()}...` : withoutTags;
  }
  return undefined;
}

export function extractTikTokEmbeddedMetadata(
  html: string,
  finalUrl: string
): TikTokEmbeddedMetadata | null {
  const videoId = extractTikTokVideoId(finalUrl);
  const meta: TikTokEmbeddedMetadata = { videoId, hashtags: [] };

  let itemStruct: Record<string, unknown> | null = null;

  const universal = extractScriptJsonById(html, '__UNIVERSAL_DATA_FOR_REHYDRATION__');
  if (universal) {
    const scope = universal['__DEFAULT_SCOPE__'] as Record<string, unknown> | undefined;
    const detail =
      (scope?.['webapp.video-detail'] as Record<string, unknown> | undefined) ||
      (scope?.['webapp.reflow.video.detail'] as Record<string, unknown> | undefined);
    const itemInfo = detail?.itemInfo as Record<string, unknown> | undefined;
    if (itemInfo?.itemStruct && typeof itemInfo.itemStruct === 'object') {
      itemStruct = itemInfo.itemStruct as Record<string, unknown>;
    }
  }

  if (!itemStruct) {
    const sigi = extractScriptJsonById(html, 'SIGI_STATE');
    const itemModule = sigi?.ItemModule as Record<string, unknown> | undefined;
    if (itemModule && typeof itemModule === 'object') {
      if (videoId && itemModule[videoId] && typeof itemModule[videoId] === 'object') {
        itemStruct = itemModule[videoId] as Record<string, unknown>;
      } else {
        const firstItem = Object.values(itemModule).find((v) => v && typeof v === 'object');
        if (firstItem) itemStruct = firstItem as Record<string, unknown>;
      }
    }
  }

  if (itemStruct) {
    if (Array.isArray(itemStruct.contents)) {
      const lines = itemStruct.contents
        .map((entry) =>
          entry && typeof entry === 'object'
            ? String((entry as Record<string, unknown>).desc ?? '').trimEnd()
            : ''
        );
      const joined = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
      if (joined) meta.description = joined;
    }
    if (!meta.description) {
      meta.description = asNonEmptyString(itemStruct.desc);
    }

    const authorObj = itemStruct.author as Record<string, unknown> | undefined;
    if (authorObj) {
      meta.author =
        asNonEmptyString(authorObj.nickname) || asNonEmptyString(authorObj.uniqueId);
    }

    const videoObj = itemStruct.video as Record<string, unknown> | undefined;
    if (videoObj) {
      meta.thumbnailUrl =
        asHttpUrl(videoObj.originCover) ||
        asHttpUrl(videoObj.cover) ||
        asHttpUrl(videoObj.dynamicCover);

      const subs = Array.isArray(videoObj.subtitleInfos) ? videoObj.subtitleInfos : [];
      const candidates = subs
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .map((s) => ({
          url: asHttpUrl(s.Url) || asHttpUrl(s.url),
          lang: String(s.LanguageCodeName || s.LanguageID || ''),
          format: String(s.Format || s.format || '').toLowerCase(),
        }))
        .filter((c): c is { url: string; lang: string; format: string } => Boolean(c.url));

      const preferredSub =
        candidates.find(
          (c) => /^en/i.test(c.lang) && (c.format === 'webvtt' || c.format === 'srt')
        ) ||
        candidates.find((c) => /^en/i.test(c.lang)) ||
        candidates[0];
      if (preferredSub) {
        meta.captionsUrl = preferredSub.url;
      }
    }

    const tagSet = new Set<string>();
    if (Array.isArray(itemStruct.challenges)) {
      for (const ch of itemStruct.challenges) {
        if (ch && typeof ch === 'object') {
          const title = asNonEmptyString((ch as Record<string, unknown>).title);
          if (title) tagSet.add(title);
        }
      }
    }
    if (Array.isArray(itemStruct.textExtra)) {
      for (const te of itemStruct.textExtra) {
        if (te && typeof te === 'object') {
          const tag = asNonEmptyString((te as Record<string, unknown>).hashtagName);
          if (tag) tagSet.add(tag);
        }
      }
    }
    meta.hashtags = [...tagSet].slice(0, 6);
  }

  const ogTitle = extractMetaTag(html, 'property', 'og:title');
  const ogDesc = extractMetaTag(html, 'property', 'og:description');
  const metaDesc = extractMetaTag(html, 'name', 'description');
  const ogImg = extractMetaTag(html, 'property', 'og:image');

  if (!meta.description) {
    const fallbackDesc = ogDesc || metaDesc;
    if (
      fallbackDesc &&
      !/^tiktok\s*-\s*make your day/i.test(fallbackDesc) &&
      fallbackDesc.length > 15
    ) {
      meta.description = fallbackDesc;
    }
  }

  if (meta.description) {
    meta.title = deriveTitleFromTikTokDescription(meta.description);
  }
  if (!meta.title && ogTitle && !/^tiktok\s*-\s*make your day$/i.test(ogTitle.trim())) {
    meta.title = ogTitle.trim();
  }
  meta.thumbnailUrl ??= asHttpUrl(ogImg);

  const hasMeaningful =
    Boolean(meta.description) || Boolean(meta.captionsUrl) || Boolean(meta.title);

  return hasMeaningful ? meta : null;
}

function parseIsoDurationMinutes(iso: unknown): number | null {
  if (typeof iso !== 'string') return null;
  const m = iso.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!m) return null;
  const days = Number(m[1] || 0);
  const hours = Number(m[2] || 0);
  const mins = Number(m[3] || 0);
  const secs = Number(m[4] || 0);
  const total = days * 1440 + hours * 60 + mins + Math.round(secs / 60);
  return total > 0 ? total : null;
}

function isRecipeNode(node: unknown): node is Record<string, unknown> {
  if (!node || typeof node !== 'object') return false;
  const t = (node as Record<string, unknown>)['@type'];
  if (typeof t === 'string') return t.toLowerCase() === 'recipe';
  if (Array.isArray(t)) return t.some((x) => typeof x === 'string' && x.toLowerCase() === 'recipe');
  return false;
}

function findRecipeJsonLd(root: unknown): Record<string, unknown> | null {
  if (!root || typeof root !== 'object') return null;
  if (Array.isArray(root)) {
    for (const item of root) {
      const found = findRecipeJsonLd(item);
      if (found) return found;
    }
    return null;
  }
  const obj = root as Record<string, unknown>;
  if (isRecipeNode(obj)) return obj;
  if (Array.isArray(obj['@graph'])) {
    const found = findRecipeJsonLd(obj['@graph']);
    if (found) return found;
  }
  return null;
}

function extractImageUrl(imageField: unknown): string | null {
  if (!imageField) return null;
  if (typeof imageField === 'string') return imageField;
  if (Array.isArray(imageField)) {
    for (const item of imageField) {
      const found = extractImageUrl(item);
      if (found) return found;
    }
    return null;
  }
  if (typeof imageField === 'object') {
    const obj = imageField as Record<string, unknown>;
    if (typeof obj.url === 'string') return obj.url;
  }
  return null;
}

function extractInstructions(inst: unknown): string[] {
  const out: string[] = [];
  if (!inst) return out;
  if (typeof inst === 'string') {
    for (const line of inst.split(/\r?\n+/)) {
      const clean = decodeHtmlEntities(line.replace(/<[^>]+>/g, ' ')).trim();
      if (clean) out.push(clean);
    }
    return out;
  }
  if (Array.isArray(inst)) {
    for (const item of inst) {
      out.push(...extractInstructions(item));
    }
    return out;
  }
  if (typeof inst === 'object') {
    const obj = inst as Record<string, unknown>;
    if (typeof obj.text === 'string') {
      const clean = decodeHtmlEntities(obj.text.replace(/<[^>]+>/g, ' ')).trim();
      if (clean) out.push(clean);
    } else if (Array.isArray(obj.itemListElement)) {
      out.push(...extractInstructions(obj.itemListElement));
    } else if (typeof obj.name === 'string') {
      const clean = decodeHtmlEntities(obj.name.replace(/<[^>]+>/g, ' ')).trim();
      if (clean) out.push(clean);
    }
  }
  return out;
}

function htmlToReadableText(html: string): string {
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<(?:br|p|div|li|h[1-6]|tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(stripped)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 14000);
}

export async function extractFromWebsite(url: string): Promise<WebExtractResult> {
  const parsedUrl = new URL(url);
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new Error('Only http and https URLs are supported');
  }

  let { res, finalUrl } = await safeFetchExternal(parsedUrl.toString(), {
    headers: BROWSER_NAVIGATION_HEADERS,
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok && res.status === 400) {
    ({ res, finalUrl } = await safeFetchExternal(parsedUrl.toString(), {
      headers: {
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(15000),
    }));
  }

  if (!res.ok) {
    const statusLabel = `${res.status}${res.statusText ? ` ${res.statusText}` : ''}`;
    const redirectNote = finalUrl !== parsedUrl.toString() ? ` (final URL: ${finalUrl})` : '';
    throw new Error(`Website returned HTTP ${statusLabel}${redirectNote}`);
  }

  const finalParsedUrl = new URL(finalUrl);
  const html = (await res.text()).slice(0, 8 * 1024 * 1024);

  // Extract JSON-LD blocks
  const ldRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let recipeNode: Record<string, unknown> | null = null;
  let match: RegExpExecArray | null;
  while ((match = ldRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const found = findRecipeJsonLd(parsed);
      if (found) {
        recipeNode = found;
        break;
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  const titleTagMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitleTag = titleTagMatch?.[1] ? decodeHtmlEntities(titleTagMatch[1]).trim() : '';
  const ogTitle = extractMetaTag(html, 'property', 'og:title');
  const ogDescription = extractMetaTag(html, 'property', 'og:description');
  const metaDescription = extractMetaTag(html, 'name', 'description');
  const ogImage = extractMetaTag(html, 'property', 'og:image');

  if (!recipeNode && (isFacebookHostname(parsedUrl.hostname) || isFacebookHostname(finalParsedUrl.hostname))) {
    const fbMeta = extractFacebookEmbeddedMetadata(html, finalUrl);
    const hasPublicDetails = Boolean(
      fbMeta?.summary || fbMeta?.caption || ogDescription || metaDescription
    );
    const isLoginGate =
      finalParsedUrl.pathname.startsWith('/login') ||
      (/^(?:log in|facebook\s*[-|]\s*log in)/i.test(rawTitleTag) && !hasPublicDetails);

    if (isLoginGate) {
      throw new Error(
        'This Facebook link appears to be private or requires login, so no public recipe details were available. Try copying the recipe text into the Paste Text tab or uploading screenshots in the Photo tab.'
      );
    }

    let captionsText = '';
    if (fbMeta?.captionsUrl) {
      try {
        const { res: capRes } = await safeFetchExternal(fbMeta.captionsUrl, {
          headers: BROWSER_NAVIGATION_HEADERS,
          signal: AbortSignal.timeout(8000),
        });
        if (capRes.ok) {
          captionsText = parseSrtOrVttToText(await capRes.text());
        }
      } catch {
        // Subtitle fetch is optional; continue with summary/caption metadata
      }
    }

    const sections: string[] = [];
    if (fbMeta?.title) sections.push(`Video Title: ${fbMeta.title}`);
    if (fbMeta?.author) sections.push(`Creator: ${fbMeta.author}`);
    if (fbMeta?.caption) sections.push(`Post Caption:\n${fbMeta.caption}`);
    if (fbMeta?.summary) sections.push(`Video Summary:\n${fbMeta.summary}`);
    if (captionsText) sections.push(`Spoken Captions / Transcript:\n${captionsText}`);
    if (
      fbMeta?.description &&
      fbMeta.description !== fbMeta.caption &&
      (!fbMeta.summary || !fbMeta.summary.includes(fbMeta.description))
    ) {
      sections.push(`OpenGraph Description:\n${fbMeta.description}`);
    }

    const hasMeaningfulContent = Boolean(
      fbMeta?.summary ||
        fbMeta?.caption ||
        captionsText ||
        (fbMeta?.description && fbMeta.description.length > 10)
    );

    if (!hasMeaningfulContent || sections.length === 0) {
      throw new Error(
        'Facebook did not expose public recipe text or spoken captions for that link. Try copying the recipe text into the Paste Text tab or uploading screenshots in the Photo tab.'
      );
    }

    const canonicalUrl =
      fbMeta?.videoId && /\/reel\/\d+/i.test(finalParsedUrl.pathname)
        ? `https://www.facebook.com/reel/${fbMeta.videoId}/`
        : finalUrl;

    const remoteThumb = fbMeta?.thumbnailUrl || ogImage || null;
    const localImg = remoteThumb
      ? await downloadImageToUploads(new URL(remoteThumb, finalParsedUrl).toString())
      : null;

    return {
      url: canonicalUrl,
      title: fbMeta?.title || ogTitle || rawTitleTag || 'Facebook Video Recipe',
      description: fbMeta?.summary || fbMeta?.caption || fbMeta?.description,
      author: fbMeta?.author,
      imageUrl: localImg,
      rawIngredients: [],
      rawSteps: [],
      tags: [],
      pageText: sections.join('\n\n').slice(0, 14000),
      hasStructuredRecipe: false,
    };
  }

  if (
    !recipeNode &&
    (isTikTokHostname(parsedUrl.hostname) || isTikTokHostname(finalParsedUrl.hostname))
  ) {
    const ttMeta = extractTikTokEmbeddedMetadata(html, finalUrl);

    let captionsText = '';
    if (ttMeta?.captionsUrl) {
      try {
        const { res: capRes } = await safeFetchExternal(ttMeta.captionsUrl, {
          headers: BROWSER_NAVIGATION_HEADERS,
          signal: AbortSignal.timeout(8000),
        });
        if (capRes.ok) {
          captionsText = parseSrtOrVttToText(await capRes.text());
        }
      } catch {
        // Captions fetch is optional; continue with video description
      }
    }

    const sections: string[] = [];
    if (ttMeta?.title) sections.push(`Video Title: ${ttMeta.title}`);
    if (ttMeta?.author) sections.push(`Creator: ${ttMeta.author}`);
    if (ttMeta?.description) {
      sections.push(`Video Description / Posted Recipe:\n${ttMeta.description}`);
    }
    if (captionsText) {
      sections.push(`Spoken Captions / Transcript:\n${captionsText}`);
    }

    const combinedLen = (ttMeta?.description?.length || 0) + captionsText.length;
    if (combinedLen < 20 || sections.length === 0) {
      throw new Error(
        'TikTok did not expose public recipe description or spoken captions for that link. Try copying the recipe text into the Paste Text tab or uploading screenshots in the Photo tab.'
      );
    }

    const cleanPathMatch = finalParsedUrl.pathname.match(/^(\/@[^/]+\/(?:video|photo)\/\d+)/i);
    const canonicalUrl = cleanPathMatch
      ? `https://www.tiktok.com${cleanPathMatch[1]}`
      : finalUrl;

    const remoteThumb = ttMeta?.thumbnailUrl || ogImage || null;
    const localImg = remoteThumb
      ? await downloadImageToUploads(new URL(remoteThumb, finalParsedUrl).toString())
      : null;

    return {
      url: canonicalUrl,
      title: ttMeta?.title || 'TikTok Video Recipe',
      description: ttMeta?.description,
      author: ttMeta?.author,
      imageUrl: localImg,
      rawIngredients: [],
      rawSteps: [],
      tags: ttMeta?.hashtags || [],
      pageText: sections.join('\n\n').slice(0, 14000),
      hasStructuredRecipe: false,
    };
  }

  let pageText = htmlToReadableText(html);

  if (!recipeNode) {
    const description = ogDescription || metaDescription || undefined;
    if (description && !pageText.includes(description)) {
      pageText = `${description}\n\n${pageText}`.trim().slice(0, 14000);
    }
    if (pageText.trim().length < 60) {
      throw new Error(
        `Could not extract readable recipe text from that webpage (the page returned only ${pageText.trim().length} characters; it may require JavaScript or login). Try copying the recipe text into the Paste Text tab or uploading screenshots in the Photo tab.`
      );
    }
    const fallbackTitle = ogTitle || rawTitleTag || finalParsedUrl.hostname;
    const localImg = ogImage
      ? await downloadImageToUploads(new URL(ogImage, finalParsedUrl).toString())
      : null;

    return {
      url: finalUrl,
      title: fallbackTitle,
      description,
      imageUrl: localImg,
      rawIngredients: [],
      rawSteps: [],
      tags: [],
      pageText,
      hasStructuredRecipe: false,
    };
  }

  const title =
    typeof recipeNode.name === 'string'
      ? decodeHtmlEntities(recipeNode.name).trim()
      : ogTitle || rawTitleTag || '';

  const description =
    typeof recipeNode.description === 'string'
      ? decodeHtmlEntities(recipeNode.description.replace(/<[^>]+>/g, ' ')).trim()
      : ogDescription || metaDescription || undefined;

  let author: string | undefined;
  if (typeof recipeNode.author === 'string') author = recipeNode.author;
  else if (Array.isArray(recipeNode.author) && recipeNode.author[0]?.name) {
    author = String(recipeNode.author[0].name);
  } else if (recipeNode.author && typeof recipeNode.author === 'object') {
    const a = recipeNode.author as Record<string, unknown>;
    if (typeof a.name === 'string') author = a.name;
  }

  let yieldText: string | undefined;
  let servings = 4;
  const ry = Array.isArray(recipeNode.recipeYield) ? recipeNode.recipeYield[0] : recipeNode.recipeYield;
  if (typeof ry === 'number' && Number.isFinite(ry)) {
    servings = ry;
    yieldText = `${ry} servings`;
  } else if (typeof ry === 'string' && ry.trim()) {
    yieldText = decodeHtmlEntities(ry).trim();
    const numMatch = yieldText.match(/\d+/);
    if (numMatch) servings = Math.max(1, Number(numMatch[0]));
  }

  const rawIngredients = Array.isArray(recipeNode.recipeIngredient)
    ? recipeNode.recipeIngredient
        .map((s) => decodeHtmlEntities(String(s).replace(/<[^>]+>/g, ' ')).trim())
        .filter(Boolean)
    : [];

  const rawSteps = extractInstructions(recipeNode.recipeInstructions);

  const tags: string[] = [];
  for (const field of [recipeNode.recipeCategory, recipeNode.recipeCuisine]) {
    if (typeof field === 'string') tags.push(field.trim());
    else if (Array.isArray(field)) {
      for (const f of field) if (typeof f === 'string') tags.push(f.trim());
    }
  }

  const rawRemoteImg = extractImageUrl(recipeNode.image);
  const remoteImg = (rawRemoteImg ? decodeHtmlEntities(rawRemoteImg) : null) || ogImage || null;
  const imageUrl = remoteImg
    ? await downloadImageToUploads(new URL(remoteImg, finalParsedUrl).toString())
    : null;

  return {
    url: parsedUrl.toString(),
    title,
    description,
    author,
    servings,
    yieldText,
    prepTimeMinutes: parseIsoDurationMinutes(recipeNode.prepTime),
    cookTimeMinutes: parseIsoDurationMinutes(recipeNode.cookTime),
    totalTimeMinutes: parseIsoDurationMinutes(recipeNode.totalTime),
    imageUrl,
    rawIngredients,
    rawSteps,
    tags: [...new Set(tags.filter(Boolean))].slice(0, 6),
    pageText,
    hasStructuredRecipe: rawIngredients.length > 0 && rawSteps.length > 0,
  };
}
