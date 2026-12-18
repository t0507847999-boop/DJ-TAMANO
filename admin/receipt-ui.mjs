import { request, dateKey } from './runtime.mjs';
import { escape } from './ui.mjs';

const base = 'receipt-examples';
const amounts = new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS' });
const methods = {
  cash: 'מזומן', transfer: 'העברה בנקאית', cheque: 'שיק',
  card: 'אשראי', bit: 'Bit', paybox: 'PayBox',
};
const kinds = { deposit: 'מקדמה', partial: 'תשלום חלקי', balance: 'יתרת תשלום', full: 'תשלום מלא', other: 'תשלום אחר' };
const options = (choices, selected) => Object.entries(choices).map(([key, label]) =>
  `<option value="${key}" ${key === selected ? 'selected' : ''}>${label}</option>`).join('');
const payments = row => row?.snapshot.payments || [];
const number = row => row.example_number == null ? 'טיוטה' : String(row.example_number).padStart(4, '0');
const paymentField = ({ method, minor } = {}) => `<div class="grid" data-receipt-payment>
  <label>אמצעי תשלום<select name="method">${options(methods, method)}</select></label>
  <label>סכום בש״ח<input name="amount" inputmode="decimal" pattern="[0-9]{1,6}([.,][0-9]{1,2})?" required
    value="${minor ? (minor / 100).toFixed(2) : ''}"></label>
  <button class="quiet" type="button" data-remove-payment>הסר שורה</button></div>`;

export async function receiptsPage(id, linked = false) {
  try {
    const rows = await (await request(base)).json();
    const row = id ? await (await request(base + '/' + encodeURIComponent(id))).json() : null;
    const locked = row?.example_number != null;
    const url = row && '/admin/api/' + base + '/' + encodeURIComponent(row.id);
    return { row, html: `<section class="panel section">
      <p class="notice">סביבת דוגמאות בלבד. מספור הדוגמאות נפרד ממספור קבלות רשמיות.</p>
      <h2>${locked ? 'דוגמה ' + number(row) : row ? 'עריכת טיוטה' : 'קבלה חדשה לדוגמה'}</h2>
      ${locked ? '' : `<form data-receipt-form><label>תאריך<input type="date" name="date" required value="${escape(row?.snapshot.date || dateKey())}"></label>
        <label>סוג התשלום<select name="kind">${options(kinds, row?.snapshot.kind)}</select></label>
        <div data-receipt-payments>${(payments(row).length ? payments(row) : [{}]).map(paymentField).join('')}</div>
        <p>סה״כ <output data-receipt-total>—</output></p>
        <button class="quiet" type="button" data-add-payment>הוסף אמצעי תשלום</button>
        <button class="primary" type="submit">שמור טיוטה</button></form>`}
      ${row ? `<p><a class="quiet" href="${url}/preview" target="_blank" rel="noopener">תצוגה מקדימה והדפסה</a>
        <a class="quiet" href="${url}/pdf" download>הורד PDF</a>
        <button class="quiet" type="button" data-receipt-share>הכן PDF לשיתוף בוואטסאפ</button>
        ${locked ? '' : '<button class="primary" type="button" data-finalize-example>הקצה מספר דוגמה</button>'}
        <a class="quiet" href="#receipts${linked ? '/examples' : ''}">דוגמה חדשה</a></p>` : ''}
      <p role="status" data-receipt-result></p></section>
      <section class="panel section"><h2>טיוטות ודוגמאות ממוספרות</h2>
      <label>חיפוש לפי מספר דוגמה<input type="search" data-receipt-search></label>
      <ul>${rows.map(item => `<li data-example-number="${escape(number(item))}"><a href="#receipts/${linked ? 'example-' : ''}${encodeURIComponent(item.id)}">
        <bdi>${escape(number(item))}</bdi> · <bdi>${escape(item.snapshot.date)}</bdi> · <bdi>${amounts.format(item.total_minor / 100)}</bdi>
      </a></li>`).join('')}</ul></section>` };
  } catch (error) {
    return { html: `<p class="notice" role="status">${escape(error.message)}</p>` };
  }
}

export function connectReceipts(root, row, render, linked = false) {
  const status = root.querySelector('[data-receipt-result]');
  if (!status) return;
  const form = root.querySelector('[data-receipt-form]');
  const search = root.querySelector('[data-receipt-search]');
  search.oninput = () => root.querySelectorAll('[data-example-number]').forEach(item => {
    item.hidden = !item.dataset.exampleNumber.includes(search.value.trim());
  });
  const perform = async (button, operation) => {
    button.disabled = true;
    status.textContent = '';
    try { await operation(); }
    catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  };
  if (form) {
    const id = row?.id || crypto.randomUUID();
    const fields = form.querySelector('[data-receipt-payments]');
    const entries = () => [...fields.querySelectorAll('[data-receipt-payment]')];
    const add = form.querySelector('[data-add-payment]');
    function total() {
      const items = entries();
      add.disabled = items.length >= 6;
      let minor = 0;
      for (const item of items) {
        item.querySelector('button').disabled = items.length === 1;
        const [whole, fraction = ''] = item.querySelector('input').value.split(/[.,]/);
        if (/^\d{1,6}$/.test(whole) && /^\d{0,2}$/.test(fraction)) minor += Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
      }
      form.querySelector('[data-receipt-total]').value = amounts.format(minor / 100);
    }
    add.onclick = () => { fields.insertAdjacentHTML('beforeend', paymentField()); total(); };
    fields.onclick = event => {
      const remove = event.target.closest('[data-remove-payment]');
      if (remove) { remove.closest('[data-receipt-payment]').remove(); total(); }
    };
    fields.oninput = total;
    total();
    const finalize = root.querySelector('[data-finalize-example]');
    if (finalize) {
      form.oninput = () => { finalize.disabled = true; };
      form.onclick = event => {
        if (event.target.closest('[data-add-payment], [data-remove-payment]')) finalize.disabled = true;
      };
      finalize.onclick = () => perform(finalize, async () => {
        await request(base + '/' + id + '/finalize', {});
        await render();
      });
    }
    form.onsubmit = event => {
      event.preventDefault();
      void perform(event.submitter, async () => {
        await request(base + '/' + id, {
          date: form.elements.date.value, kind: form.elements.kind.value,
          payments: entries().map(item => ({
            method: item.querySelector('select').value, amount: item.querySelector('input').value,
          })),
        });
        if (row) await render();
        else location.hash = 'receipts/' + (linked ? 'example-' : '') + id;
      });
    };
  }
  const share = root.querySelector('[data-receipt-share]');
  if (share) {
    let file;
    share.onclick = () => perform(share, async () => {
      if (!file) {
        const pdf = await request(base + '/' + row.id + '/pdf');
        const candidate = new File([await pdf.blob()], 'DJ-TAMANO-receipt-example.pdf', { type: 'application/pdf' });
        if (!navigator.share || !navigator.canShare?.({ files: [candidate] })) {
          status.textContent = 'במכשיר זה אפשר להוריד את ה־PDF ולצרף אותו ידנית בוואטסאפ.';
          return;
        }
        file = candidate;
        share.textContent = 'שתף PDF ובחר WhatsApp';
        return;
      }
      try { await navigator.share({ files: [file], title: 'DJ TAMANO · קבלה לדוגמה' }); }
      catch (error) { if (error.name !== 'AbortError') throw error; }
    });
  }
}
