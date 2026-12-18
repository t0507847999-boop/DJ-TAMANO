import { request } from './runtime.mjs';
import { escape, money, table } from './ui.mjs';

const base = 'receipts';
export const receiptMethods = {
  unknown: 'אמצעי לא מתועד', cash: 'מזומן', transfer: 'העברה בנקאית',
  cheque: 'שיק', card: 'אשראי', bit: 'Bit', paybox: 'PayBox',
};
const kinds = { receipt: 'קבלה', reversal: 'ביטול', correction: 'תיקון' };
const number = row => row.receipt_number == null ? 'טיוטה' : String(row.receipt_number).padStart(4, '0');
const date = row => row.issued_at?.slice(0, 10) || row.snapshot.date || '';
const link = row => `<a href="#receipts/${encodeURIComponent(row.id)}">${escape(number(row))}</a>`;
const methods = row => row.snapshot.payments?.map(item => item.method) || [];

function receiptTable(rows) {
  return table(['מספר קבלה', 'לקוח', 'תאריך', 'מסמך', 'סכום'], rows.map(row =>
    [link(row), escape(row.snapshot.customer), escape(date(row)),
      escape(kinds[row.document_kind]), money(row.total_minor)]));
}

function reportMarkup(report) {
  const groups = (title, items, label = key => key) => `<h3>${title}</h3>` +
    table(['קבוצה', 'תקבולים'], items.map(([key, amount]) => [escape(label(key)), money(amount)]));
  return `<h2>דוחות כספיים</h2>
    ${table(['היום', 'החודש', 'השנה'], [[money(report.daily), money(report.monthly), money(report.yearly)]])}
    ${groups('הכנסות לפי סוג אירוע', report.byEvent)}
    ${groups('הכנסות לפי אמצעי תשלום', report.byMethod, key => receiptMethods[key] || receiptMethods.unknown)}
    <h3>תשלומים ללא חוזה</h3>
    ${table(['לקוח', 'תאריך', 'אמצעי תשלום', 'סכום'], report.payments.filter(p => p.customerId).map(p =>
      [escape(p.customer), escape(p.date), escape(receiptMethods[p.method]), money(p.amount)]))}
    <h3>יתרות פתוחות</h3>
    ${table(['לקוח', 'חוזה', 'עסקה', 'שולם', 'יתרה'], report.open.map(row =>
      [escape(row.customer), escape(row.contract), money(row.total), money(row.paid), money(row.outstanding)]))}
    <form method="get" action="/admin/api/receipts/export" class="form-grid">
      <label>מתאריך<input type="date" name="from"></label><label>עד תאריך<input type="date" name="through"></label>
      <button class="quiet" type="submit">ייצוא לאקסל</button>
      <button class="quiet" type="submit" formaction="/admin/api/receipts/pdf-archive">ייצוא קובצי קבלות</button></form>`;
}

function sourceMarkup(id, snapshot, rows) {
  const isEvent = id.startsWith('event-');
  const sourceId = id.slice(isEvent ? 6 : 8);
  const payment = !isEvent && snapshot.payments.find(row => row.id === sourceId);
  const contracts = [...snapshot.contracts, ...(snapshot.trash?.contracts || [])];
  const contract = payment && contracts.find(row => row.id === payment.contractId);
  const event = [...snapshot.events, ...(snapshot.trash?.events || [])].find(row => row.id === (isEvent ? sourceId : contract?.eventId));
  if (!event) return '<p class="notice">האירוע או התשלום לא נמצא.</p>';
  const customer = snapshot.customers.find(row => row.id === event.customerId);
  const agreements = contracts.filter(row => row.eventId === event.id);
  const ids = new Set(agreements.map(row => row.id));
  const payments = snapshot.payments.filter(row => ids.has(row.contractId));
  const total = agreements.reduce((sum, row) => sum + row.total, 0);
  const paid = payments.reduce((sum, row) => sum + row.amount, 0);
  const selectable = isEvent ? payments : [payment];
  return `<h2>${escape(customer?.names)} · ${escape(event.date)}</h2>
    <p>${escape(event.kind)} · ${escape(event.venue)}</p>
    ${table(['סכום העסקה', 'שולם', 'יתרה'], [[money(total), money(paid), money(Math.max(0, total - paid))]])}
    <h3>קבלות וטיוטות לאירוע</h3>${receiptTable(rows.filter(row => row.event_id === event.id))}
    ${selectable.length ? `<form class="form-grid" data-linked-prepare>
      <fieldset><legend>תשלומים שהתקבלו</legend>${selectable.map((row, index) =>
        `<label><input type="checkbox" name="paymentId" value="${escape(row.id)}" ${index === 0 ? 'checked' : ''}>
        ${escape(row.date)} · ${money(row.amount)}</label>`).join('')}</fieldset>
      <label>כתובת הלקוח<input name="address" maxlength="180"></label>
      <button type="submit" class="primary">הכן טיוטת קבלה</button>
    </form>` : '<p class="notice">אפשר להכין קבלה לאחר רישום תשלום שהתקבל.</p>'}`;
}

