import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

export function normalizeWhatsAppRecipient(phone) {
  let number = phone.trim().replace(/[\s().-]/g, '');
  if (/^0[1-9]\d{7,8}$/.test(number)) number = '+972' + number.slice(1);
  else if (number.startsWith('00')) number = '+' + number.slice(2);
  else if (/^972[1-9]\d{7,8}$/.test(number)) number = '+' + number;
  if (!/^\+[1-9]\d{7,14}$/.test(number)) throw new Error('WHATSAPP_RECIPIENT');
  return number.slice(1);
}

export function signedContractWhatsAppUrl(phone) {
  try {
    const url = new URL('https://wa.me/' + normalizeWhatsAppRecipient(phone));
    url.searchParams.set('text', 'שלום, החוזה עם DJ TAMANO נחתם על ידי שני הצדדים. מצורף עותק החוזה החתום.');
    return url.href;
  } catch {
    return null;
  }
}

export function whatsappContractMessage(contract, token) {
  const text = value => ({ type: 'text', text: value });
  if (!/^[a-f0-9]{64}$/.test(token) || !/^\d{4}-\d{2}-\d{2}$/.test(contract.date)) {
    throw new Error('WHATSAPP_TEMPLATE_INPUT');
  }
  return {
    messaging_product: 'whatsapp',
    to: normalizeWhatsAppRecipient(contract.phone),
    type: 'template',
    template: {
      name: 'dj_tamano_contract',
      language: { code: 'he' },
      components: [
        { type: 'body', parameters: [text(contract.names.trim().replace(/\s+/g, ' ')), text(contract.date.split('-').reverse().join('/'))] },
        { type: 'button', sub_type: 'url', index: '0', parameters: [text(token)] },
      ],
    },
  };
}

// The CRM passes dryRun explicitly while live delivery is disabled.
export async function sendWhatsAppContract(message, { dryRun = true, fetcher = fetch } = {}) {
  if (dryRun) return { simulated: true };
  const { WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_GRAPH_API_VERSION } = process.env;
  if (!WHATSAPP_ACCESS_TOKEN?.trim() || !/^\d+$/.test(WHATSAPP_PHONE_NUMBER_ID ?? '') ||
      !/^v\d+\.\d+$/.test(WHATSAPP_GRAPH_API_VERSION ?? '')) throw new Error('WHATSAPP_CONFIGURATION');
  const response = await fetcher(
    `https://graph.facebook.com/${WHATSAPP_GRAPH_API_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}/messages`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    },
  );
  if (!response.ok) throw new Error('WHATSAPP_SEND_FAILED');
  const data = await response.json();
  if (!data.messages?.[0]?.id) throw new Error('WHATSAPP_SEND_FAILED');
  return { messageId: data.messages[0].id };
}

const pdfName = 'DJ-TAMANO-signed-contract.pdf';
const attemptPattern = /^[a-f0-9-]{36}$/i;
export const whatsappConsentText = 'אני מסכים/ה לקבל מ־DJ TAMANO את קובץ החוזה החתום בוואטסאפ למספר הרשום בחוזה. הבחירה אינה חובה.';

