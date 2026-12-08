import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { UPLOADS_DIR } from './db.js';
import { authRouter } from './routes/auth.js';
import { importRouter } from './routes/import.js';
import { recipesRouter } from './routes/recipes.js';
import { settingsRouter } from './routes/settings.js';
import { uploadsRouter } from './routes/uploads.js';
import { createBasicAuthMiddleware, createRateLimiter } from './security.js';

const app = express();
app.disable('x-powered-by');
const PORT = Number(process.env.PORT || 3090);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=(self)');
  next();
});

app.use(express.json({ limit: '15mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'recipes', time: new Date().toISOString() });
});

app.use(createBasicAuthMiddleware());

app.use('/api/import/extract', createRateLimiter({ windowMs: 15 * 60 * 1000, max: 25 }));
app.use('/api/uploads', createRateLimiter({ windowMs: 15 * 60 * 1000, max: 60 }));
app.use('/api/recipes/:id/rebuild-diagram', createRateLimiter({ windowMs: 15 * 60 * 1000, max: 30 }));
app.use('/api/settings/test', createRateLimiter({ windowMs: 15 * 60 * 1000, max: 60 }));
app.use('/api/settings/ollama-models', createRateLimiter({ windowMs: 15 * 60 * 1000, max: 60 }));
app.use('/api/auth/google/start', createRateLimiter({ windowMs: 15 * 60 * 1000, max: 30 }));

app.use('/api/recipes', recipesRouter);
app.use('/api/import', importRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/auth', authRouter);
app.use('/api/uploads', uploadsRouter);
app.use(
  '/uploads',
  express.static(UPLOADS_DIR, {
    dotfiles: 'deny',
    setHeaders(res) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    },
  })
);

const clientDistCandidates = [
  process.env.CLIENT_DIST_DIR,
  path.resolve(process.cwd(), '../client/dist'),
  path.resolve(process.cwd(), 'client/dist'),
].filter((p): p is string => Boolean(p));

const clientDistDir =
  clientDistCandidates.find((p) => fs.existsSync(p)) ||
  path.resolve(process.cwd(), '../client/dist');

if (fs.existsSync(clientDistDir)) {
  app.use(express.static(clientDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
      next();
      return;
    }
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    res.status(400).json({ error: `Upload error: ${err.message}` });
    return;
  }
  const message = err instanceof Error ? err.message : 'Internal server error';
  console.error('Unhandled request error:', err);
  res.status(500).json({ error: message });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Recipes server listening on http://0.0.0.0:${PORT}`);
});
