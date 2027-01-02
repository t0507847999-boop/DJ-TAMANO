import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { getCache } from '@vercel/functions';

export const redirect = 'https://dj-tamano.vercel.app/api/instagram/callback';
export const { META_APP_ID: app, META_CONFIG_ID: config, META_APP_SECRET: secret } = process.env;
export const version = 'v25.0';
export const ready = Boolean(app && config && secret);
const key = () => createHash('sha256').update('dj-tamano/instagram/' + secret).digest();
const cache = () => getCache();
const slot = 'ig-dj_tamano1-' + app;
const day = 86400;

export function seal(record) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(record)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}
function open(value) {
  const bytes = Buffer.from(value, 'base64url');
  const cipher = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]));
}
export async function read() {
  const saved = process.env.INSTAGRAM_SEALED;
  const cached = await cache().get(slot).catch(() => null);
  const candidates = [];
  for (const value of [cached, saved]) {
    if (!value) continue;
    try { candidates.push(open(value)); } catch {}
  }
  return candidates.sort((a,b) => b.issued - a.issued)[0];
}
async function store(record) {
  const value = seal(record);
  await cache().set(slot, value, { ttl: 30 * day });
  return value;
}
async function graph(path, query, token) {
  const url = new URL('https://graph.facebook.com/' + version + '/' + path);
  url.search = new URLSearchParams(query);
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: token ? {Authorization: 'Bearer ' + token} : {} });
  if (!response.ok) {
    const error = Error('Meta request failed');
    if (query.fields === 'followers_count,username') {
      const body = await response.json().catch(() => null);
      const code = body?.error?.code;
      error.permissionDenied = code === 10 || (code >= 200 && code < 300);
    }
    throw error;
  }
  const data = await response.json();
  if (data.error) throw Error('Meta rejected request');
  return data;
}
async function exchange(params) {
  const result = await graph('oauth/access_token', {client_id: app, client_secret: secret, ...params});
  if (!result.access_token) throw Error('Missing token');
  const issued = Date.now();
  return { token: result.access_token, issued,
    expires: result.expires_in > 0 ? issued + result.expires_in * 1000 : null };
}
export async function connect(code) {
  const auth = await exchange({code, redirect_uri:redirect});
  let after;
  for (let i=0; i<15; i++) {
    const page = await graph('me/assigned_instagram_accounts',
      {fields:'id,username',limit:50,...(after ? {after} : {})},auth.token);
    const account = page.data.find(a => a.username?.toLowerCase() === 'dj_tamano1');
    if (account && /^\d+$/.test(account.id)) {
      const old = await read();
      if (old && old.id !== account.id) throw Error('Account mismatch');
      const record = {...auth,id:account.id};
      await media(record);
      return store(record);
    }
    after = page.paging?.cursors?.after;
    if (!after) break;
  }
  throw Error('Missing account');
}
export async function renew() {
  const record = await read();
  if (!record) return false;
  if (record.expires && record.expires - Date.now() < 14 * day * 1000) {
    const updated = {...await exchange({grant_type:'fb_exchange_token',fb_exchange_token:record.token}),id:record.id};
    await media(updated);
    await store(updated);
  } else if (Date.now() - record.issued > 20 * day * 1000) {
    await store(record);
  }
  return true;
}
// Follow only Graph cursors, never an arbitrary URL from a paging response.
async function* pages(path, fields, token, first) {
  const seen = new Set();
  let page = first ?? await graph(path, {fields, limit: 30}, token);
  while (page) {
    yield* page.data;
    const after = page.paging?.cursors?.after;
    if (!page.paging?.next || !after || seen.has(after)) break;
    seen.add(after);
    page = await graph(path, {fields, limit: 30, after}, token);
  }
}

export async function followers({token,id}) {
  const {followers_count, username} = await graph(id, {fields:'followers_count,username'}, token);
  if (username?.toLowerCase() !== 'dj_tamano1' ||
      !Number.isSafeInteger(followers_count) || followers_count < 0) {
    throw Error('Invalid Instagram follower response');
  }
  return followers_count;
}

export async function media({token,id}) {
  const childFields = 'id,media_type,media_url';
  const fields = 'id,media_type,media_product_type,media_url,permalink,caption,children.limit(20){' + childFields + '}';
  const photos = [];
  const seen = new Set();
  for await (const post of pages(id+'/media', fields, token)) {
    if (post.media_product_type === 'REELS' ||
        !/^https:\/\/(www\.)?instagram\.com\/p\/[\w-]+\/?(?:\?.*)?$/i.test(post.permalink)) continue;
    const items = post.media_type === 'CAROUSEL_ALBUM'
      ? pages(post.id+'/children', childFields, token, post.children)
      : [post];
    for await (const item of items) {
      const image = item.media_url;
      if (item.media_type !== 'IMAGE' || !/^https:\/\/[\w.-]+\.(cdninstagram\.com|fbcdn\.net)\//i.test(image)) continue;
      // One photo per post, including multi-photo carousels.
      const key = new URL(post.permalink).pathname.split('/')[2];
      if (seen.has(key)) continue;
      seen.add(key);
      photos.push({image, link:post.permalink, alt:post.caption?.slice(0,150) || 'DJ TAMANO באינסטגרם', type:'IMAGE'});
      if (photos.length === 6) return photos;
      break;
    }
  }
  return photos;
}
// Only publish official Reel permalinks and cover images. Never proxy or store video/audio.
export async function reels({token,id}) {
  const fields = 'id,media_type,media_product_type,thumbnail_url,permalink,caption';
  const result = [];
  const seen = new Set();
  let scanned = 0;
  for await (const post of pages(id+'/media', fields, token)) {
    if (++scanned > 120) break;
    if (post.media_type !== 'VIDEO' || post.media_product_type !== 'REELS') continue;
    const match = /^https:\/\/(?:www\.)?instagram\.com\/(?:reel|p)\/([\w-]+)\/?(?:\?.*)?$/i.exec(post.permalink || '');
    if (!match || seen.has(match[1])) continue;
    seen.add(match[1]);
    const image = /^https:\/\/[\w.-]+\.(?:cdninstagram\.com|fbcdn\.net)\//i.test(post.thumbnail_url || '') ? post.thumbnail_url : null;
    result.push({image, link:'https://www.instagram.com/reel/'+match[1]+'/',
      alt:post.caption?.slice(0,150) || 'רילס של DJ TAMANO', type:'REEL'});
    if (result.length === 6) break;
  }
  return result;
}
export function headers(res) {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
}