function matchesSecret(received, expected) {
  const a = Buffer.from(received || '');
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createSignedWhatsApp(service, env = process.env, fetcher = fetch) {
  if (!service) return null;
  const enabled = env.WHATSAPP_SIGNED_DELIVERY_ENABLED === 'true';
  const {
    WHATSAPP_ACCESS_TOKEN: token, WHATSAPP_PHONE_NUMBER_ID: phoneId,
    WHATSAPP_GRAPH_API_VERSION: version, WHATSAPP_BUSINESS_ACCOUNT_ID: account,
    WHATSAPP_SIGNED_TEMPLATE_NAME: template, WHATSAPP_APP_SECRET: secret,
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: verifyToken,
  } = env;
  const webhookReady = Boolean(secret?.trim()) && [phoneId, account].every(value => /^\d+$/.test(value || ''));
  if (enabled && (!webhookReady || !token?.trim() || !verifyToken?.trim() ||
      !/^v\d+\.\d+$/.test(version || '') || !/^[a-z][a-z0-9_]*$/.test(template || ''))) {
    throw new Error('Invalid signed WhatsApp delivery configuration');
  }
  if (!verifyToken?.trim() && !webhookReady) return null;
  const graph = 'https://graph.facebook.com/' + version + '/';
  const table = () => service.from('crm_whatsapp_deliveries');

  async function graphRequest(path, body) {
    const headers = { Authorization: 'Bearer ' + token };
    if (typeof body === 'string') headers['Content-Type'] = 'application/json';
    const response = await fetcher(graph + path, { headers, body, redirect: 'error',
      method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(12000) });
    const data = await response.json();
    if (!response.ok) {
      const error = new Error('WHATSAPP_GRAPH_ERROR');
      error.rejected = response.status >= 400 && response.status < 500 &&
        response.status !== 408 && Boolean(data.error);
      throw error;
    }
    return data;
  }

  async function update(attempt, states, values) {
    const query = table().update({ ...values, updated_at: new Date().toISOString() });
    const key = attempt ? ['attempt', attempt] : ['message_id', values.message_id];
    const { data, error } = await query.eq(...key).in('status', states).select('contract_id');
    if (error) throw error;
    return data.length === 1;
  }

  async function deliver(id, retry = false) {
    const attempt = randomUUID();
    const { data, error } = await service.rpc('crm_claim_whatsapp', { target_contract_id: id, attempt_id: attempt, retry });
    if (error) throw error;
    const job = data?.[0];
    if (!job) return;
    let mediaId;
    let to;
    try {
      to = normalizeWhatsAppRecipient(job.phone);
      const query = new URLSearchParams({ name: template, fields: 'name,language,status,category,components' });
      const templates = await graphRequest(account + '/message_templates?' + query);
      const approved = templates.data?.some(item => item.name === template && item.language === 'he' &&
        item.status === 'APPROVED' && item.category === 'UTILITY' &&
        item.components?.some(c => c.type === 'HEADER' && c.format === 'DOCUMENT') &&
        item.components.some(c => c.type === 'BODY' && typeof c.text === 'string' && !c.text.includes('{{')));
      if (!approved) throw new Error('WHATSAPP_TEMPLATE_NOT_APPROVED');
      const pdf = await service.storage.from('tamano-signed-contracts').download(job.pdf_path);
      if (pdf.error) throw pdf.error;
      const bytes = Buffer.from(await pdf.data.arrayBuffer());
      if (bytes.subarray(0, 5).toString() !== '%PDF-' ||
          createHash('sha256').update(bytes).digest('hex') !== job.pdf_hash) throw new Error('SIGNED_PDF_INVALID');
      const media = new FormData();
      media.set('messaging_product', 'whatsapp');
      media.set('file', new Blob([bytes], { type: 'application/pdf' }), pdfName);
      mediaId = (await graphRequest(phoneId + '/media', media)).id;
      if (typeof mediaId !== 'string' || !mediaId) throw new Error('WHATSAPP_MEDIA_MISSING');
    } catch {
      await update(attempt, ['preparing'], { status: 'failed' });
      return;
    }
    if (!await update(attempt, ['preparing'], { status: 'sending' })) return;
    let receipt;
    try {
      receipt = await graphRequest(phoneId + '/messages', JSON.stringify({
        messaging_product: 'whatsapp', to, type: 'template', biz_opaque_callback_data: attempt,
        template: { name: template, language: { code: 'he' }, components: [
          { type: 'header', parameters: [{ type: 'document', document: { id: mediaId, filename: pdfName } }] },
        ] },
      }));
      if (typeof receipt.messages?.[0]?.id !== 'string' || !receipt.messages[0].id) throw new Error('WHATSAPP_RECEIPT_MISSING');
    } catch (error) {
      await update(attempt, ['sending'], { status: error.rejected ? 'failed' : 'uncertain' });
      return;
    }
    await update(attempt, ['sending'], { status: 'accepted', message_id: receipt.messages[0].id });
  }

  async function drain() {
    const stale = new Date(Date.now() - 120000).toISOString();
    const { error: expireError } = await table().update({ status: 'uncertain', updated_at: new Date().toISOString() })
      .eq('status', 'sending').lt('updated_at', stale);
    if (expireError) throw expireError;
    const { data, error } = await table().select('contract_id')
      .or('status.eq.pending,and(status.eq.preparing,updated_at.lt.' + stale + ')').order('updated_at').limit(4);
    if (error) throw error;
    for (const job of data) await deliver(job.contract_id);
  }

  async function webhook(req, res, url, json) {
    if (req.method === 'GET') {
      if (!verifyToken?.trim() || url.searchParams.get('hub.mode') !== 'subscribe' ||
          !matchesSecret(url.searchParams.get('hub.verify_token'), verifyToken)) return json(res, 403, {});
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      return res.end(url.searchParams.get('hub.challenge') || '');
    }
    if (req.method !== 'POST') return json(res, 405, {});
    if (!webhookReady) return json(res, 503, {});
    const signature = req.headers['x-hub-signature-256'];
    if (typeof signature !== 'string' || !/^sha256=[a-f0-9]{64}$/.test(signature)) return json(res, 403, {});
    const chunks = [];
    let size = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > 262144) { req.resume(); return json(res, 413, {}); }
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    const expected = 'sha256=' + createHmac('sha256', secret).update(bytes).digest('hex');
    if (!matchesSecret(signature, expected)) return json(res, 403, {});
    let event;
    try { event = JSON.parse(bytes); } catch { return json(res, 400, {}); }
    if (event?.object !== 'whatsapp_business_account') return json(res, 200, { ok: true });
    for (const entry of event.entry || []) {
      if (entry.id !== account) continue;
      for (const change of entry.changes || []) {
        if (change.field !== 'messages' || change.value?.metadata?.phone_number_id !== phoneId) continue;
        for (const item of change.value.statuses || []) {
          if (typeof item.id !== 'string' || !item.id) continue;
          const callback = item.biz_opaque_callback_data;
          const attempt = attemptPattern.test(callback || '') ? callback : null;
          const previous = ['sending', 'uncertain', 'accepted'];
          const timestamp = new Date(Number(item.timestamp) * 1000);
          const sentAt = Number.isFinite(timestamp.getTime()) ? timestamp.toISOString() : new Date().toISOString();
          if (item.status === 'sent') {
            await update(attempt, previous, { status: 'sent', message_id: item.id, sent_at: sentAt });
          } else if (item.status === 'delivered' || item.status === 'read') {
            if (await update(attempt, ['sent'], { status: 'delivered', message_id: item.id })) continue;
            await update(attempt, previous, { status: 'delivered', message_id: item.id, sent_at: sentAt });
          } else if (item.status === 'failed') {
            await update(attempt, [...previous, 'sent'], { status: 'failed', message_id: item.id });
          }
        }
      }
    }
    return json(res, 200, { ok: true });
  }
  return { deliver: enabled ? deliver : undefined, drain: enabled ? drain : undefined, webhook };
}
