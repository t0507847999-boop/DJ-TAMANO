import { connect,headers,ready } from '../_lib/instagram.mjs';
export default async function handler(req,res) {
  headers(res);
  res.setHeader('Content-Type','text/plain; charset=utf-8');
  if(req.method !== 'GET') return res.status(405).end();
  const {code,state} = req.query;
  const cookie = req.headers.cookie?.match(/(?:^|;\s*)__Host-igstate=([a-f0-9]{64})(?:;|$)/)?.[1];
  if(!cookie || state !== cookie || typeof code !== 'string' || !code)
    return res.status(400).end('יש להתחיל את החיבור מדף ההתחברות לאינסטגרם באתר.');
  res.setHeader('Set-Cookie','__Host-igstate=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
  if(!ready) return res.status(503).end('Instagram configuration pending');
  try {
    const backup = await connect(code);
    res.end('החשבון dj_tamano1 חובר. לגיבוי שמרו את הערך המוצפן הבא כמשתנה רגיש INSTAGRAM_SEALED ב־Vercel Production ופרסו מחדש. אל תשתפו את הערך.\n\n'+backup);
  } catch {
    res.status(502).end('החיבור לא הושלם. בדקו שהחשבון dj_tamano1 נבחר וניתנה הרשאה לקריאת המדיה.');
  }
}