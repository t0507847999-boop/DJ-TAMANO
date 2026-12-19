import {createMusic} from './music-server.mjs';
import {reviews} from './reviews.mjs';
import { sessionStore } from './sessions.mjs';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { repositoryFor } from './admin/supabase.mjs';
import { contractPdf, loadContractTemplate, printPages } from './contract-pdf.mjs';
import { createSigning } from './signing-server.mjs';
import { signedContractWhatsAppUrl } from './whatsapp-server.mjs';
import { createSignaturePush, normalizeSubscription } from './push-server.mjs';
import { createQuotes } from './quote-server.mjs';
import { createReceipts } from './receipt-server.mjs';
import { createLinkedReceipts, linkedReceiptsEnabled } from './linked-receipt-server.mjs';
import { createGoogleCalendar } from './google-calendar-server.mjs';
import { kinds, statuses } from './admin/data.mjs';

const cookieName = 'tamano_admin';
const sessionLifetime = 8 * 60 * 60;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const validText = value => typeof value === 'string' && Boolean(value.trim()) && value.length <= 254;
const validOptionalEmail = value => value == null || (typeof value === 'string' &&
  value.length <= 254 && (!value.trim() || /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value.trim())));
const validMoney = value => Number.isInteger(value) && value > 0 && value <= 1000000000;
const validDate = value => typeof value === 'string' && datePattern.test(value);
const validTime = value => typeof value === 'string' && timePattern.test(value);
const validId = value => typeof value === 'string' && uuidPattern.test(value);
const credentialsError = 'פרטי הכניסה שגויים או שלחשבון אין הרשאת ניהול.';

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const unauthorized = () => new HttpError(401, 'יש להתחבר עם חשבון מנהל מורשה.');
const invalid = () => new HttpError(400, 'יש לבדוק את הפרטים שהוזנו.');

function validRecord(collection, item) {
  if (collection === 'payments') {
    return ((validId(item.contractId) && item.customerId == null) ||
      (validId(item.customerId) && item.contractId == null)) &&
      (item.notes == null || (typeof item.notes === 'string' && item.notes.length <= 2000)) &&
      ['deposit', 'balance'].includes(item.type) &&
      validMoney(item.amount) && validDate(item.date);
  }
  if (item.id !== 'new' && !validId(item.id)) return false;
  const contact = validText(item.names) && validText(item.phone) && validOptionalEmail(item.email);
  if (collection === 'customers') return contact &&
    (item.businessName == null || item.businessName === '' || validText(item.businessName)) &&
    (item.companyNumber == null || item.companyNumber === '' ||
      (typeof item.companyNumber === 'string' && /^[0-9]{9}$/.test(item.companyNumber)));
  const event = kinds.includes(item.kind) && validDate(item.date) && validText(item.venue) &&
    validTime(item.start) && (item.end == null || item.end === '' || validTime(item.end));
  if (collection === 'events') return event && validId(item.customerId) && statuses.includes(item.status);
  return event && contact && validId(item.eventId) && validMoney(item.total) &&
    Number.isInteger(item.deposit) && item.deposit >= 0 && item.deposit <= item.total &&
    (item.notes === undefined || (typeof item.notes === 'string' && item.notes.length <= 12000));
}

async function readJson(req, { allowTextPlain = false, limit = 65536 } = {}) {
  const contentType = req.headers['content-type']?.split(';')[0].trim();
  if (contentType !== 'application/json' && !(allowTextPlain && contentType === 'text/plain')) throw invalid();
  if (Number(req.headers['content-length']) > limit) throw new HttpError(413, 'הבקשה גדולה מדי.');
  const chunks = [];
  let size = 0;
  // Keep the response writable if the client sends an oversized chunked request.
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      req.resume();
      throw new HttpError(413, 'הבקשה גדולה מדי.');
    }
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
    return value;
  } catch { throw invalid(); }
}

