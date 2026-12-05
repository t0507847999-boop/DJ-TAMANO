import { createHash, randomBytes } from 'node:crypto';
import { quoteHtml, quotePdf, quoteShareHtml } from './quote-document.mjs';
import { normalizeWhatsAppRecipient } from './whatsapp-server.mjs';

const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const tokenPattern = /^[a-f0-9]{64}$/;
const digest = token => createHash('sha256').update(token).digest('hex');
const textLimits = {
  headerLabel: 54, experienceLabel: 48, experienceTitle: 70, experienceIntro: 230,
  servicesHeading: 54, coupleLabel: 35, dateLabel: 35, venueLabel: 35,
  couple: 100, venue: 110, quote: 230, priceLabel: 48, priceTitle: 70,
  priceIntro: 55, totalLabel: 36, depositLabel: 36, balanceLabel: 36, depositText: 75, balanceText: 75,
  packageTitle: 54, termsTitle: 48, terms: 240, contactTitle: 48, phone: 32, customerPhone: 254,
};
const serviceIcons = ['headphones', 'message', 'note', 'shield', 'wave', 'check'];
const emailPattern = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export function quoteInput(data) {
  const read = (value, max) => typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null;
  const content = {};
  for (const [key, max] of Object.entries(textLimits)) {
    content[key] = read(data[key], max);
    if (!content[key]) return null;
  }
  if (!idPattern.test(data.eventId || '') || !/^\d{4}-\d{2}-\d{2}$/.test(data.date || '') ||
      !Number.isInteger(data.totalCents) || data.totalCents < 1 || data.totalCents > 1000000000 ||
      !Number.isInteger(data.depositPercent) || data.depositPercent < 0 || data.depositPercent > 100) return null;
  const date = new Date(data.date + 'T12:00:00Z');
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== data.date) return null;
  const email = data.customerEmail ?? '';
  if (typeof email !== 'string' || email.length > 254 || (email.trim() && !emailPattern.test(email.trim()))) return null;
  if (!Array.isArray(data.services) || data.services.length < 1 || data.services.length > 5 ||
      !Array.isArray(data.package) || data.package.length < 1 || data.package.length > 5) return null;
  content.services = data.services.map((item, index) => ({
    title: read(item?.title, 80), text: read(item?.text, 190), icon: serviceIcons[index],
  }));
  content.package = data.package.map(item => read(item, 105));
  if (content.services.some(item => !item.title || !item.text) || content.package.some(item => !item)) return null;
  try {
    content.customerPhoneIntl = normalizeWhatsAppRecipient(content.customerPhone);
    content.phoneIntl = normalizeWhatsAppRecipient(content.phone);
  } catch { return null; }
  return { ...content, date: data.date, eventId: data.eventId, customerEmail: email.trim(),
    totalCents: data.totalCents, depositPercent: data.depositPercent };
}

