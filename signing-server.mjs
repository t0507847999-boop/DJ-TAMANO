import { sessionStore } from './sessions.mjs';
import { createHash, randomBytes } from 'node:crypto';
import { sendWhatsAppContract, whatsappContractMessage, normalizeWhatsAppRecipient, createSignedWhatsApp, whatsappConsentText } from './whatsapp-server.mjs';
import { contractPdf, applySignatures, printPages } from './contract-pdf.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const random = () => randomBytes(32).toString('hex');
const tokenPattern = /^[a-f0-9]{64}$/;
const customerConsent = 'קראתי את מלוא החוזה ואני מסכים/ה לתנאיו ולחתימה אלקטרונית.';
const supplierConsent = 'אני מאשר/ת במפורש את חתימת ספק המוזיקה על החוזה.';
const date = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Jerusalem',
});
const windowMs = 15 * 60 * 1000;

export function validInk(ink) {
  let points = 0;
  let movement = 0;
  return Array.isArray(ink) && ink.length > 0 && ink.length <= 48 && ink.every(stroke =>
    Array.isArray(stroke) && stroke.length > 1 && stroke.every((point, index) => {
      if (++points > 1800 || !Array.isArray(point) || point.length !== 2 ||
          !point.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1)) return false;
      if (index) movement += Math.hypot(point[0] - stroke[index-1][0], point[1] - stroke[index-1][1]);
      return true;
    })) && movement >= 0.025;
}

