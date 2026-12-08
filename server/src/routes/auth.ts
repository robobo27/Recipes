import crypto from 'node:crypto';
import { Router } from 'express';
import { escapeHtml } from '@recipes/shared';
import { getSettings, saveGoogleOAuthTokens, toPublicSettings } from '../db.js';

export const authRouter = Router();

interface PendingAuthState {
  verifier: string;
  createdAt: number;
  redirectUri: string;
}

const pendingStates = new Map<string, PendingAuthState>();

function pruneOldStates(): void {
  const cutoff = Date.now() - 15 * 60 * 1000;
  for (const [k, v] of pendingStates.entries()) {
    if (v.createdAt < cutoff) pendingStates.delete(k);
  }
}

function base64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export async function getValidGoogleAccessToken(): Promise<string> {
  const settings = getSettings();
  const tokens = settings.googleOAuthTokens;
  if (!tokens) {
    throw new Error('Google account is not connected. Open Settings to sign in with Google.');
  }

  if (tokens.accessToken && tokens.expiresAt > Date.now() + 60_000) {
    return tokens.accessToken;
  }

  if (!tokens.refreshToken) {
    throw new Error('Google OAuth session expired and no refresh token is stored. Please sign in again.');
  }
  if (!settings.googleClientId || !settings.googleClientSecret) {
    throw new Error('Google OAuth Client ID and Client Secret are required to refresh the token.');
  }

  const body = new URLSearchParams({
    client_id: settings.googleClientId,
    client_secret: settings.googleClientSecret,
    refresh_token: tokens.refreshToken,
    grant_type: 'refresh_token',
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(15000),
  });

  const data = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !data.access_token) {
    throw new Error(
      `Failed to refresh Google token: ${data.error_description || data.error || res.status}`
    );
  }

  const updated = {
    ...tokens,
    accessToken: data.access_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
  };
  saveGoogleOAuthTokens(updated);
  return updated.accessToken;
}

authRouter.get('/google/status', (_req, res) => {
  res.json(toPublicSettings(getSettings()));
});

authRouter.get('/google/start', (req, res) => {
  pruneOldStates();
  const settings = getSettings();
  if (!settings.googleClientId.trim() || !settings.googleClientSecret.trim()) {
    res.status(400).json({
      error: 'Please configure Google OAuth Client ID and Client Secret in Settings first.',
    });
    return;
  }

  const state = crypto.randomBytes(16).toString('hex');
  const verifier = base64Url(crypto.randomBytes(32));
  const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());

  const hostHeader = req.get('host') || 'localhost:3090';
  const defaultRedirect = `${req.protocol}://${hostHeader}/api/auth/google/callback`;
  const redirectUri = settings.googleRedirectUri.trim() || defaultRedirect;

  pendingStates.set(state, { verifier, createdAt: Date.now(), redirectUri });

  const params = new URLSearchParams({
    client_id: settings.googleClientId.trim(),
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile https://www.googleapis.com/auth/generative-language',
    access_type: 'offline',
    prompt: 'consent',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });

  const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  res.json({ authUrl, redirectUri });
});

authRouter.get('/google/callback', async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const errParam = typeof req.query.error === 'string' ? req.query.error : '';

  const renderResult = (ok: boolean, message: string) => {
    res.status(ok ? 200 : 400).send(`<!doctype html>
<html>
<head><meta charset="utf-8"><title>Google Sign-In</title></head>
<body style="font-family:system-ui,sans-serif;padding:32px;text-align:center;background:#faf8f5;color:#1c1917;">
  <h2>${ok ? 'Google Account Connected' : 'Google Sign-In Failed'}</h2>
  <p>${escapeHtml(message)}</p>
  <p style="font-size:13px;color:#57534e;">You can close this window and return to Recipes.</p>
  <script>
    if (window.opener) {
      window.opener.postMessage({ type: 'recipes-google-oauth', ok: ${ok} }, window.location.origin);
      setTimeout(() => window.close(), 1200);
    }
  </script>
</body>
</html>`);
  };

  if (errParam) {
    renderResult(false, `Google returned error: ${errParam}`);
    return;
  }

  const pending = pendingStates.get(state);
  pendingStates.delete(state);
  if (!pending || !code) {
    renderResult(false, 'Invalid or expired OAuth state.');
    return;
  }

  const settings = getSettings();
  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: settings.googleClientId.trim(),
        client_secret: settings.googleClientSecret.trim(),
        redirect_uri: pending.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: pending.verifier,
      }),
      signal: AbortSignal.timeout(15000),
    });

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenJson.access_token) {
      renderResult(
        false,
        tokenJson.error_description || tokenJson.error || `HTTP ${tokenRes.status}`
      );
      return;
    }

    let email: string | undefined;
    let name: string | undefined;
    let picture: string | undefined;
    try {
      const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        signal: AbortSignal.timeout(8000),
      });
      if (userRes.ok) {
        const profile = (await userRes.json()) as {
          email?: string;
          name?: string;
          picture?: string;
        };
        email = profile.email;
        name = profile.name;
        picture = profile.picture;
      }
    } catch {
      // Optional profile info
    }

    saveGoogleOAuthTokens({
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token || settings.googleOAuthTokens?.refreshToken,
      expiresAt: Date.now() + (tokenJson.expires_in || 3600) * 1000,
      email,
      name,
      picture,
    });

    renderResult(true, email ? `Signed in as ${email}.` : 'Authentication succeeded.');
  } catch (err) {
    renderResult(false, err instanceof Error ? err.message : String(err));
  }
});

authRouter.post('/google/disconnect', (_req, res) => {
  const updated = saveGoogleOAuthTokens(null);
  res.json(toPublicSettings(updated));
});
