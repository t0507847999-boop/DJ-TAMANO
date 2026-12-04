import { AsyncLocalStorage } from 'node:async_hooks';
import { createHandler } from '../request-handler.mjs';
import { redisClient } from '../sessions.mjs';
import { remotePdfRenderer } from '../pdf-renderer.mjs';

let handle;
const previewCookies = new AsyncLocalStorage();

function configuredHandler() {
  const production = process.env.VERCEL_ENV === 'production';
  const origin = new URL(production
    ? 'https://dj-tamano-crm.vercel.app'
    : process.env.TAMANO_APP_ORIGIN || 'https://' + (process.env.VERCEL_URL || ''));
  if (origin.protocol !== 'https:' || !origin.hostname.endsWith('.vercel.app') ||
      origin.href !== origin.origin + '/') throw new Error('Invalid deployment origin');

  const requestedMode = process.env.TAMANO_SIGNING_MODE?.trim();
  const signingMode = production
    ? (requestedMode === 'manual' ? 'manual' : '')
    : (requestedMode === 'local-test' ? 'local-test' : '');
  const redis = redisClient(process.env.UPSTASH_REDIS_REST_URL, process.env.UPSTASH_REDIS_REST_TOKEN);
  const pdfRenderer = remotePdfRenderer(origin.origin, process.env.TAMANO_RENDERER_SECRET,
    process.env.VERCEL_AUTOMATION_BYPASS_SECRET, () => previewCookies.getStore());
  return createHandler({ origin: origin.origin, signingMode, hosted: true, redis, pdfRenderer });
}

export default async function crm(req, res) {
  try {
    handle ??= configuredHandler();
    const cookies = req.headers.cookie?.split(';').map(part => part.trim())
      .filter(part => part && !part.startsWith('tamano_')).join('; ');
    return await previewCookies.run(cookies, () => handle(req, res));
  } catch {
    if (res.headersSent) return res.end();
    res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ message: 'CRM configuration or service unavailable.' }));
  }
}