export function createSigning({ service, origin, HttpError, readJson, draftWriter, redis, signingMode, pdfRenderer, whatsappWorker, signaturePush }) {
  const testEmail = process.env.TAMANO_SIGNING_TEST_EMAIL?.trim().toLowerCase();
  const testContract = process.env.TAMANO_SIGNING_TEST_CONTRACT_ID?.trim().toLowerCase();
  const mode = signingMode ?? (process.env.TAMANO_SIGNING_MODE?.trim() === 'local-test' ? 'local-test' : '');
  const testEnabled = Boolean(service && mode === 'local-test' && testContract);
  const manualEnabled = Boolean(service && mode === 'manual' && origin.startsWith('https:'));
  const enabled = testEnabled || manualEnabled;
  const integration = createSignedWhatsApp(service);
  const delivery = manualEnabled && integration?.deliver ? integration : null;
  if (delivery && whatsappWorker) {
    let running = false;
    const drain = async () => {
      if (running) return;
      running = true;
      try { await delivery.drain(); }
      catch { console.error('Signed WhatsApp queue unavailable'); }
      finally { running = false; }
    };
    setInterval(drain, 30000).unref();
  }

  async function deliveryStatus(client, id) {
    const { data, error } = await client.from('crm_whatsapp_deliveries')
      .select('status,sent_at,message_id').eq('contract_id', id).maybeSingle();
    if (!delivery && ['42P01', 'PGRST205'].includes(error?.code)) return null;
    if (error) throw error;
    return data;
  }
  const sessions = sessionStore('tamano:sign:' + origin, redis);
  const limits = new Map();
  const disabled = () => new HttpError(503, 'חתימת לקוחות מושבתת. זוהי סביבת בדיקה מקומית בלבד.');
  const denied = () => new HttpError(403, 'הקישור או ההרשאה אינם בתוקף.');
  const bad = () => new HttpError(400, 'יש למלא שם, לאשר את התנאים ולחתום במשטח.');
  const sweep = setInterval(() => {
    for (const [key, value] of limits) {
      if (value.until <= Date.now()) limits.delete(key);
    }
  }, 60000);
  sweep.unref();

  async function limit(key, count) {
    if (redis) {
      const hits = await redis('EVAL', "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end; return n",
        1, 'tamano:limit:' + origin + ':' + key, windowMs);
      if (hits > count) throw new HttpError(429, 'בוצעו יותר מדי ניסיונות. יש לנסות שוב מאוחר יותר.');
      return;
    }
    const now = Date.now();
    if (limits.size >= 8000 && !limits.has(key)) throw new HttpError(429, 'יש לנסות שוב מאוחר יותר.');
    const entry = limits.get(key);
    if (!entry || entry.until <= now) limits.set(key, { count: 1, until: now + windowMs });
    else if (++entry.count > count) throw new HttpError(429, 'בוצעו יותר מדי ניסיונות. יש לנסות שוב מאוחר יותר.');
  }
  async function rpc(action, payload) {
    const { data, error } = await service.rpc('tamano_signing', { p_action: action, p: payload });
    if (error?.message === 'SIGN_ACCESS') throw denied();
    if (error?.message === 'SIGN_INPUT') throw bad();
    if (error) throw error;
    return data;
  }
  async function fromStorage(bucket, path, hash) {
    const response = await service.storage.from(bucket).download(path, {}, { cache: 'no-store' });
    if (response.error) throw response.error;
    const bytes = Buffer.from(await response.data.arrayBuffer());
    if (sha(bytes) !== hash) throw new HttpError(409, 'קובץ החוזה אינו תואם לגרסה המאושרת.');
    return bytes;
  }
  function sendPdf(res, bytes, download) {
    res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': bytes.length,
      'Content-Disposition': (download ? 'attachment' : 'inline') + '; filename="DJ-TAMANO-contract.pdf"' });
    return res.end(bytes);
  }
  function validateSignature(input) {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (name.length < 2 || name.length > 120 || /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name) ||
        input.consent !== true || !validInk(input.ink)) throw bad();
    return name;
  }
  async function admin(req, res, action, id, actor, repository, json) {
    if (!enabled) throw disabled();
    const notTestContract = () => new HttpError(403, 'שליחה מדומה זמינה רק בחוזה הבדיקה שהוגדר בשרת.');
    if (!manualEnabled && id.toLowerCase() !== testContract) throw notTestContract();
    await limit('admin:' + actor, 35);
    const contract = await repository.contract(id);
    if (!contract || !(manualEnabled || canTest(contract)) || (action === 'whatsapp' && !canTest(contract))) throw notTestContract();
    if (action === 'whatsapp-manual' && !canManual(contract)) throw notTestContract();
    if (action === 'whatsapp-retry') {
      if (!delivery || !contract.signedAt) throw denied();
      await delivery.deliver(id, true);
      return json(res, 200, { ok: true });
    }
    const payload = { actor, contract: id, version: contract.version };
    if (['prepare', 'issue', 'whatsapp', 'whatsapp-manual'].includes(action)) {
      if (action === 'whatsapp' && !contract.templateVersion) {
        throw new HttpError(409, 'יש לשמור את החוזה עם תבנית חוזה תקפה לפני השליחה המדומה.');
      }
      const token = action === 'prepare' ? null : random();
      let message;
      if (action === 'whatsapp') {
        try { message = whatsappContractMessage(contract, token); }
        catch { throw new HttpError(400, 'יש לבדוק את מספר הטלפון ופרטי האירוע.'); }
      }
      let manualUrl;
      const link = token ? origin + '/sign/' + token : null;
      if (action === 'whatsapp-manual') {
        try {
          const phone = normalizeWhatsAppRecipient(contract.phone);
          const url = new URL('https://wa.me/' + phone);
          url.searchParams.set('text', 'שלום ' + contract.names + ', חוזה DJ TAMANO מוכן לעיון ולחתימה: ' + link);
          manualUrl = url.href;
        } catch { throw new HttpError(400, 'יש לבדוק את מספר הטלפון של הלקוח.'); }
      }
      const result = await contractPdf(contract, repository, draftWriter, pdfRenderer);
      if (!result.stored) throw new HttpError(503, 'יש לשמור את ה־PDF באחסון הפרטי לפני החתימה.');
      if (action === 'prepare') return json(res, 200, await rpc(action, payload));
      await rpc('issue', { ...payload, hash: sha(token), approved: sha(result.bytes),
        path: id + '/v' + contract.version + '-layout2.pdf' });
      const delivery = message ? await sendWhatsAppContract(message, { dryRun: true }) : {};
      return json(res, 200, { link, ...(manualUrl ? { manualUrl } : {}), ...delivery });
    }
    if (action === 'supplier') {
      const body = await readJson(req);
      const name = validateSignature(body);
      const customer = await rpc('supplier_info', payload);
      if (customer.version !== contract.version) throw denied();
      const draft = await fromStorage('tamano-contract-drafts', customer.path, customer.hash);
      const bytes = await applySignatures(draft,
        { name: customer.name, date: date.format(new Date(customer.date)), ink: customer.ink },
        { name, date: date.format(new Date(customer.supplierDate)), ink: body.ink }, pdfRenderer);
      const finalHash = sha(bytes);
      const path = id + '/' + customer.version + '/' + finalHash + '.pdf';
      const bucket = service.storage.from('tamano-signed-contracts');
      // Stage an immutable object first. The transaction publishes only a confirmed reference.
      await bucket.upload(path, bytes, { upsert: false, contentType: 'application/pdf', cacheControl: '0' });
      await fromStorage('tamano-signed-contracts', path, finalHash);
      const result = await rpc('finalize', { ...payload, name, approved: customer.hash,
        date: customer.supplierDate, finalHash, path, consent: supplierConsent });
      if (delivery) {
        try { await delivery.deliver(id); }
        catch { console.error('Signed WhatsApp delivery status unavailable'); }
      }
      return json(res, 200, result);
    }
    return json(res, 200, await rpc(action, payload));
  }
  async function customer(req, res, action, json) {
    if (!enabled) throw disabled();
    if (req.method === 'POST' && req.headers.origin !== origin) throw denied();
    const ip = redis ? req.headers['x-vercel-forwarded-for']?.split(',')[0].trim() : req.socket.remoteAddress;
    await limit('ip:' + (ip || 'unknown'), 160);
    if (req.method === 'POST' && action === 'open') {
      const body = await readJson(req);
      if (typeof body.token !== 'string' || !tokenPattern.test(body.token)) throw denied();
      const hash = sha(body.token);
      checkTestRecord(await rpc('lookup', { hash }));
      if (!redis && limits.size >= 8000) throw new HttpError(429, 'יש לנסות שוב מאוחר יותר.');
      const session = random();
      const view = random();
      await sessions.set(session, { hash, view, until: Date.now() + windowMs }, windowMs);
      const secure = origin.startsWith('https:') ? '; Secure' : '';
      res.setHeader('Set-Cookie', 'tamano_sign=' + session + '; HttpOnly; SameSite=Strict; Path=/sign/api; Max-Age=900' + secure);
      return json(res, 200, { view });
    }
    const sessionId = req.headers.cookie?.match(/(?:^|;\s*)tamano_sign=([a-f0-9]{64})(?:;|$)/)?.[1];
    const session = await sessions.get(sessionId);
    if (!session || session.until <= Date.now()) throw new HttpError(401, 'יש לפתוח מחדש את קישור החתימה.');
    if (new URL(req.url, origin).searchParams.get('view') !== session.view) throw denied();
    const record = await rpc('lookup', { hash: session.hash });
    checkTestRecord(record);
    if (action === 'info' && req.method === 'GET') {
      const { names, eventDate, venue, total, deposit, consumed, signedPath, hash } = record;
      return json(res, 200, { names, eventDate, venue, total, deposit, consumed, signed: Boolean(signedPath), hash,
        whatsappConsent: delivery ? whatsappConsentText : null });
    }
    if (['pdf', 'pages', 'download'].includes(action) && req.method === 'GET') {
      const final = action === 'download';
      if (final && !record.signedPath) throw denied();
      const bytes = final ? await fromStorage('tamano-signed-contracts', record.signedPath, record.signedHash)
        : await fromStorage('tamano-contract-drafts', record.path, record.hash);
      if (action === 'pages') {
        const pages = await printPages(bytes, pdfRenderer);
        session.viewedHash = record.hash;
        await sessions.set(sessionId, session, Math.max(1, session.until - Date.now()));
        return json(res, 200, pages);
      }
      return sendPdf(res, bytes, final || new URL(req.url, origin).searchParams.has('download'));
    }
    if (action === 'complete' && req.method === 'POST') {
      await limit('complete:' + session.hash, 8);
      if (record.consumed) throw denied();
      const body = await readJson(req);
      const name = validateSignature(body);
      if (typeof body.token !== 'string' || !tokenPattern.test(body.token) || sha(body.token) !== session.hash ||
          body.approved !== record.hash || session.viewedHash !== record.hash) throw denied();
      const p = { hash: session.hash, approved: body.approved, name, ink: body.ink, consent: customerConsent };
      let accepted;
      if (delivery && body.whatsappOptIn === true) {
        const { data, error } = await service.rpc('crm_accept_with_whatsapp', { p, opted_in: true });
        if (error?.message === 'SIGN_ACCESS') throw denied();
        if (error?.message === 'SIGN_INPUT') throw bad();
        if (error) throw error;
        accepted = data;
      } else accepted = await rpc('accept', p);
      if (accepted?.accepted === true && manualEnabled && signaturePush) {
        try { await signaturePush.signed(record.contract); }
        catch { console.error('Customer signature push unavailable'); }
      }
      return json(res, 200, accepted);
    }
    throw new HttpError(404, 'הנתיב לא נמצא.');
  }
  const matchesTestContract = (id, email) => id.toLowerCase() === testContract &&
    (!testEmail || email?.trim().toLowerCase() === testEmail);
  function checkTestRecord(record) {
    if (!manualEnabled && !matchesTestContract(record.contract, record.email)) throw denied();
  }
  const canTest = contract => Boolean(testEnabled && matchesTestContract(contract.id, contract.email));
  const canManual = contract => manualEnabled || (origin.startsWith('https:') && canTest(contract));
  return { admin, customer, enabled, canTest, canManual, deliveryStatus,
    deliveryEnabled: Boolean(delivery), webhook: integration?.webhook };
}
