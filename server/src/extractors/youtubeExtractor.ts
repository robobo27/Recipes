import { isValidYouTubeVideoId, safeFetchExternal } from '../security.js';
import { decodeHtmlEntities, downloadImageToUploads } from './webExtractor.js';

export interface YouTubeExtractResult {
  videoId: string;
  url: string;
  title: string;
  author?: string;
  description: string;
  transcript: string;
  imageUrl?: string | null;
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl.trim());
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = u.pathname.split('/').filter(Boolean)[0];
      return id && isValidYouTubeVideoId(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      const v = u.searchParams.get('v');
      if (v) return isValidYouTubeVideoId(v) ? v : null;
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['shorts', 'embed', 'live'].includes(parts[0])) {
        return isValidYouTubeVideoId(parts[1]) ? parts[1] : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

function extractBalancedJsonObject(source: string, marker: string): Record<string, unknown> | null {
  const idx = source.indexOf(marker);
  if (idx < 0) return null;
  const braceStart = source.indexOf('{', idx);
  if (braceStart < 0) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = braceStart; i < source.length; i++) {
    const ch = source[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(source.slice(braceStart, i + 1)) as Record<string, unknown>;
          } catch {
            return null;
          }
        }
      }
    }
  }
  return null;
}

export async function extractFromYouTube(rawUrl: string): Promise<YouTubeExtractResult> {
  const videoId = extractYouTubeVideoId(rawUrl);
  if (!videoId) {
    throw new Error('Could not find a valid YouTube video ID in that URL');
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const { res } = await safeFetchExternal(canonicalUrl, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    throw new Error(`YouTube returned HTTP ${res.status}`);
  }

  const html = await res.text();
  const playerResp =
    extractBalancedJsonObject(html, 'var ytInitialPlayerResponse =') ||
    extractBalancedJsonObject(html, 'ytInitialPlayerResponse =');

  let title = 'YouTube Recipe';
  let author: string | undefined;
  let description = '';
  let transcript = '';
  let remoteThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  if (playerResp) {
    const details = playerResp.videoDetails as Record<string, unknown> | undefined;
    if (details) {
      if (typeof details.title === 'string') title = details.title;
      if (typeof details.author === 'string') author = details.author;
      if (typeof details.shortDescription === 'string') description = details.shortDescription;
      const thumbObj = details.thumbnail as { thumbnails?: Array<{ url?: string }> } | undefined;
      const thumbs = thumbObj?.thumbnails;
      if (Array.isArray(thumbs) && thumbs.length > 0) {
        remoteThumb = thumbs[thumbs.length - 1]?.url || remoteThumb;
      }
    }

    const captions = playerResp.captions as
      | {
          playerCaptionsTracklistRenderer?: {
            captionTracks?: Array<{
              baseUrl?: string;
              languageCode?: string;
              kind?: string;
            }>;
          };
        }
      | undefined;

    const tracks = captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    const chosen =
      tracks.find((t) => t.languageCode?.startsWith('en') && t.kind !== 'asr') ||
      tracks.find((t) => t.languageCode?.startsWith('en')) ||
      tracks[0];

    if (chosen?.baseUrl) {
      try {
        const { res: capRes } = await safeFetchExternal(chosen.baseUrl, {
          signal: AbortSignal.timeout(10000),
        });
        if (capRes.ok) {
          const xml = await capRes.text();
          const lines: string[] = [];
          const textTag = /<text[^>]*>([\s\S]*?)<\/text>/gi;
          let m: RegExpExecArray | null;
          while ((m = textTag.exec(xml)) !== null) {
            const cleaned = decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' '))
              .replace(/\s+/g, ' ')
              .trim();
            if (cleaned) lines.push(cleaned);
          }
          transcript = lines.join(' ').slice(0, 18000);
        }
      } catch {
        // Proceed with description + Gemini video URL fallback if captions fail
      }
    }
  } else {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch?.[1]) {
      title = decodeHtmlEntities(titleMatch[1]).replace(/\s*-\s*YouTube$/i, '').trim();
    }
  }

  const imageUrl = await downloadImageToUploads(remoteThumb);

  return {
    videoId,
    url: canonicalUrl,
    title,
    author,
    description: description.slice(0, 8000),
    transcript,
    imageUrl,
  };
}