export function createAdmin(url, key, origin, pdfStorageKey = '', { redis, signingMode, pdfRenderer, whatsappWorker, googleCalendar: googleCalendarOverride } = {}) {
  const sessions = sessionStore('tamano:admin:' + origin, redis);
  const refreshing = new Map();
  const fetchWithTimeout = (input, init) => fetch(input, {
    ...init, signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000),
  });
  const options = {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchWithTimeout },
  };
  const authClient = () => createClient(url, key, options);
  const userClient = token => createClient(url, key, { ...options, accessToken: async () => token });
  const service = pdfStorageKey ? createClient(url, pdfStorageKey, options) : null;
  const draftWriter = service?.storage.from('tamano-contract-drafts') || null;
  const signaturePush = createSignaturePush({ redis, service, origin });
  const music=createMusic({service,redis,origin,signaturePush,HttpError,readJson});
  const reviewRoute=reviews({service,origin,signaturePush,readJson,secret:pdfStorageKey});
  const quotes = createQuotes({ service, origin, signaturePush, redis, HttpError, readJson });
  const receipts = createReceipts({ HttpError, readJson });
  const linkedReceipts = createLinkedReceipts({ HttpError, readJson, origin });
  const googleCalendar = googleCalendarOverride || createGoogleCalendar();
  const calendarSyncLocks = new Map();
  const withCalendarLock = async (eventId, task) => {
    const previous = calendarSyncLocks.get(eventId) || Promise.resolve();
    const next = previous.catch(() => {}).then(task);
    calendarSyncLocks.set(eventId, next);
    try { return await next; }
    finally { if (calendarSyncLocks.get(eventId) === next) calendarSyncLocks.delete(eventId); }
  };
  const signing = createSigning({ service, origin, HttpError, readJson, draftWriter, redis, signingMode, pdfRenderer, whatsappWorker, signaturePush });
  const setCookie = (res, value, lifetime) => res.setHeader('Set-Cookie',
    `${cookieName}=${value}; HttpOnly; SameSite=Strict; Path=/admin; Max-Age=${lifetime}${origin.startsWith('https:') ? '; Secure' : ''}`);
  function sessionId(req) {
    return req.headers.cookie?.match(new RegExp('(?:^|;\\s*)' + cookieName + '=([a-f0-9]{64})(?:;|$)'))?.[1];
  }
  async function currentSession(req) {
    const id = sessionId(req);
    if (!id) return null;
    let entry = await sessions.get(id);
    if (!entry || entry.expires <= Date.now()) return null;
    if (entry.session.expires_at * 1000 <= Date.now() + 30000) {
      let pending = refreshing.get(id);
      if (!pending) {
        pending = sessions.refresh(id, async () => {
          const current = await sessions.get(id);
          if (!current || current.expires <= Date.now()) return null;
          if (current.session.expires_at * 1000 > Date.now() + 30000) return current;
          const { data, error } = await authClient().auth.refreshSession({ refresh_token: current.session.refresh_token });
          if (error && (!error.status || error.status >= 500)) throw error;
          if (error || !data.session) {
            await sessions.delete(id);
            return null;
          }
          current.session = data.session;
          await sessions.set(id, current, Math.max(1, current.expires - Date.now()));
          return current;
        }).finally(() => refreshing.delete(id));
        refreshing.set(id, pending);
      }
      entry = await pending;
    }
    return entry;
  }
  async function authorized(req) {
    const entry = await currentSession(req);
    if (!entry) return null;
    const client = userClient(entry.session.access_token);
    const result = await client.rpc('is_crm_admin');
    if (result.error && ![401, 403].includes(result.status)) throw result.error;
    if (result.data !== true) {
      await sessions.delete(sessionId(req));
      return null;
    }
    return await sessions.get(sessionId(req)) ? { client, actor: entry.session.user.id } : null;
  }
  async function login(req, res, json) {
    if (!url) throw new HttpError(503, 'יש להגדיר חיבור Supabase בשרת הניהול.');
    const { email, password } = await readJson(req);
    if (!validText(email) || typeof password !== 'string' || !password || password.length > 1024) throw invalid();
    const { data, error } = await authClient().auth.signInWithPassword({ email: email.trim(), password });
    if (error?.status === 429) throw new HttpError(429, 'בוצעו יותר מדי ניסיונות. נסו שוב מאוחר יותר.');
    if (error?.status >= 500 || (error && !error.status)) throw error;
    if (error || !data.session) throw new HttpError(401, credentialsError);
    const { access_token: token } = data.session;
    const allowed = await userClient(token).rpc('is_crm_admin');
    if (allowed.data !== true) {
      await authClient().auth.admin.signOut(token, 'local').catch(() => {});
      if (allowed.error && ![401, 403].includes(allowed.status)) throw allowed.error;
      throw new HttpError(401, credentialsError);
    }
    await sessions.delete(sessionId(req));
    const id = randomBytes(32).toString('hex');
    await sessions.set(id, { session: data.session, expires: Date.now() + sessionLifetime * 1000 }, sessionLifetime * 1000);
    setCookie(res, id, sessionLifetime);
    return json(res, 200, { ok: true });
  }

  async function api(req, res, path, json) {
    if (req.method === 'POST' && req.headers.origin !== origin) {
      throw new HttpError(403, 'מקור הבקשה אינו מורשה.');
    }
    if(path==='/admin/api/music-public') return music.publicApi(req,res,json);
    if (path === '/admin/api/login' && req.method === 'POST') return login(req, res, json);
    if (path === '/admin/api/logout' && req.method === 'POST') {
      const id = sessionId(req);
      setCookie(res, '', 0);
      if (!id) throw unauthorized();
      await sessions.refresh(id, async () => {
        const entry = await sessions.get(id);
        if (!entry) throw unauthorized();
        await sessions.delete(id);
        await authClient().auth.admin.signOut(entry.session.access_token, 'local').catch(() => {});
      });
      return json(res, 200, { ok: true });
    }
    const identity = await authorized(req);
    if (!identity) throw unauthorized();
    const { client, actor } = identity;
    if(path==='/admin/api/music') return music.admin(req,res,json,actor);
    if(path==='/admin/api/reviews') return reviewRoute(req,res,path,json);
    if (/^\/admin\/api\/receipt-examples(?:\/|$)/.test(path)) return receipts(req, res, path, client, json);
    if (path === '/admin/api/quotes' || path.startsWith('/admin/api/quotes/')) return quotes.admin(req, res, path, client, json);
    if (path === '/admin/api/push' && req.method === 'GET') {
      return json(res, 200, signaturePush ? await signaturePush.settings(actor) : { available: false });
    }
    if (path === '/admin/api/push' && req.method === 'POST') {
      if (!signaturePush) throw new HttpError(503, 'התראות Push עדיין לא הוגדרו בשרת.');
      const { action, subscription, endpoint } = await readJson(req);
      if (action === 'enable') {
        const validated = normalizeSubscription(subscription);
        if (!validated) throw invalid();
        await signaturePush.enable(actor, validated);
      } else if (action === 'disable' && typeof endpoint === 'string' && endpoint.length <= 2048) {
        await signaturePush.disable(actor, endpoint);
      } else throw invalid();
      return json(res, 200, { ok: true });
    }
    const repository = repositoryFor(client);
    if (/^\/admin\/api\/receipts(?:\/|$)/.test(path)) {
      return linkedReceipts.route(req, res, path, client, repository, json);
    }
    if (path === '/admin/api/templates/wedding/terms' && req.method === 'GET') {
      const template = await repository.template();
      if (!template) throw new HttpError(503, 'תבנית החוזה הרשמית עדיין אינה זמינה.');
      return json(res, 200, template);
    }
    if (path === '/admin/api/templates/wedding' && req.method === 'GET') {
      const template = await repository.template();
      const pdf = template && await loadContractTemplate(template, repository, pdfRenderer);
      if (!pdf) throw new HttpError(404, 'קובץ התבנית לא נמצא בשרת המקומי.');
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="DJ-TAMANO-wedding.pdf"' });
      return res.end(pdf);
    }
    if (path === '/admin/api/snapshot' && req.method === 'GET') {
      const snapshot = await repository.snapshot();
      snapshot.receiptExamplesAvailable = process.env.RECEIPT_EXAMPLES_ENABLED === 'true';
      snapshot.receiptWorkspaceAvailable = linkedReceiptsEnabled();
      snapshot.googleCalendarConfigured = googleCalendar.enabled;
      snapshot.googleCalendarReadEnabled = googleCalendar.readEnabled;
      const signing = await signingStates(client);
      for (const contract of snapshot.contracts) Object.assign(contract, signing.get(contract.id));
      return json(res, 200, snapshot);
    }
    if (path === '/admin/api/calendar/busy' && req.method === 'GET') {
      const force = new URL(req.url, origin).searchParams.get('refresh') === '1';
      return json(res, 200, await googleCalendar.busyDates({ force }));
    }
    if (path === '/admin/api/calendar/sync' && req.method === 'POST') {
      const body = await readJson(req, { allowTextPlain: true });
      const id = body.id;
      if (!validId(id)) throw invalid();
      const requestedAction = body.action === 'delete' ? 'delete' : 'upsert';
      return json(res, 200, await withCalendarLock(id, async () => {
        const loaded = await repository.eventWithCustomer(id);
        if (!loaded) throw new HttpError(404, 'האירוע לא נמצא.');
        const { event, customer } = loaded;
        if (requestedAction === 'delete' || event.status === 'בוטל') {
          if (!googleCalendar.enabled) {
            return { ok: false, configured: false, status: null, message: 'סנכרון יומן Google טרם הוגדר בשרת.' };
          }
          const del = await googleCalendar.deleteEventFromGoogleCalendar({
            eventId: event.googleEventId || '',
            crmEventId: id,
            date: event.date || '',
          });
          if (del.ok) {
            await repository.updateEventGoogleSync(id, {
              googleEventId: null,
              googleEventLink: null,
              googleSyncStatus: null,
              googleSyncedAt: null,
            });
            return {
              ok: true,
              configured: true,
              deleted: del.deleted,
              status: null,
              message: 'האירוע בוטל והוסר מיומן Google.',
            };
          }
          await repository.updateEventGoogleSync(id, { googleSyncStatus: 'pending' });
          return {
            ok: false,
            configured: true,
            status: 'pending',
            message: 'האירוע בוטל באפליקציה, אך ההסרה מיומן Google ממתינה לסנכרון.',
          };
        }
        const clientName = customer?.names || body.clientName || '';
        const clientPhone = customer?.phone || body.clientPhone || '';
        const title = typeof body.title === 'string' && body.title.trim()
          ? body.title.trim().slice(0, 254)
          : `${event.kind} · ${clientName || event.venue}`;
        const notes = typeof body.notes === 'string'
          ? body.notes.trim().slice(0, 2000)
          : `סטטוס: ${event.status}${event.end ? '' : ' · ללא הגבלת שעת סיום'}`;
        const result = await googleCalendar.syncEventToGoogleCalendar({
          title,
          date: event.date,
          startTime: event.start || '',
          endTime: event.end || '',
          location: event.venue || '',
          clientName,
          clientPhone,
          notes,
          eventId: event.googleEventId || '',
          crmEventId: id,
        });
        if (!result.configured) {
          return { ok: false, configured: false, status: null, message: result.error };
        }
        if (result.ok) {
          await repository.updateEventGoogleSync(id, {
            googleEventId: result.eventId,
            googleEventLink: result.htmlLink || null,
            googleSyncStatus: 'synced',
            googleSyncedAt: new Date().toISOString(),
          });
          return {
            ok: true,
            configured: true,
            status: 'synced',
            eventId: result.eventId,
            htmlLink: result.htmlLink || '',
            message: 'האירוע סונכרן ליומן Google',
          };
        }
        await repository.updateEventGoogleSync(id, { googleSyncStatus: 'pending' });
        return {
          ok: false,
          configured: true,
          status: 'pending',
          message: 'האירוע נשמר באפליקציה, אך הסנכרון ליומן Google ממתין לסנכרון.',
        };
      }));
    }
    const signingPath = /^\/admin\/api\/signing\/(prepare|issue|whatsapp|whatsapp-manual|whatsapp-retry|revoke|cancel|supplier)\/([a-f\d-]{36})$/i.exec(path);
    if (req.method === 'POST' && signingPath && validId(signingPath[2])) {
      return signing.admin(req, res, signingPath[1], signingPath[2], actor, repository, json);
    }
    const recyclePath = /^\/admin\/api\/recycle\/(customers|events|contracts|quotes)\/([a-f\d-]{36})$/i.exec(path);
    if (recyclePath && req.method === 'POST' && validId(recyclePath[2])) {
      const { action, allowLinks } = await readJson(req);
      if (!['restore', 'recycle'].includes(action)) throw invalid();
      const collection = recyclePath[1];
      const targetId = recyclePath[2];
      const status = await repository.recycle(collection, targetId, action === 'restore', allowLinks === true);
      if (status === 'missing') throw new HttpError(404, 'הרשומה לא נמצאה.');
      if (collection === 'events' && status === 'ok' && googleCalendar.enabled) {
        await withCalendarLock(targetId, async () => {
          try {
            const loaded = await repository.eventWithCustomer(targetId);
            if (!loaded) return;
            const { event, customer } = loaded;
            if (action === 'recycle') {
              if (event.googleEventId || event.googleSyncStatus === 'synced') {
                await googleCalendar.deleteEventFromGoogleCalendar({
                  eventId: event.googleEventId || '',
                  crmEventId: targetId,
                  date: event.date || '',
                });
              }
            } else if (event.status !== 'בוטל') {
              const clientName = customer?.names || '';
              const synced = await googleCalendar.syncEventToGoogleCalendar({
                title: `${event.kind} · ${clientName || event.venue}`,
                date: event.date,
                startTime: event.start || '',
                endTime: event.end || '',
                location: event.venue || '',
                clientName,
                clientPhone: customer?.phone || '',
                notes: `סטטוס: ${event.status}${event.end ? '' : ' · ללא הגבלת שעת סיום'}`,
                eventId: '',
                crmEventId: targetId,
              });
              if (synced.ok) {
                await repository.updateEventGoogleSync(targetId, {
                  googleEventId: synced.eventId,
                  googleEventLink: synced.htmlLink || null,
                  googleSyncStatus: 'synced',
                  googleSyncedAt: new Date().toISOString(),
                });
              } else {
                await repository.updateEventGoogleSync(targetId, { googleSyncStatus: 'pending' });
              }
            }
          } catch {
            // Do not block recycle/restore if Google Calendar is temporarily unreachable.
          }
        });
      }
      return json(res, 200, { status });
    }
    const records = /^\/admin\/api\/records\/(customers|events|contracts|payments)$/.exec(path);
    if (records && req.method === 'POST') {
      const collection = records[1];
      const record = await readJson(req);
      if (!validRecord(collection, record)) throw invalid();
      if (collection === 'contracts' && record.end) {
        throw new HttpError(400, 'תנאי החוזה הרשמי קובעים שאין הגבלת שעת סיום.');
      }
      if (collection === 'payments') {
        return json(res, 200, { ok: true, id: await linkedReceipts.addPayment(client, record) });
      }
      const id = await repository.save(collection, record);
      if (collection === 'contracts') {
        try {
          const contract = await repository.contract(id);
          const generated = await contractPdf(contract, repository, draftWriter, pdfRenderer);
          return json(res, 200, { ok: true, id, pdfStatus: generated.stored ? 'stored' : 'download-only' });
        } catch {
          return json(res, 200, { ok: true, id, pdfStatus: 'pending' });
        }
      }
      return json(res, 200, { ok: true, id });
    }
    const document = /^\/admin\/api\/contracts\/([a-f\d-]{36})(\/pdf|\/print)?$/i.exec(path);
    if (document && validId(document[1]) && req.method === 'GET') {
      const contract = await repository.contract(document[1]);
      if (!contract) throw new HttpError(404, 'המסמך לא נמצא.');
      if (!document[2]) {
        const states = await signingStates(client);
        const recycle = await repository.recycleState(contract.id);
        return json(res, 200, { ...contract, ...states.get(contract.id), ...recycle, signingTest: signing.canTest(contract),
          signingManual: signing.canManual(contract), whatsappEnabled: signing.deliveryEnabled,
          whatsappDelivery: contract.signedAt ? await signing.deliveryStatus(client, contract.id) : null,
          signedWhatsAppUrl: contract.signedAt ? signedContractWhatsAppUrl(contract.phone) : null });
      }
      const { bytes } = await contractPdf(contract, repository, draftWriter, pdfRenderer);
      if (document[2] === '/print') return json(res, 200, await printPages(bytes, pdfRenderer));
      const mode = new URL(req.url, origin).searchParams.get('download') === '1' ? 'attachment' : 'inline';
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition':
        `${mode}; filename="DJ-TAMANO-${contract.id}.pdf"`, 'Content-Length': bytes.length });
      return res.end(bytes);
    }
    if (req.method === 'POST' && /^\/admin\/api\/signing\/(invitations|preview|complete)$/.test(path)) {
      throw new HttpError(503, 'חתימת לקוחות מושבתת בשלב זה.');
    }
    throw new HttpError(404, 'הנתיב לא נמצא.');
  }
  async function signingStates(client) {
    const states = new Map();
    for (let start = 0; ; start += 200) {
      const { data, error } = await client.rpc('crm_signing_status').order('contract_id').range(start, start + 199);
      if (!signing.enabled && error?.code === 'PGRST202') return states;
      if (error) throw error;
      for (const row of data) states.set(row.contract_id, {
        signingStatus: row.status, customerSignedAt: row.customer_at, supplierSignedAt: row.supplier_at,
      });
      if (data.length < 200) return states;
    }
  }
  function failure(res, error, json) {
    if (error instanceof HttpError) return json(res, error.status, { message: error.message });
    const messages = {
      'Payment exceeds the outstanding balance or deposit': 'התשלום חורג מהיתרה או מהמקדמה שנותרה.',
      'Contract amounts cannot be less than payments received': 'הסכום נמוך מהתשלומים שכבר התקבלו.',
      'Signed contract is immutable': 'החוזה החתום נעול לעריכה.',
      RECYCLE_LOCK: 'הרשומה בסל המיחזור. יש לשחזר אותה לפני עריכה או רישום תשלום.',
      SIGN_ACCESS: 'החוזה נעול לעריכה לאחר אישור הלקוח או ביטולו.',
      'Official contract template is unavailable': 'תבנית החוזה הרשמית עדיין אינה זמינה.',
      PDF_FIELD_OVERFLOW: 'אחד משדות החוזה ארוך מדי עבור התבנית. יש לקצר אותו לפני הפקת ה־PDF.',
      PDF_TEMPLATE_MISSING: 'לטיוטה זו אין גרסת תבנית שמורה. יש לפתוח ולשמור אותה לפני הפקת PDF.',
      PDF_TEMPLATE_MISMATCH: 'גרסת התבנית או התנאים השמורים אינם תואמים למקור המאומת.',
    };
    const message = Object.hasOwn(messages, error.message) ? messages[error.message] : null;
    return json(res, message ? 409 : 503, { message: message || 'הפעולה לא הושלמה. בדקו את החיבור ואת הגדרות מסד הנתונים.' });
  }
  return { reviewRoute, authorized, api, failure, customerSigning: signing.customer, customerQuote: quotes.customer, whatsappWebhook: signing.webhook };
}
