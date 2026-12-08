import crypto from 'node:crypto';
import dns from 'node:dns';
import net from 'node:net';
import type { Request, Response as ExpressResponse, NextFunction, RequestHandler } from 'express';

export type SafeImageExt = '.jpg' | '.png' | '.gif' | '.webp' | '.avif';

export const EXT_TO_IMAGE_MIME: Record<SafeImageExt, string> = {
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
};

/**
 * Inspect magic bytes to detect a safe raster image format.
 * Rejects SVG, HTML, text, and arbitrary binary payloads.
 */
export function detectSafeImageExtension(buf: Buffer): SafeImageExt | null {
  if (!buf || buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return '.jpg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return '.png';
  }

  // GIF: GIF87a or GIF89a
  const gifSig = buf.subarray(0, 6).toString('ascii');
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
    return '.gif';
  }

  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return '.webp';
  }

  // AVIF / HEIF ISO BMFF: ....ftyp(avif|avis|mif1)
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1') {
      return '.avif';
    }
  }

  return null;
}

export function sanitizeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\/uploads\/[A-Za-z0-9._-]+$/.test(trimmed) && !trimmed.includes('..')) {
    return trimmed;
  }
  return sanitizeHttpUrl(trimmed);
}

export function isValidYouTubeVideoId(id: string): boolean {
  return /^[A-Za-z0-9_-]{6,20}$/.test(id);
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null;
    num = ((num << 8) | octet) >>> 0;
  }
  return num;
}

function inCidr4(ipInt: number, baseStr: string, prefixLen: number): boolean {
  const base = ipv4ToInt(baseStr);
  if (base === null) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (base & mask);
}

function isPrivateIpv4(ip: string): boolean {
  const ipInt = ipv4ToInt(ip);
  if (ipInt === null) return true;
  return (
    inCidr4(ipInt, '0.0.0.0', 8) ||
    inCidr4(ipInt, '10.0.0.0', 8) ||
    inCidr4(ipInt, '100.64.0.0', 10) ||
    inCidr4(ipInt, '127.0.0.0', 8) ||
    inCidr4(ipInt, '169.254.0.0', 16) ||
    inCidr4(ipInt, '172.16.0.0', 12) ||
    inCidr4(ipInt, '192.0.0.0', 24) ||
    inCidr4(ipInt, '192.168.0.0', 16) ||
    inCidr4(ipInt, '198.18.0.0', 15) ||
    inCidr4(ipInt, '224.0.0.0', 4) ||
    inCidr4(ipInt, '240.0.0.0', 4)
  );
}

function expandIpv6(raw: string): number[] | null {
  const withoutZone = raw.split('%')[0].toLowerCase();
  // Handle ::ffff:a.b.c.d dotted-quad tail
  let addr = withoutZone;
  const lastColon = addr.lastIndexOf(':');
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes('.')) {
    const v4Part = addr.slice(lastColon + 1);
    const v4Int = ipv4ToInt(v4Part);
    if (v4Int === null) return null;
    const hi = ((v4Int >>> 16) & 0xffff).toString(16);
    const lo = (v4Int & 0xffff).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = addr.split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':').filter((s) => s.length > 0) : [];
  const right =
    halves.length === 2 && halves[1] ? halves[1].split(':').filter((s) => s.length > 0) : [];

  if (halves.length === 1 && left.length !== 8) return null;
  if (halves.length === 2 && left.length + right.length >= 8) return null;

  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  const groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  if (groups.length !== 8) return null;

  const words: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    words.push(parseInt(g, 16));
  }
  return words;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const trimmed = ip.trim().replace(/^\[|\]$/g, '');
  const version = net.isIP(trimmed);
  if (version === 4) {
    return isPrivateIpv4(trimmed);
  }
  if (version === 6) {
    const words = expandIpv6(trimmed);
    if (!words) return true;

    // :: (unspecified) and ::1 (loopback)
    const allZeroPrefix = words.slice(0, 7).every((w) => w === 0);
    if (allZeroPrefix && (words[7] === 0 || words[7] === 1)) {
      return true;
    }

    // ::ffff:0:0/96 (IPv4-mapped IPv6)
    if (
      words[0] === 0 &&
      words[1] === 0 &&
      words[2] === 0 &&
      words[3] === 0 &&
      words[4] === 0 &&
      words[5] === 0xffff
    ) {
      const v4 = `${(words[6] >>> 8) & 0xff}.${words[6] & 0xff}.${(words[7] >>> 8) & 0xff}.${words[7] & 0xff}`;
      return isPrivateIpv4(v4);
    }

    // fc00::/7 (Unique Local Addresses: fc00 - fdff)
    if ((words[0] & 0xfe00) === 0xfc00) return true;

    // fe80::/10 (Link-local: fe80 - febf)
    if ((words[0] & 0xffc0) === 0xfe80) return true;

    // ff00::/8 (Multicast)
    if ((words[0] & 0xff00) === 0xff00) return true;

    return false;
  }
  return true;
}

