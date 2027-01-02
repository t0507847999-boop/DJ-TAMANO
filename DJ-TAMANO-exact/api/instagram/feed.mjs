import { ready,read,media,reels } from '../_lib/instagram.mjs';
export default async function handler(req,res) {
  if(req.method !== 'GET') return res.status(405).end();
  res.setHeader('Cache-Control','no-store');
  try {
    const account = ready && await read();
    if(!account) return res.json([]);
    const posts = req.query?.reels === '1' ? await reels(account) : await media(account);
    res.setHeader('Cache-Control','public, max-age=60, s-maxage=900, stale-while-revalidate=300');
    res.json(posts);
  } catch {
    res.status(503).json([]);
  }
}