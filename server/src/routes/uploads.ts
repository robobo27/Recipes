import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { UPLOADS_DIR } from '../db.js';
import { detectSafeImageExtension } from '../security.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
});

export const uploadsRouter = Router();

uploadsRouter.post('/', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No image file uploaded' });
      return;
    }

    const ext = detectSafeImageExtension(req.file.buffer);
    if (!ext) {
      res.status(400).json({
        error: 'Only valid JPEG, PNG, WebP, GIF, or AVIF image files are supported.',
      });
      return;
    }

    const filename = `upload-${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;
    await fs.writeFile(path.join(UPLOADS_DIR, filename), req.file.buffer);

    res.status(201).json({
      url: `/uploads/${filename}`,
      filename: path.basename(req.file.originalname || filename),
    });
  } catch (err) {
    next(err);
  }
});
