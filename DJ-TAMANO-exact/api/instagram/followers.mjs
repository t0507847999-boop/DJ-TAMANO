import { getCache } from '@vercel/functions';
import { read, followers } from '../_lib/instagram.mjs';

const key = 'ig-followers-dj_tamano1-v1';
const hour = 3600000;
let pending;

async function refresh(cache) {
  const account = await read();
  if (!account) throw Error('Instagram unavailable');
  const count = await followers(account);
  const record = { followers_count: count, updatedAt: Date.now() };
  // Keep the last successful reading beyond the one-hour freshness window.
  try {
    await cache.set(key, record, { ttl: 30 * 86400 });
  } catch {
    console.warn('Follower cache write failed');
  }
  return record;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).end();
  const cache = getCache();
  const saved = await cache.get(key).catch(() => null);
  const valid = Number.isSafeInteger(saved?.followers_count) && saved.followers_count >= 0;
  if (valid && Date.now() - saved.updatedAt < hour) {
    return res.json(saved);
  }
  try {
    pending ??= refresh(cache).finally(() => { pending = undefined; });
    return res.json(await pending);
  } catch (error) {
    if (error.permissionDenied) res.setHeader('X-Follower-Status', 'permission-denied');
    if (valid) return res.json(saved);
    return res.status(503).json({ followers_count: null });
  }
}
