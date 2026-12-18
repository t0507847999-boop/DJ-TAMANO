import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from 'node:process';
import { createHandler } from './request-handler.mjs';
import { redisClient } from './sessions.mjs';
import { runRenderer } from './contract-pdf.mjs';

const production = process.env.RENDER === 'true' || process.env.NODE_ENV === 'production';
if (!production) {
  try { loadEnvFile(fileURLToPath(new URL('.env.local', import.meta.url))); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

// This Render release exposes only linked drafts and reports.
if (process.env.RENDER === 'true') {
  process.env.RECEIPT_WORKSPACE_ENABLED = 'true';
  process.env.RECEIPT_EXAMPLES_ENABLED = 'false';
}

const port = Number(process.env.PORT ?? 8000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
const origin = new URL(process.env.TAMANO_APP_ORIGIN ||
  (production ? process.env.RENDER_EXTERNAL_URL : `http://127.0.0.1:${port}`));
if (origin.href !== origin.origin + '/' || !['http:', 'https:'].includes(origin.protocol) ||
    origin.username || origin.password || (production && origin.protocol !== 'https:')) {
  throw new Error('TAMANO_APP_ORIGIN must be the public HTTPS origin in production');
}

const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY,
  UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN, TAMANO_SIGNING_MODE } = process.env;
if (production && [SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY,
  UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN].some(value => !value?.trim())) {
  throw new Error('Production requires Supabase URL and keys and Upstash Redis URL and token');
}

const handle = createHandler({
  origin: origin.origin,
  redis: production ? redisClient(UPSTASH_REDIS_REST_URL.trim(), UPSTASH_REDIS_REST_TOKEN.trim()) : undefined,
  signingMode: production ? (TAMANO_SIGNING_MODE?.trim() === 'manual' ? 'manual' : '') : undefined,
  pdfRenderer: production ? runRenderer : undefined,
  whatsappWorker: production,
});
const server = createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    res.setHeader('X-Receipt-Mode', process.env.RECEIPT_WORKSPACE_ENABLED === 'true' ? 'drafts-reports' : 'off');
    return res.end('ok');
  }
  try { await handle(req, res); }
  catch {
    if (res.headersSent) return res.destroy();
    res.writeHead(500, { 'Cache-Control': 'no-store' });
    res.end();
  }
});
server.listen(port, production ? '0.0.0.0' : '127.0.0.1',
  () => console.log(`DJ TAMANO: ${origin.origin}/admin/login`));
process.once('SIGTERM', () => server.close());