export async function linkedReceiptsPage(id, snapshot) {
  try {
    const rows = await (await request(base)).json();
    const back = '<p><a href="#receipts">לכל הקבלות</a></p>';
    let html;
    if (id?.startsWith('event-') || id?.startsWith('payment-')) html = back + sourceMarkup(id, snapshot, rows);
    else if (id) {
      const row = rows.find(item => item.id === id);
      if (!row) throw new Error('הקבלה לא נמצאה.');
      const resource = '/admin/api/' + base + '/' + encodeURIComponent(id);
      html = `${back}<h2>${escape(kinds[row.document_kind])} · ${escape(number(row))}</h2>
        <p>${escape(row.snapshot.customer)} · ${escape(row.snapshot.eventDate)} · ${money(row.total_minor)}</p>
        <div class="actions"><a class="quiet" href="${resource}/preview" target="_blank" rel="noopener">צפייה והדפסה</a>
        <a class="quiet" href="${resource}/pdf" download>הורדת PDF</a>
        <button class="quiet" type="button" data-linked-share="${escape(id)}">הכן PDF לשיתוף בוואטסאפ</button></div>
        ${row.issued_at && row.document_kind !== 'reversal' ? `<form class="form-grid" data-linked-adjustment="${escape(id)}">
        <label>פעולה<select name="kind"><option value="reversal">ביטול</option><option value="correction">תיקון לאחר ביטול</option></select></label>
        <label>סיבה<input name="reason" required minlength="3" maxlength="250"></label>
        <label>כתובת מתוקנת<input name="address" maxlength="180"></label>
        <button class="quiet" type="submit">שמור טיוטת פעולה</button></form>` : ''}`;
    } else {
      const report = await (await request(base + '/report')).json();
      html = `<h2>ארכיון קבלות</h2>
        ${snapshot.receiptExamplesAvailable ? '<a href="#receipts/examples">מסמכי דוגמה</a>' : ''}
        <form class="form-grid" data-linked-filter>
          <label>שם לקוח או מספר קבלה<input type="search" name="query"></label>
          <label>שנה<input type="number" min="1900" max="2200" name="year"></label>
          <label>חודש<select name="month"><option value="">כל החודשים</option>${Array.from({ length: 12 }, (_, index) =>
            `<option value="${String(index + 1).padStart(2, '0')}">${index + 1}</option>`).join('')}</select></label>
          <label>אמצעי תשלום<select name="method"><option value="">כל האמצעים</option>${Object.entries(receiptMethods).map(([key, label]) =>
            `<option value="${key}">${label}</option>`).join('')}</select></label>
        </form>
        <div data-linked-results>${receiptTable(rows)}</div>${reportMarkup(report)}`;
    }
    return { rows, html: `<section class="panel section"><p class="notice">הנפקה רשמית כבויה. ניתן להכין טיוטות ולהציג דוחות.</p>
      ${html}<p data-linked-status role="status"></p></section>` };
  } catch (error) { return { html: `<p class="notice">${escape(error.message)}</p>` }; }
}

export function connectLinkedReceipts(root, rows) {
  const status = root.querySelector('[data-linked-status]');
  if (!status) return;
  const filter = root.querySelector('[data-linked-filter]');
  if (filter) {
    filter.onsubmit = event => event.preventDefault();
    filter.oninput = () => {
      const { query, year, month, method } = filter.elements;
      const phrase = query.value.trim().toLocaleLowerCase('he');
      root.querySelector('[data-linked-results]').innerHTML = receiptTable(rows.filter(row =>
        (!phrase || String(row.snapshot.customer || '').toLocaleLowerCase('he').includes(phrase) ||
          number(row).includes(phrase)) && (!year.value || date(row).slice(0, 4) === year.value) &&
          (!month.value || date(row).slice(5, 7) === month.value) && (!method.value || methods(row).includes(method.value))));
    };
  }
  async function perform(button, action) {
    button.disabled = true;
    status.textContent = '';
    try { await action(); }
    catch (error) { if (error.name !== 'AbortError') status.textContent = error.message; }
    finally { button.disabled = false; }
  }
  const prepare = root.querySelector('[data-linked-prepare]');
  if (prepare) prepare.onsubmit = event => {
    event.preventDefault();
    void perform(event.submitter, async () => {
      const values = new FormData(prepare);
      const result = await request(base + '/from-payment', { paymentIds: values.getAll('paymentId'), address: values.get('address') });
      location.hash = 'receipts/' + (await result.json()).id;
    });
  };
  const adjustment = root.querySelector('[data-linked-adjustment]');
  if (adjustment) adjustment.onsubmit = event => {
    event.preventDefault();
    void perform(event.submitter, async () => {
      const values = Object.fromEntries(new FormData(adjustment));
      if (!values.address.trim()) delete values.address;
      const result = await request(base + '/' + adjustment.dataset.linkedAdjustment + '/adjustment', values);
      location.hash = 'receipts/' + (await result.json()).id;
    });
  };
  const share = root.querySelector('[data-linked-share]');
  if (share) {
    let file;
    share.onclick = () => perform(share, async () => {
      if (file) return navigator.share({ files: [file], title: 'DJ TAMANO · קבלה' });
      const pdf = await request(base + '/' + share.dataset.linkedShare + '/pdf');
      const candidate = new File([await pdf.blob()], 'DJ-TAMANO-receipt.pdf', { type: 'application/pdf' });
      if (!navigator.canShare?.({ files: [candidate] }) || !navigator.share) {
        status.textContent = 'אפשר להוריד את הקובץ ולצרף אותו ידנית בוואטסאפ.';
        return;
      }
      file = candidate;
      share.textContent = 'שתף PDF ובחר WhatsApp';
    });
  }
}
