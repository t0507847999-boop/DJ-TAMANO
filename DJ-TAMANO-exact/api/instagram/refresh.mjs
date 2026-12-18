import { headers,ready,renew } from '../_lib/instagram.mjs';
export default async function handler(req,res) {
  headers(res);
  const key = process.env.CRON_SECRET;
  if(!key || req.headers.authorization !== 'Bearer '+key) return res.status(401).end();
  try {
    if(ready) await renew();
    res.status(204).end();
  } catch {
    res.status(503).end();
  }
}