export async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are supported');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.home.arpa') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('Blocked internal or local network URL');
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Blocked private or reserved IP address');
    }
    return parsed;
  }

  const records = await dns.promises.lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Could not resolve hostname');
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Blocked URL resolving to a private or reserved IP address');
    }
  }

  return parsed;
}

export async function safeFetchExternal(
  rawUrl: string,
  init: RequestInit = {},
  maxRedirects = 5
): Promise<{ res: Response; finalUrl: string }> {
  let currentUrl = rawUrl;
  let currentMethod = (init.method || 'GET').toUpperCase();
  let currentBody = init.body;

  for (let i = 0; i <= maxRedirects; i++) {
    const validated = await assertSafeExternalUrl(currentUrl);
    const res = await fetch(validated.toString(), {
      ...init,
      method: currentMethod,
      body: currentBody,
      redirect: 'manual',
    });

    if (
      res.status === 301 ||
      res.status === 302 ||
      res.status === 303 ||
      res.status === 307 ||
      res.status === 308
    ) {
      const location = res.headers.get('location');
      if (!location) {
        return { res, finalUrl: validated.toString() };
      }
      await res.body?.cancel().catch(() => {});
      if (res.status === 303 && currentMethod !== 'GET' && currentMethod !== 'HEAD') {
        currentMethod = 'GET';
        currentBody = undefined;
      }
      currentUrl = new URL(location, validated).toString();
      continue;
    }

    return { res, finalUrl: validated.toString() };
  }

  throw new Error('Too many redirects');
}

function sha256Digest(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function timingSafeEqualString(a: string, b: string): boolean {
  return crypto.timingSafeEqual(sha256Digest(a), sha256Digest(b));
}

export function createBasicAuthMiddleware(): RequestHandler {
  return (req: Request, res: ExpressResponse, next: NextFunction) => {
    const expectedPassword = process.env.APP_PASSWORD?.trim();
    if (!expectedPassword) {
      next();
      return;
    }
    if (req.path === '/api/health') {
      next();
      return;
    }

    const expectedUsername = process.env.APP_USERNAME?.trim() || 'admin';
    const header = req.headers.authorization || '';
    if (header.startsWith('Basic ')) {
      try {
        const decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8');
        const colonIdx = decoded.indexOf(':');
        if (colonIdx >= 0) {
          const user = decoded.slice(0, colonIdx);
          const pass = decoded.slice(colonIdx + 1);
          const userOk = timingSafeEqualString(user, expectedUsername);
          const passOk = timingSafeEqualString(pass, expectedPassword);
          if (userOk && passOk) {
            next();
            return;
          }
        }
      } catch {
        // Fall through to 401
      }
    }

    res.setHeader('WWW-Authenticate', 'Basic realm="Recipes"');
    res.status(401).json({ error: 'Authentication required' });
  };
}

export function createRateLimiter(opts: { windowMs: number; max: number }): RequestHandler {
  const hits = new Map<string, { count: number; resetAt: number }>();

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, Math.max(opts.windowMs, 60_000));
  cleanup.unref();

  return (req: Request, res: ExpressResponse, next: NextFunction) => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const existing = hits.get(key);

    if (!existing || existing.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + opts.windowMs });
      next();
      return;
    }

    existing.count += 1;
    if (existing.count > opts.max) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }

    next();
  };
}

function getEncryptionKey(): Buffer | null {
  const raw = process.env.SETTINGS_ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function encryptSecret(plaintext: string): string {
  if (!plaintext) return '';
  const key = getEncryptionKey();
  if (!key) return plaintext;

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(value: string): string {
  if (!value) return '';
  if (!value.startsWith('enc:v1:')) return value;

  const key = getEncryptionKey();
  if (!key) return '';

  const parts = value.split(':');
  if (parts.length !== 5) return '';

  try {
    const iv = Buffer.from(parts[2], 'base64');
    const tag = Buffer.from(parts[3], 'base64');
    const ciphertext = Buffer.from(parts[4], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}
