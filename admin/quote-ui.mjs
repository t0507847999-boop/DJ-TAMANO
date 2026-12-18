import { defaults } from './quote-defaults.mjs';
import { request } from './runtime.mjs';
import { escape, displayDate, money } from './ui.mjs';
import { recycleButton, restoreButton } from './recycle.mjs';

const normalizeText = value => String(value || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

const labels = { draft: 'טיוטה', sent: 'ממתינה לאישור', accepted: 'אושרה', converted: 'הומרה לחוזה' };
const selectedId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const endpoint = id => 'quotes/' + encodeURIComponent(id);
const viewLink = id => '#quotes/' + encodeURIComponent(id);
const draft = () => ({ ...defaults, eventId: '', couple: '', date: '', venue: '',
  customerPhone: '', customerEmail: '', totalCents: '', depositPercent: 20 });
const copyFields = [
  ['headerLabel','כותרת עליונה',54], ['experienceLabel','כותרת משנה לעמוד הראשון',48],
  ['experienceTitle','כותרת חוויית השירות',70], ['experienceIntro','פתיח חוויית השירות',230],
  ['servicesHeading','כותרת פירוט השירות',54], ['quote','משפט אישי',230],
  ['coupleLabel','תווית שמות הזוג',35], ['dateLabel','תווית תאריך האירוע',35], ['venueLabel','תווית מקום האירוע',35],
  ['priceLabel','כותרת משנה לעמוד השני',48], ['priceTitle','כותרת הצעת המחיר',70],
  ['priceIntro','כיתוב לפני שמות הזוג בעמוד המחיר',55], ['totalLabel','כותרת המחיר הכולל',36],
  ['depositLabel','כותרת המקדמה',36], ['depositText','הסבר על המקדמה',75],
  ['balanceLabel','כותרת היתרה',36], ['balanceText','הסבר על היתרה',75],
  ['packageTitle','כותרת החבילה',54], ['termsTitle','כותרת תנאי השריון',48],
  ['terms','תנאי שריון התאריך',240], ['contactTitle','כותרת פרטי ההתקשרות',48],
];
const field = (label, name, value, opts = 'required') =>
  `<label>${label}<input name="${name}" value="${escape(value)}" ${opts}></label>`;
const copyField = ([key,label,max], q) => max > 100
  ? `<label class="wide">${label}<textarea name="${key}" rows="2" maxlength="${max}" required>${escape(q[key])}</textarea></label>`
  : field(label, key, q[key], 'required maxlength="' + max + '"');
const serviceRow = (item = {}) => `<div class="quote-repeat" data-service>
  ${field('שם השירות','service-title',item.title,'required maxlength="80"')}
  <label>תיאור השירות<textarea name="service-text" rows="2" maxlength="190" required>${escape(item.text)}</textarea></label>
  <button type="button" class="quiet" data-remove>הסרת שירות</button>
</div>`;
const packageRow = (item = '') => `<div class="quote-repeat" data-package>
  ${field('פריט בחבילה','package-text',item,'required maxlength="105"')}
  <button type="button" class="quiet" data-remove>הסרת פריט</button></div>`;

function formContent(quote, snapshot) {
  const q = quote?.content || draft();
  const weddings = snapshot.events.filter(event => event.kind === 'חתונה');
  const options = weddings.map(event => {
    const names = snapshot.customers.find(customer => customer.id === event.customerId)?.names || '—';
    return `<option value="${escape(event.id)}" ${q.eventId === event.id ? 'selected' : ''}>${escape(names)} · ${displayDate(event.date)}</option>`;
  });
  return `<form id="quote-form" class="form-grid">
    <label class="wide">אירוע חתונה מקושר<select name="eventId" required>
      <option value="">בחירת אירוע</option>
      ${q.eventId && !weddings.some(event => event.id === q.eventId) ? '<option value="" selected>האירוע המקורי אינו פעיל</option>' : ''}
      ${options.join('')}</select></label>
    ${field('שמות הזוג','couple',q.couple,'required maxlength="100"')}
    ${field('תאריך האירוע','date',q.date,'type="date" required')}
    ${field('מקום האירוע','venue',q.venue,'required maxlength="110"')}
    ${field('טלפון הלקוח לוואטסאפ','customerPhone',q.customerPhone,'type="tel" dir="ltr" required maxlength="254"')}
    ${field('דוא״ל לחוזה (לא חובה)','customerEmail',q.customerEmail,'type="email" dir="ltr" maxlength="254"')}
    ${field('טלפון העסק במסמך','phone',q.phone,'type="tel" dir="ltr" required maxlength="32"')}
    ${field('מחיר כולל (₪)','total',q.totalCents ? q.totalCents / 100 : '',
      'type="number" required min="0.01" max="10000000" step="0.01"')}
    ${field('מקדמה באחוזים','depositPercent',q.depositPercent,'type="number" required min="0" max="100" step="1"')}
    <details class="wide legal-preview"><summary>כותרות, משפט אישי ותנאים</summary>
      <div class="form-grid quote-fields">${copyFields.map(item => copyField(item,q)).join('')}</div></details>
    <details class="wide legal-preview"><summary>פירוט חוויית השירות</summary>
      <div class="quote-fields" id="quote-services">${q.services.map(serviceRow).join('')}</div>
      <button type="button" class="quiet" data-add="services">הוספת שירות</button></details>
    <details class="wide legal-preview"><summary>מה כלול בחבילה</summary>
      <div class="quote-fields" id="quote-package">${q.package.map(packageRow).join('')}</div>
      <button type="button" class="quiet" data-add="package">הוספת פריט</button></details>
    <div class="wide actions"><button type="submit" class="primary">שמירת הצעת מחיר</button>
      <a class="quiet" href="#quotes">חזרה להצעות</a></div>
  </form>`;
}

function quoteActions(quote) {
  const path = '/admin/api/' + endpoint(quote.id) + '/document';
  const recycled = Boolean(quote.recycled_at);
  const canEdit = !recycled && (quote.state === 'draft' || quote.state === 'sent');
  return `<section class="panel section">
    <div class="section-head"><div><h2>${escape(quote.content.couple)}</h2>
      <p class="muted">${quote.quote_number != null ? `הצעה <bdi>#${escape(quote.quote_number)}</bdi> · ` : ''}${displayDate(quote.content.date)} · ${money(quote.content.totalCents)}${quote.accepted_at ? ' · אושרה ב־' + displayDate(quote.accepted_at) : ''}</p></div>
      <div class="quote-badges">${recycled ? '<span class="status s3">בסל המיחזור</span>' : ''}<span class="status" data-quote-status>${labels[quote.state] || ''}</span></div></div>
    ${recycled ? '<p class="notice">הצעת המחיר נמצאת בסל המיחזור. הקישור שנשלח ללקוח בוטל. ניתן לצפות במסמך ולהוריד PDF, או לשחזר את ההצעה כדי להפיק קישור חדש.</p>' : ''}
    <div class="actions quote-card-actions">
      <a class="quiet" href="${path}" target="_blank" rel="noopener">תצוגה מקדימה</a>
      <a class="quiet" href="${path}?format=pdf">הורדת PDF</a>
      <button type="button" class="quiet" id="quote-share" hidden>הכנת PDF לשיתוף</button>
      ${canEdit ? '<button type="button" class="primary" data-quote-action="issue">הפקת קישור אישי לאישור</button>' : ''}
      ${!recycled && !canEdit ? '<button type="button" class="quiet" data-quote-action="issue">הפקת קישור חדש להצעה</button>' : ''}
      ${!recycled && quote.state === 'accepted' ? '<button type="button" class="primary" data-quote-action="convert">המרה לחוזה</button>' : ''}
      ${quote.contract_id ? `<a class="primary" href="/admin/sign/?contract=${encodeURIComponent(quote.contract_id)}">פתיחת החוזה</a>` : ''}
      ${recycled ? restoreButton('quotes', quote.id) : quote.recycleAvailable ? recycleButton('quotes', quote.id) : ''}
    </div>
    ${recycled ? '' : `<div class="quote-link" id="quote-link" hidden><label>קישור אישי להצעת המחיר<input readonly dir="ltr"></label>
      <div class="actions"><button type="button" class="quiet" id="quote-copy">העתקת קישור</button>
        <a id="quote-whatsapp" class="quiet" target="_blank" rel="noopener noreferrer">פתיחת הודעה בוואטסאפ</a></div>
      <p class="muted">הקישור זמין ל־14 ימים. הפקת קישור חדש או עריכת ההצעה מבטלת את הקישור הקודם.</p>
    </div>`}
  </section>`;
}

export async function quotesPage(id, snapshot, page = 0) {
  let quote;
  try {
    if (id === 'new') {
      if (!snapshot.events.some(event => event.kind === 'חתונה')) {
        return { html: '<p class="notice">כדי ליצור הצעה, יש להוסיף תחילה אירוע חתונה.</p><a class="quiet" href="#events">לניהול האירועים</a>' };
      }
      // This probe avoids showing an editor that cannot be saved before the migration.
      await request('quotes?page=0');
      return { html: formContent(null, snapshot) };
    }
    if (selectedId.test(id || '')) {
      quote = await (await request(endpoint(id))).json();
      const backHref = quote.recycled_at ? '#recycle' : '#quotes';
      const backLabel = quote.recycled_at ? 'חזרה לסל המיחזור' : 'חזרה להצעות';
      return { quote, quotes: [quote], html: quoteActions(quote) + (!quote.recycled_at && ['draft','sent'].includes(quote.state)
        ? '<section class="panel section">' + formContent(quote,snapshot) + '</section>'
        : `<a class="quiet" href="${backHref}">${backLabel}</a>`) };
    }
    const { quotes, next, recycleAvailable } = await (await request('quotes?page=' + page)).json();
    return { quotes, html: `<section class="panel section">
      <div class="section-head"><h2>הצעות מחיר לחתונות</h2><a class="primary" href="#quotes/new">הצעה חדשה</a></div>
      ${quotes.length ? `<div class="quote-search" role="search">
        <input id="quote-query" type="search" aria-label="חיפוש הצעות מחיר" autocomplete="off" placeholder="חיפוש לפי שם לקוח או מספר הצעה">
        <button type="button" class="quiet" id="clear-quotes">ניקוי</button>
        <span id="quote-count" role="status"></span>
      </div>
      <ul class="quote-list">${quotes.map(item => `<li data-quote-id="${escape(item.id)}">
        <a class="quote-item-link" href="${viewLink(item.id)}">
          <strong>${escape(item.content.couple)}</strong>
          <span>${item.quote_number != null ? `הצעה <bdi>#${escape(item.quote_number)}</bdi> · ` : ''}${displayDate(item.content.date)} · ${money(item.content.totalCents)}</span>
        </a>
        <div class="quote-row-actions">
          <span class="status">${labels[item.state] || ''}</span>
          ${recycleAvailable ? recycleButton('quotes', item.id) : ''}
        </div>
      </li>`).join('')}</ul>
      <p id="quote-empty" class="empty" hidden>לא נמצאו הצעות מחיר תואמות.</p>` : '<p class="empty">אין הצעות מחיר להצגה.</p>'}
      <div class="actions">
        ${page ? `<a class="quiet" href="#quotes/page-${page - 1}">הקודמות</a>` : ''}
        ${next ? `<a class="quiet" href="#quotes/page-${page + 1}">הבאות</a>` : ''}
      </div></section>` };
  } catch (error) {
    return { html: `<p class="notice" role="alert">${escape(error.message)}</p>` };
  }
}

const navigate = id => { location.hash = viewLink(id); };
const errors = '<p id="quote-feedback" class="notice" role="status" hidden></p>';

function connectQuoteSearch(root, quotes, snapshot) {
  const input = root.querySelector('#quote-query');
  if (!input) return;
  const clear = root.querySelector('#clear-quotes');
  const countEl = root.querySelector('#quote-count');
  const emptyEl = root.querySelector('#quote-empty');
  const allEvents = [...(snapshot.events || []), ...(snapshot.trash?.events || [])];
  const byId = new Map(quotes.map(item => [item.id, item]));
  const rows = [...root.querySelectorAll('.quote-list li')].map(row => {
    const item = byId.get(row.dataset.quoteId);
    const event = item ? allEvents.find(ev => ev.id === item.event_id) : null;
    const customer = event ? snapshot.customers.find(c => c.id === event.customerId) : null;
    const num = item?.quote_number != null ? String(item.quote_number) : '';
    const texts = [
      item?.content?.couple,
      customer?.names,
      customer?.businessName,
    ].map(normalizeText).filter(Boolean);
    return { row, texts, num };
  });
  function filter() {
    const raw = input.value;
    const q = normalizeText(raw);
    const numMatch = /^(?:הצעה\s*)?#?\s*([0-9]+)$/.exec(q);
    const numQuery = numMatch ? numMatch[1] : '';
    let count = 0;
    for (const item of rows) {
      const match = !q
        || item.texts.some(text => text.includes(q))
        || (numQuery && item.num.includes(numQuery));
      item.row.hidden = !match;
      if (match) count++;
    }
    countEl.textContent = 'תוצאות: ' + count;
    if (emptyEl) emptyEl.hidden = count > 0 || !rows.length;
    clear.disabled = !raw;
  }
  input.oninput = filter;
  clear.onclick = () => { input.value = ''; filter(); input.focus(); };
  filter();
}

export function connectQuotes(root, quote, snapshot, rerender, quotes = []) {
  root.querySelector('.page-head').insertAdjacentHTML('afterend', errors);
  const feedback = root.querySelector('#quote-feedback');
  const tell = (text, failure = false) => {
    feedback.textContent = text;
    feedback.hidden = false;
    feedback.classList.toggle('error', failure);
  };
  const busy = async (button, action) => {
    button.disabled = true;
    feedback.hidden = true;
    try { await action(); }
    catch (error) { tell(error.message, true); }
    finally { button.disabled = false; }
  };

  if (!quote && quotes.length) connectQuoteSearch(root, quotes, snapshot);

  const form = root.querySelector('#quote-form');
  if (form) {
    const changeEvent = () => {
      const event = snapshot.events.find(item => item.id === form.elements.eventId.value);
      if (!event) return;
      const customer = snapshot.customers.find(item => item.id === event.customerId);
      for (const [key, value] of Object.entries({ couple: customer?.names, date: event.date, venue: event.venue,
        customerPhone: customer?.phone, customerEmail: customer?.email })) form.elements[key].value = value || '';
    };
    form.elements.eventId.onchange = changeEvent;
    form.addEventListener('invalid', event => {
      const details = event.target.closest('details');
      if (details) details.open = true;
    }, true);
    for (const [group, row] of [['services',serviceRow],['package',packageRow]]) {
      const list = form.querySelector('#quote-' + group);
      const button = form.querySelector('[data-add="' + group + '"]');
      const sync = () => {
        button.disabled = list.children.length >= 5;
        list.querySelectorAll('[data-remove]').forEach(remove => { remove.disabled = list.children.length <= 1; });
      };
      button.onclick = () => { if (list.children.length < 5) list.insertAdjacentHTML('beforeend', row()); sync(); };
      list.onclick = event => {
        const remove = event.target.closest('[data-remove]');
        if (remove && list.children.length > 1) remove.closest('.quote-repeat').remove();
        sync();
      };
      sync();
    }
    form.onsubmit = event => {
      event.preventDefault();
      if (quote?.state === 'sent' && !window.confirm('שמירת השינויים תבטל את הקישור שנשלח. להמשיך?')) return;
      return busy(event.submitter, async () => {
        const fields = Object.fromEntries(new FormData(form));
        const services = [...form.querySelectorAll('[data-service]')].map(node => ({
          title: node.querySelector('input').value, text: node.querySelector('textarea').value,
        }));
        const packages = [...form.querySelectorAll('[data-package] input')].map(node => node.value);
        const saved = await (await request(quote ? endpoint(quote.id) : 'quotes', {
          ...fields, services, package: packages, totalCents: Math.round(Number(fields.total) * 100),
          depositPercent: Number(fields.depositPercent),
        })).json();
        if (quote) await rerender('ההצעה נשמרה. אפשר לפתוח תצוגה מקדימה.');
        else navigate(saved.id);
      });
    };
  }

  if (!quote) return;
  for (const button of root.querySelectorAll('[data-quote-action]')) button.onclick = () => busy(button, async () => {
    const action = button.dataset.quoteAction;
    const result = await (await request(endpoint(quote.id) + '/' + action, {})).json();
    if (action === 'convert') {
      location.assign('/admin/sign/?contract=' + encodeURIComponent(result.contractId));
      return;
    }
    if (quote.state === 'draft') {
      quote.state = 'sent';
      const badge = root.querySelector('[data-quote-status]');
      if (badge) badge.textContent = labels.sent;
    }
    const panel = root.querySelector('#quote-link');
    panel.hidden = false;
    const input = panel.querySelector('input');
    input.value = result.link;
    root.querySelector('#quote-copy').onclick = async () => {
      try { await navigator.clipboard.writeText(input.value); tell('הקישור הועתק.'); }
      catch { input.select(); tell('הקישור מסומן ואפשר להעתיק אותו.'); }
    };
    const wa = new URL('https://wa.me/' + quote.content.customerPhoneIntl);
    const waText = ['accepted', 'converted'].includes(quote.state)
      ? 'שלום, קישור מעודכן לצפייה בהצעת המחיר שאושרה: ' + result.link
      : 'שלום, הצעת המחיר לחתונה שלכם מוכנה לעיון ולאישור: ' + result.link;
    wa.searchParams.set('text', waText);
    root.querySelector('#quote-whatsapp').href = wa.href;
    tell('הקישור האישי נוצר.');
  });

  const share = root.querySelector('#quote-share');
  const filename = 'DJ-TAMANO-wedding-proposal.pdf';
  if (!navigator.share || !navigator.canShare?.({ files: [new File(['%PDF-'], filename, { type: 'application/pdf' })] })) return;
  share.hidden = false;
  let prepared;
  share.onclick = () => busy(share, async () => {
    if (!prepared) {
      const response = await request(endpoint(quote.id) + '/document?format=pdf');
      const file = new File([await response.blob()], filename, { type: 'application/pdf' });
      if (!navigator.canShare({ files: [file] })) throw new Error('המכשיר לא יכול לשתף את ה־PDF. אפשר להוריד ולצרף אותו בוואטסאפ.');
      prepared = file;
      share.textContent = 'פתיחת תפריט שיתוף';
      tell('ה־PDF מוכן. בחרו בוואטסאפ בתפריט השיתוף.');
      return;
    }
    try { await navigator.share({ title: 'הצעת מחיר לחתונה · DJ TAMANO', files: [prepared] }); }
    catch (error) { if (error.name !== 'AbortError') throw error; }
    finally { prepared = null; share.textContent = 'הכנת PDF לשיתוף'; }
  });
}
