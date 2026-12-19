import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAdmin } from './admin-server.mjs';
import { managerContractPath, managerLoginPath } from './admin/contract-route.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const types = {
  '.webp':'image/webp', '.html': 'text/html; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};
const staticAdmin = new Set([
  'admin/music.mjs','admin/music-model.mjs','admin/music-live.mjs','admin/music.css',
  'admin/music-share.html','admin/music-share.mjs','admin/music-offline.html','admin/music-offline.mjs','admin/reviews.mjs','admin/reviews.css','admin/thanks.html','admin/thanks.mjs','admin/tamano-2026.png','admin/logo-mark.webp','admin/admin.css', 'admin/app.mjs', 'admin/data.mjs', 'admin/google-calendar.mjs',
  'admin/receipt-ui.mjs', 'admin/linked-receipt-ui.mjs',
  'admin/runtime.mjs', 'admin/ui.mjs', 'admin/sign/sign.mjs', 'admin/login.mjs',
  'admin/sign/status.mjs', 'admin/sign/pad.mjs', 'admin/sign/customer.mjs',
  'admin/pwa.mjs', 'admin/sw.mjs', 'admin/recycle.mjs', 'admin/push-settings.mjs',
  'admin/contract-route.mjs', 'admin/quote-ui.mjs', 'admin/quote-defaults.mjs', 'admin/quote-client.mjs', 'admin/quote-book.mjs', 'admin/quote-book.css', 'admin/manifest.webmanifest',
  'admin/icon-180.png', 'admin/icon-192.png', 'admin/icon-512.png', 'admin/quote-share-v1.jpg']);
const protectedPages = new Map([
  ['/admin', 'admin/index.html'], ['/admin/', 'admin/index.html'], ['/admin/index.html', 'admin/index.html'],
  ['/admin/sign', 'admin/sign/index.html'], ['/admin/sign/', 'admin/sign/index.html'],
  ['/admin/sign/index.html', 'admin/sign/index.html'],
]);
const redirect = (res, location) => { res.writeHead(303, { Location: location }); res.end(); };
const json = (res, status, value) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
};
export function createHandler({ origin, hosted = false, redis, signingMode, pdfRenderer, whatsappWorker }) {
  const authority = new URL(origin).host;
  const url = (process.env.SUPABASE_URL || '').trim();
  const key = (process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
  if (url || key) {
    const project = new URL(url);
    if (project.protocol !== 'https:' || project.pathname !== '/' || project.username || project.password ||
        project.search || project.hash || !project.hostname.endsWith('.supabase.co') ||
        !/^sb_publishable_[\w-]+$/.test(key)) {
      throw new Error('Set the hosted Supabase URL and sb_publishable_ key in the server environment.');
    }
  }
  const pdfStorageKey = process.env.SUPABASE_SECRET_KEY?.trim() || '';
  if (pdfStorageKey && (!url || !pdfStorageKey.startsWith('sb_secret_'))) throw new Error('Invalid server-only Storage key.');
  const admin = createAdmin(url, key, origin, pdfStorageKey, { redis, signingMode, pdfRenderer, whatsappWorker });
  return async function handle(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.headers.host !== authority) return json(res, 403, { error: 'invalid_host' });
    const request = new URL(req.url, origin);
    let path = request.pathname;
    if (path === '/webhooks/whatsapp' && admin.whatsappWebhook) {
      try { return await admin.whatsappWebhook(req, res, request, json); }
      catch (error) { return admin.failure(res, error, json); }
    }
    if (hosted && path === '/api/crm') {
      const originalPath = request.searchParams.get('__tamano_path');
      if (!originalPath || !/^\/(admin|sign|quote)(?:\/|$)/.test(originalPath)) return json(res, 404, { error: 'not_found' });
      request.searchParams.delete('__tamano_path');
      path = originalPath;
      req.url = path + request.search;
    }
    if (path === '/' || path === '/admin' || path.startsWith('/admin/') || path === '/sign' || path.startsWith('/sign/')) {
      res.setHeader('Cache-Control', 'no-store');
      if (path.startsWith('/sign/')) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    }
    if (path.startsWith('/quote/')) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.setHeader('Referrer-Policy', 'no-referrer');
      try { return await admin.customerQuote(req, res, path, json); }
      catch (error) { return admin.failure(res, error, json); }
    }
    if (path.startsWith('/sign/api/')) {
      try { return await admin.customerSigning(req, res, path.slice('/sign/api/'.length), json); }
      catch (error) { return admin.failure(res, error, json); }
    }
    if (path==='/admin/feed'||path==='/admin/feedback') {
      try {return await admin.reviewRoute(req,res,path,json)}
      catch(error){return admin.failure(res,error,json)}
    }
    if (path.startsWith('/admin/api/')) {
      try { return await admin.api(req, res, path, json); }
      catch (error) { return admin.failure(res, error, json); }
    }
    if (!['GET', 'HEAD'].includes(req.method)) return json(res, 405, { error: 'method_not_allowed' });
    if (path === '/') return redirect(res, '/admin/login');
    const protectedFile = protectedPages.get(path);
    const loginPage = path === '/admin/login' || path === '/admin/login/';
    try {
      if (protectedFile && !(await admin.authorized(req))) {
        return redirect(res, managerLoginPath(path + request.search));
      }
      if (loginPage && await admin.authorized(req)) {
        return redirect(res, managerContractPath(request.searchParams.get('next')) || '/admin/');
      }
    } catch (error) { return admin.failure(res, error, json); }
    if (path === '/admin' || path === '/admin/sign') return redirect(res, path + '/' + request.search);
    const signPage = /^\/sign\/[a-f0-9]{64}$/.test(path);
    const file = protectedFile || (loginPage ? 'admin/login.html' : signPage ? 'admin/sign/customer.html' : path.slice(1));
    if (!protectedFile && !loginPage && !signPage && !staticAdmin.has(file)) {
      return json(res, 404, { error: 'not_found' });
    }
    const filename = join(root, file);
    try {
      const info = await stat(filename);
      if (!info.isFile()) return json(res, 404, { error: 'not_found' });
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
      let start = 0;
      let end = info.size - 1;
      if (range) {
        start = Number(range[1]);
        end = range[2] ? Math.min(end, Number(range[2])) : end;
        if (start > end) {
          res.setHeader('Content-Range', 'bytes */' + info.size);
          return json(res, 416, { error: 'invalid_range' });
        }
        res.setHeader('Content-Range', `bytes ${start}-${end}/${info.size}`);
      }
      res.writeHead(range ? 206 : 200, { 'Content-Type': types[extname(file)] || 'application/octet-stream',
        'Accept-Ranges': 'bytes', 'Content-Length': Math.max(0, end - start + 1) });
      if (req.method === 'HEAD' || !info.size) return res.end();
      const stream = createReadStream(filename, { start, end });
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    } catch {
      json(res, 404, { error: 'not_found' });
    }
  };
}
