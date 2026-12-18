import { receiptHtml, receiptPdf, paymentKinds } from './receipt-document.mjs';
import { amountMinor, paymentMethods } from './receipt-money.mjs';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function receiptInput(body) {
  const { date, kind, payments } = body ?? {};
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)
    || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date
    || typeof kind !== 'string' || !Object.hasOwn(paymentKinds, kind)
    || !Array.isArray(payments) || payments.length < 1 || payments.length > 6) return null;
  const items = payments.map(item => ({ method: item?.method, minor: amountMinor(item?.amount) }));
  if (items.some(item => !Object.hasOwn(paymentMethods, item.method) || item.method === 'unknown' || !item.minor)) return null;
  return { date, kind, payments: items };
}

export function createReceipts({ HttpError, readJson }) {
  function checked({ data, error }) {
    if (!error) return data;
    const errors = {
      EXAMPLE_MISSING: [404, 'הדוגמה לא נמצאה.'],
      EXAMPLE_LOCKED: [409, 'דוגמה ממוספרת נעולה לעריכה.'],
      EXAMPLE_INPUT: [400, 'יש לבדוק את פרטי הדוגמה.'],
      EXAMPLE_ACCESS: [403, 'נדרשת הרשאת מנהל.'],
      PGRST205: [503, 'יש להחיל את מיגרציית הדוגמאות בסביבת הבדיקות.'],
      PGRST202: [503, 'יש להחיל את מיגרציית הדוגמאות בסביבת הבדיקות.'],
    };
    const reason = errors[error.message] || errors[error.code];
    if (reason) throw new HttpError(...reason);
    throw error;
  }

  return async function receipts(req, res, path, client, json) {
    if (process.env.RECEIPT_EXAMPLES_ENABLED !== 'true') throw new HttpError(404, 'מודול הדוגמאות כבוי.');
    const match = /^\/admin\/api\/receipt-examples(?:\/([^/]+)(?:\/(finalize|preview|pdf))?)?$/.exec(path);
    if (!match || (match[1] && !uuid.test(match[1]))) throw new HttpError(404, 'הדוגמה לא נמצאה.');
    const [, id, action] = match;
    const table = () => client.from('crm_receipt_examples');
    if (req.method === 'GET') {
      if (!id) return json(res, 200, checked(await table().select('*').order('updated_at', { ascending: false }).limit(100)));
      const row = checked(await table().select('*').eq('id', id).maybeSingle());
      if (!row) throw new HttpError(404, 'הדוגמה לא נמצאה.');
      if (action === 'preview') {
        const html = await receiptHtml(row);
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'none'",
        });
        return res.end(html);
      }
      if (action === 'pdf') {
        const pdf = await receiptPdf(row);
        res.writeHead(200, {
          'Content-Type': 'application/pdf', 'Cache-Control': 'no-store',
          'Content-Disposition': 'attachment; filename="DJ-TAMANO-receipt-example.pdf"',
        });
        return res.end(pdf);
      }
      if (!action) return json(res, 200, row);
    }
    if (req.method === 'POST' && id && (!action || action === 'finalize')) {
      const snapshot = action ? null : receiptInput(await readJson(req));
      if (!action && !snapshot) throw new HttpError(400, 'יש להזין תאריך וסכומי דוגמה תקינים.');
      const row = checked(await client.rpc('crm_receipt_example_change', {
        p_action: action || 'save', p_id: id, p_snapshot: snapshot,
      }));
      return json(res, 200, row);
    }
    throw new HttpError(405, 'הפעולה אינה זמינה.');
  };
}
