import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { initDb, closeDb } from './db.js';
import { api } from './api.js';
import { social } from './social.js';
import { phase3 } from './phase3.js';
import { uploadDir } from './core.js';

const app = express();
const port = Number(process.env.PORT) || 3000;
const distDir = path.join(process.cwd(), 'dist');

app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://unpkg.com",
      "media-src 'self' blob:",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  );
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

app.get('/healthz', (req, res) => res.json({ ok: true }));
app.use('/uploads', express.static(uploadDir, { maxAge: '30d', immutable: true, index: false }));
app.use('/api', phase3);
app.use('/api', api);
app.use('/api', social);

app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint not found.' }));

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { index: false, maxAge: '1h' }));
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'That file is too large. Photos can be 10 MB, videos 60 MB.' });
  }
  if (error?.code === 'LIMIT_FILE_COUNT' || error?.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ error: 'Too many files. Attach 1-5 photos or one video.' });
  }
  console.error('[api error]', error);
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});

async function start() {
  await initDb();
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`Real Kenpoly Society running on http://0.0.0.0:${port}`);
  });

  const shutdown = async () => {
    server.close();
    await closeDb();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((error) => {
  console.error('Failed to start server:', error);
  process.exit(1);
});
