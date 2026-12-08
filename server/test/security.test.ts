import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response } from 'express';
import {
  assertSafeExternalUrl,
  createBasicAuthMiddleware,
  decryptSecret,
  detectSafeImageExtension,
  encryptSecret,
  isPrivateOrReservedIp,
  isValidYouTubeVideoId,
  sanitizeHttpUrl,
  sanitizeImageUrl,
} from '../src/security.js';

test('detectSafeImageExtension validates magic bytes and rejects SVG/HTML/text', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const gif = Buffer.from('GIF89a000000', 'ascii');
  const webp = Buffer.from('RIFF1234WEBP', 'ascii');
  const avif = Buffer.from('\x00\x00\x00\x1cftypavif', 'binary');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const html = Buffer.from('<!doctype html><script>alert(1)</script>');

  assert.equal(detectSafeImageExtension(jpeg), '.jpg');
  assert.equal(detectSafeImageExtension(png), '.png');
  assert.equal(detectSafeImageExtension(gif), '.gif');
  assert.equal(detectSafeImageExtension(webp), '.webp');
  assert.equal(detectSafeImageExtension(avif), '.avif');
  assert.equal(detectSafeImageExtension(svg), null);
  assert.equal(detectSafeImageExtension(html), null);
  assert.equal(detectSafeImageExtension(Buffer.from('tiny')), null);
});

test('isPrivateOrReservedIp blocks IPv4 and IPv6 private/loopback/metadata addresses', () => {
  for (const ip of [
    '127.0.0.1',
    '10.0.0.5',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.10',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    '::ffff:7f00:1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
  ]) {
    assert.equal(isPrivateOrReservedIp(ip), true, `Expected ${ip} to be blocked`);
  }

  for (const ip of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:4700:4700::1111']) {
    assert.equal(isPrivateOrReservedIp(ip), false, `Expected ${ip} to be allowed`);
  }
});

test('sanitizeHttpUrl and sanitizeImageUrl restrict dangerous schemes and paths', () => {
  assert.equal(sanitizeHttpUrl('https://example.com/recipe'), 'https://example.com/recipe');
  assert.equal(sanitizeHttpUrl('http://example.com:8080/a'), 'http://example.com:8080/a');
  assert.equal(sanitizeHttpUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeHttpUrl('data:text/html,<script>'), null);
  assert.equal(sanitizeHttpUrl('file:///etc/passwd'), null);

  assert.equal(sanitizeImageUrl('/uploads/recipe-123.jpg'), '/uploads/recipe-123.jpg');
  assert.equal(sanitizeImageUrl('/uploads/../secret.txt'), null);
  assert.equal(sanitizeImageUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeImageUrl('https://cdn.example.com/a.jpg'), 'https://cdn.example.com/a.jpg');
});

test('assertSafeExternalUrl blocks localhost, internal hostnames, private IPs, and metadata endpoints', async () => {
  for (const blocked of [
    'http://localhost:3090/api/settings',
    'http://127.0.0.1:11434/api/tags',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]:3090/',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://host.docker.internal:11434/',
    'ftp://example.com/file',
  ]) {
    await assert.rejects(() => assertSafeExternalUrl(blocked), /Blocked|Only http/);
  }
});

test('isValidYouTubeVideoId rejects path/query injection payloads', () => {
  assert.equal(isValidYouTubeVideoId('dQw4w9WgXcQ'), true);
  assert.equal(isValidYouTubeVideoId('shortId99'), true);
  assert.equal(isValidYouTubeVideoId('abc/../../etc'), false);
  assert.equal(isValidYouTubeVideoId('abc?foo=bar'), false);
  assert.equal(isValidYouTubeVideoId('short'), false);
});

test('createBasicAuthMiddleware enforces credentials when APP_PASSWORD is set and skips /api/health', () => {
  const prevPass = process.env.APP_PASSWORD;
  const prevUser = process.env.APP_USERNAME;

  try {
    process.env.APP_USERNAME = 'chef';
    process.env.APP_PASSWORD = 'secret-password';
    const mw = createBasicAuthMiddleware();

    const makeRes = () => {
      const headers: Record<string, string> = {};
      let statusCode = 200;
      let body: unknown = null;
      const res = {
        setHeader(k: string, v: string) {
          headers[k] = v;
        },
        status(code: number) {
          statusCode = code;
          return res;
        },
        json(payload: unknown) {
          body = payload;
          return res;
        },
      } as unknown as Response;
      return { res, getStatus: () => statusCode, getHeaders: () => headers, getBody: () => body };
    };

    // Health endpoint is exempt
    let nextCalled = false;
    mw({ path: '/api/health', headers: {} } as Request, makeRes().res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, true);

    // Unauthenticated API call returns 401
    const unauth = makeRes();
    nextCalled = false;
    mw({ path: '/api/recipes', headers: {} } as Request, unauth.res, () => {
      nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(unauth.getStatus(), 401);
    assert.match(unauth.getHeaders()['WWW-Authenticate'] || '', /^Basic /);

    // Valid Basic Auth succeeds
    const token = Buffer.from('chef:secret-password').toString('base64');
    const authed = makeRes();
    nextCalled = false;
    mw(
      { path: '/api/recipes', headers: { authorization: `Basic ${token}` } } as Request,
      authed.res,
      () => {
        nextCalled = true;
      }
    );
    assert.equal(nextCalled, true);
  } finally {
    if (prevPass === undefined) delete process.env.APP_PASSWORD;
    else process.env.APP_PASSWORD = prevPass;
    if (prevUser === undefined) delete process.env.APP_USERNAME;
    else process.env.APP_USERNAME = prevUser;
  }
});

test('encryptSecret and decryptSecret round-trip when SETTINGS_ENCRYPTION_KEY is set and keep plaintext legacy compatibility', () => {
  const prev = process.env.SETTINGS_ENCRYPTION_KEY;
  try {
    process.env.SETTINGS_ENCRYPTION_KEY = 'unit-test-master-key';
    const cipher = encryptSecret('AIzaTestSecret123');
    assert.ok(cipher.startsWith('enc:v1:'));
    assert.notEqual(cipher, 'AIzaTestSecret123');
    assert.equal(decryptSecret(cipher), 'AIzaTestSecret123');

    // Legacy plaintext stored before key was enabled still reads cleanly
    assert.equal(decryptSecret('legacy-plain-key'), 'legacy-plain-key');

    // Wrong key returns empty string rather than throwing
    process.env.SETTINGS_ENCRYPTION_KEY = 'wrong-key';
    assert.equal(decryptSecret(cipher), '');
  } finally {
    if (prev === undefined) delete process.env.SETTINGS_ENCRYPTION_KEY;
    else process.env.SETTINGS_ENCRYPTION_KEY = prev;
  }
});