export function createQuotes({ service, origin, signaturePush, redis, HttpError, readJson }) {
  function checked({ data, error }) {
    if (!error) return data;
    if (['PGRST205','PGRST202','42P01'].includes(error.code)) {
      throw new HttpError(503, 'הצעות המחיר יופעלו לאחר החלת המיגרציה ב־Supabase.');
    }
    const errors = {
      QUOTE_LINK: [404, 'קישור ההצעה שגוי או שפג תוקפו.'],
      QUOTE_MISSING: [404, 'הצעת המחיר לא נמצאה.'],
      QUOTE_ACCESS: [403, 'אין הרשאה לפעולה זו.'],
      QUOTE_LOCKED: [409, 'הצעה שאושרה נעולה לעריכה.'],
      QUOTE_NOT_ACCEPTED: [409, 'אפשר ליצור חוזה לאחר שהלקוח אישר את ההצעה.'],
      QUOTE_INPUT: [400, 'בדקו את פרטי ההצעה ואת האירוע המקושר.'],
      RECYCLE_LOCK: [409, 'האירוע בסל המיחזור. יש לשחזר אותו לפני יצירת החוזה.'],
    };
    if (Object.hasOwn(errors, error.message)) throw new HttpError(...errors[error.message]);
    throw error;
  }

  function sendHtml(res, html) {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:; font-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    });
    return res.end(html);
  }

  async function view(res, quote, pdfLink, publicView = false) {
    return sendHtml(res, await quoteHtml(quote, { publicView, pdfLink }));
  }

  async function download(res, quote) {
    let bytes;
    try { bytes = await quotePdf(quote); }
    catch (error) {
      if (error.message === 'QUOTE_PDF_OVERFLOW') throw new HttpError(409, 'הטקסט ארוך מדי לשני עמודי A4. קצרו את הנוסח ונסו שוב.');
      if (error.message === 'QUOTE_PDF_BUSY') throw new HttpError(429, 'הפקת PDF אחרת מתבצעת. נסו שוב בעוד רגע.');
      throw error;
    }
    res.writeHead(200, { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store', 'Content-Length': bytes.length,
      'Content-Disposition': 'attachment; filename="DJ-TAMANO-wedding-proposal.pdf"' });
    return res.end(bytes);
  }

  async function admin(req, res, path, client, json) {
    const match = /^\/admin\/api\/quotes(?:\/([a-f0-9-]{36})(?:\/(issue|convert|document))?)?$/.exec(path);
    if (!match || (match[1] && !idPattern.test(match[1]))) throw new HttpError(404, 'הצעת המחיר לא נמצאה.');
    const [, id, action] = match;
    const table = () => client.from('crm_quotes');
    const columnList = 'id,event_id,state,content,updated_at,accepted_at,contract_id';
    const change = (mode, data) => client.rpc('crm_quote_change', { p_action: mode, p_id: id ?? null, p_data: data });
    if (req.method === 'GET') {
      if (!id) {
        const page = Number(new URL(req.url, origin).searchParams.get('page') || 0);
        if (!Number.isSafeInteger(page) || page < 0 || page > 10000) throw new HttpError(400, 'מספר עמוד לא תקין.');
        const quotes = checked(await table().select(columnList).order('updated_at', { ascending: false })
          .order('id').range(page * 40, page * 40 + 40));
        return json(res, 200, { quotes: quotes.slice(0, 40), next: quotes.length > 40 });
      }
      const quote = checked(await table().select(columnList).eq('id', id).maybeSingle());
      if (!quote) throw new HttpError(404, 'הצעת המחיר לא נמצאה.');
      if (!action) return json(res, 200, quote);
      if (action === 'document') {
        if (new URL(req.url, origin).searchParams.get('format') === 'pdf') return download(res, quote);
        return view(res, quote, path + '?format=pdf');
      }
    }
    if (req.method === 'POST') {
      if (action === 'issue') {
        const token = randomBytes(32).toString('hex');
        checked(await change('issue', { hash: digest(token) }));
        return json(res, 200, { link: origin + '/quote/' + token });
      }
      if (action === 'convert') return json(res, 200, checked(await change('convert', {})));
      if (!action) {
        const content = quoteInput(await readJson(req));
        if (!content) throw new HttpError(400, 'בדקו את השדות, מספרי הטלפון, התאריך והמחיר.');
        return json(res, 200, checked(await change('save', content)));
      }
    }
    throw new HttpError(405, 'הפעולה אינה זמינה.');
  }

  async function customer(req, res, path, json) {
    const [, token, action] = /^\/quote\/([^/]+)(?:\/(accept|pdf|book))?$/.exec(path) || [];
    if (!service || !tokenPattern.test(token || '')) throw new HttpError(404, 'קישור ההצעה אינו זמין.');
    if ((req.method === 'GET' || req.method === 'HEAD') && !action) {
      // Link-preview fetchers only get public branding. The browser loads the
      // private booklet separately and rechecks the existing token and expiry.
      return sendHtml(res, quoteShareHtml(origin, path + '/pdf'));
    }
    if (req.method === 'POST' && action === 'book') {
      if (req.headers.origin !== origin) throw new HttpError(403, 'מקור הבקשה אינו מורשה.');
      const quote = checked(await service.rpc('crm_quote_public', { p_hash: digest(token), p_accept: false }));
      return view(res, quote, path.slice(0, -'/book'.length) + '/pdf', true);
    }
    if (req.method === 'GET' && action === 'pdf') {
      const hash = digest(token);
      const quote = checked(await service.rpc('crm_quote_public', { p_hash: hash, p_accept: false }));
      let allowed = true;
      if (redis) {
        try { allowed = Boolean(await redis('SET', 'tamano:quote-pdf:' + origin + ':' + hash, '1', 'NX', 'EX', 8)); }
        catch { console.error('Quote PDF rate limit unavailable'); }
      }
      if (!allowed) throw new HttpError(429, 'אפשר לנסות להוריד שוב בעוד כמה שניות.');
      return download(res, quote);
    }
    if (req.method === 'POST' && action === 'accept') {
      if (req.headers.origin !== origin) throw new HttpError(403, 'מקור הבקשה אינו מורשה.');
      if ((await readJson(req)).approved !== true) throw new HttpError(400, 'אישור ההצעה נדרש.');
      const accepted = checked(await service.rpc('crm_quote_public', { p_hash: digest(token), p_accept: true }));
      if (accepted.changed && signaturePush) {
        try { await signaturePush.quoteAccepted(accepted.id); }
        catch { console.error('Quote acceptance push unavailable'); }
      }
      return json(res, 200, { accepted: true });
    }
    throw new HttpError(405, 'הפעולה אינה זמינה.');
  }
  return { admin, customer };
}
