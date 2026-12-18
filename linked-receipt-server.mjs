import { createHash } from 'node:crypto';
import { zipSync } from 'fflate';
import { receiptHtml, receiptPdf } from './receipt-document.mjs';
import { accountantWorkbook, financialReport } from './receipt-reports.mjs';
import { paymentMethods, receiptNumber } from './receipt-money.mjs';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const columns = 'id,customer_id,event_id,contract_id,receipt_number,document_kind,original_id,created_at,issued_at,snapshot,total_minor,signed_pdf_sha256';
export const linkedReceiptsEnabled = () => process.env.RECEIPT_WORKSPACE_ENABLED === 'true';

export function createLinkedReceipts({ HttpError, readJson, origin }) {
  function checked({ data, error }) {
    if (!error) return data;
    const errors = {
      PGRST205: [503, 'יש להחיל את מיגרציות הקבלות בסביבת הבדיקות.'],
      PGRST202: [503, 'יש להחיל את מיגרציות הקבלות בסביבת הבדיקות.'],
      RECEIPT_PAYMENT_MISSING: [404, 'התשלום לא נמצא.'],
      RECEIPT_PAYMENT_CONTRACT: [400, 'יש לבחור תשלומים השייכים לאותו חוזה.'],
      RECEIPT_PAYMENT_LINKED: [409, 'אחד התשלומים כבר שויך לקבלה. אפשר לפתוח את הטיוטה הקיימת ממסך האירוע.'],
      RECEIPT_ACCESS: [403, 'נדרשת הרשאת מנהל.'],
      RECEIPT_ADJUSTMENT_INPUT: [400, 'יש לבחור קבלה שהונפקה ולהזין סיבה.'],
      RECEIPT_REVERSAL_REQUIRED: [409, 'יש להכין תחילה טיוטת ביטול לקבלה המקורית.'],
      PAYMENT_REQUEST_CONFLICT: [409, 'בקשת הרישום כבר שימשה לתשלום אחר.'],
      PAYMENT_POSSIBLE_DUPLICATE: [409, 'תשלום תואם כבר נרשם לאותו חוזה. יש לבדוק את ההיסטוריה ולהזין אסמכתה אם מדובר בתשלום נפרד.'],
      '23505': [409, 'אסמכתת התשלום כבר רשומה במערכת.'],
    };
    const mapped = errors[error.message] || errors[error.code];
    if (mapped) throw new HttpError(...mapped);
    throw error;
  }
  async function all(query) {
    const items = [];
    for (let offset = 0; ; offset += 200) {
      const page = checked(await query().range(offset, offset + 199));
      items.push(...page);
      if (page.length < 200) return items;
    }
  }
  function download(res, pdf, attached) {
    res.writeHead(200, {
      'Content-Type': 'application/pdf', 'Cache-Control': 'no-store', 'Content-Length': pdf.length,
      'Content-Disposition': (attached ? 'attachment' : 'inline') + '; filename="DJ-TAMANO-receipt.pdf"',
    });
    return res.end(pdf);
  }
  async function originalPdf(client, row) {
    const original = checked(await client.rpc('crm_read_receipt_original', { p_id: row.id }));
    if (!original) throw new HttpError(404, 'קובץ המקור לא נמצא.');
    const bytes = Buffer.from(original, 'base64');
    if (createHash('sha256').update(bytes).digest('hex') !== row.signed_pdf_sha256) {
      throw new HttpError(409, 'בדיקת שלמות המסמך נכשלה.');
    }
    return bytes;
  }
  async function addPayment(client, record) {
    const { requestId, method, reference } = record;
    if (!uuid.test(requestId || '') || typeof method !== 'string' || !Object.hasOwn(paymentMethods, method) ||
      (reference != null && (typeof reference !== 'string' || reference.length > 100))) {
      throw new HttpError(400, 'יש לבדוק את אמצעי התשלום והאסמכתה.');
    }
    let cheque = null;
    if (method === 'cheque') {
      const { chequeNumber, chequeBank, chequeDue } = record;
      if (typeof chequeNumber !== 'string' || !chequeNumber.trim() || chequeNumber.length > 30 ||
        typeof chequeBank !== 'string' || !chequeBank.trim() || chequeBank.length > 100 ||
        typeof chequeDue !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(chequeDue) ||
        Number.isNaN(Date.parse(chequeDue)) || new Date(chequeDue).toISOString().slice(0, 10) !== chequeDue) {
        throw new HttpError(400, 'יש להזין מספר שיק, שם בנק ותאריך פירעון תקינים.');
      }
      cheque = { number: chequeNumber.trim(), bank: chequeBank.trim(), due: chequeDue };
    }
    return checked(await client.rpc('crm_record_payment_once', {
      p_request: requestId, p_contract: record.contractId, p_kind: record.type, p_amount: record.amount,
      p_date: record.date, p_method: method, p_reference: reference?.trim() || null, p_cheque: cheque,
    }));
  }

  async function route(req, res, path, client, repository, json) {
    if (!linkedReceiptsEnabled()) throw new HttpError(404, 'מסך הקבלות כבוי.');
    const suffix = path.slice('/admin/api/receipts'.length);
    const table = () => client.from('crm_receipts').select(columns);
    const list = () => all(() => table().order('receipt_number', { nullsFirst: false }).order('id'));
    if (req.method === 'GET' && suffix === '') return json(res, 200, await list());
    if (req.method === 'GET' && ['/report', '/export', '/pdf-archive'].includes(suffix)) {
      const parameters = new URL(req.url, origin).searchParams;
      const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem' }).format(new Date());
      const from = parameters.get('from') || '';
      const through = parameters.get('through') || '';
      for (const date of [from, through]) {
        if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) ||
          new Date(date).toISOString().slice(0, 10) !== date)) throw new HttpError(400, 'טווח התאריכים אינו תקין.');
      }
      if (from && through && from > through) throw new HttpError(400, 'טווח התאריכים אינו תקין.');
      if (suffix === '/pdf-archive') {
        if (!from || !through) throw new HttpError(400, 'לייצוא קובצי PDF יש לבחור תאריך התחלה וסיום.');
        const timezone = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem' });
        const rows = (await list()).filter(row => {
          if (!row.issued_at) return false;
          const issued = timezone.format(new Date(row.issued_at));
          return issued >= from && issued <= through;
        });
        if (!rows.length) throw new HttpError(404, 'אין קבלות שהונפקו בטווח שנבחר.');
        if (rows.length > 100) throw new HttpError(413, 'יש לבחור טווח קצר יותר לייצוא קובצי PDF.');
        const files = {};
        let size = 0;
        for (const row of rows) {
          const pdf = await originalPdf(client, row);
          size += pdf.length;
          if (size > 20000000) throw new HttpError(413, 'יש לבחור טווח קצר יותר לייצוא קובצי PDF.');
          files['DJ-TAMANO-' + receiptNumber(row.receipt_number) + '.pdf'] = pdf;
        }
        res.writeHead(200, { 'Content-Type': 'application/zip', 'Cache-Control': 'no-store',
          'Content-Disposition': 'attachment; filename="DJ-TAMANO-receipts.zip"' });
        return res.end(Buffer.from(zipSync(files, { level: 0 })));
      }
      const [snapshot, methods] = await Promise.all([
        repository.snapshot(), all(() => client.from('crm_payment_details').select('payment_id,method').order('payment_id')),
      ]);
      const report = financialReport(snapshot, methods, today);
      if (suffix === '/report') return json(res, 200, report);
      const file = accountantWorkbook(report, await list(), from, through);
      res.writeHead(200, { 'Content-Type': 'application/vnd.ms-excel; charset=utf-8', 'Cache-Control': 'no-store',
        'Content-Disposition': 'attachment; filename="DJ-TAMANO-accounting.xml"' });
      return res.end(file);
    }
    if (req.method === 'POST' && suffix === '/from-payment') {
      const { paymentIds, address = '' } = await readJson(req);
      if (!Array.isArray(paymentIds) || paymentIds.length < 1 || paymentIds.length > 6 ||
        paymentIds.some(id => typeof id !== 'string' || !uuid.test(id)) ||
        typeof address !== 'string' || address.length > 180) {
        throw new HttpError(400, 'יש לבחור תשלום וכתובת תקינים.');
      }
      return json(res, 200, { id: checked(await client.rpc('crm_prepare_payments_receipt', {
        p_payments: paymentIds, p_address: address,
      })) });
    }
    const match = /^\/([^/]+)(?:\/(preview|pdf|adjustment))?$/.exec(suffix);
    if (!match || !uuid.test(match[1])) throw new HttpError(404, 'הקבלה לא נמצאה.');
    const [, id, action] = match;
    if (req.method === 'POST' && action === 'adjustment') {
      const { kind, reason, address = null } = await readJson(req);
      if (!['reversal', 'correction'].includes(kind) || typeof reason !== 'string' || reason.length > 250 ||
        (address != null && (typeof address !== 'string' || address.length > 180))) {
        throw new HttpError(400, 'יש לבדוק את פרטי הביטול או התיקון.');
      }
      return json(res, 200, { id: checked(await client.rpc('crm_prepare_receipt_adjustment', {
        p_original: id, p_kind: kind, p_reason: reason, p_address: address,
      })) });
    }
    if (req.method !== 'GET' || action === 'adjustment') throw new HttpError(405, 'הפעולה אינה זמינה.');
    const row = checked(await table().eq('id', id).maybeSingle());
    if (!row) throw new HttpError(404, 'הקבלה לא נמצאה.');
    if (!action) return json(res, 200, row);
    if (row.issued_at) {
      return download(res, await originalPdf(client, row), action === 'pdf');
    }
    if (action === 'pdf') return download(res, await receiptPdf(row, { example: false }), true);
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'none'",
    });
    return res.end(await receiptHtml(row, { example: false }));
  }
  return { route, addPayment };
}
