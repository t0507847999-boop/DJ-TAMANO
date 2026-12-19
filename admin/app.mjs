import {mountMusic, musicCard, leaveMusic} from './music.mjs';
import { auth, repository, dateKey, kinds, statuses } from './runtime.mjs';
import { app, brand, escape, money, displayDate, contractDetails, table } from './ui.mjs';
import { signingStatus, signingLabel } from './sign/status.mjs';
import { connectInstall, installHelp } from './pwa.mjs';
import { recycleButton, restoreButton, confirmRecycle } from './recycle.mjs';
import { connectPushSettings, pushSettingsPanel } from './push-settings.mjs';
import {mountReviews} from './reviews.mjs';
import { quotesPage, connectQuotes } from './quote-ui.mjs';
import { syncEventToGoogleCalendar, fetchGoogleBusyDates, shouldSyncEvent } from './google-calendar.mjs';
import { receiptsPage, connectReceipts } from './receipt-ui.mjs';
import { linkedReceiptsPage, connectLinkedReceipts, receiptMethods } from './linked-receipt-ui.mjs';
import { managerContractPath } from './contract-route.mjs';

const pages = {
  dashboard: ['סקירה כללית', '⌂'], customers: ['לקוחות', '♙'], events: ['אירועים', '◇'],
  music: ['לו״ז מוזיקלי','♫'],
  calendar: ['יומן אירועים', '▦'], reviews: ['המלצות','♡'], quotes: ['הצעות מחיר', '▧'], contracts: ['חוזים', '▤'],
  receipts: ['קבלות', '▤'],
  archive: ['ארכיון חתומים', '✓'], payments: ['תשלומים', '₪'], recycle: ['סל המיחזור', '⌫'], settings: ['הגדרות', '⚙'],
};
let data;
let editing;
let activeQuotes = [];
let renderVersion = 0;
let today = dateKey();
let calendarDate = new Date(today + 'T12:00:00');
let calendarMode = 'month';
let googleBusyDates = new Set();
let googleBusyLoaded = false;
const archive = { query: '', kind: '', balance: '' };
const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);
const shortDate = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'short', year: 'numeric' });

const editButton = id => `<button class="quiet" data-edit="${escape(id)}">עריכה</button>`;
const signedLink = (contract, label) => `<a class="quiet" href="sign/?contract=${encodeURIComponent(contract.id)}">${label}</a>`;
const status = value => `<span class="status s${statuses.indexOf(value)}">${escape(value)}</span>`;
const nameOf = id => data.customers.find(customer => customer.id === id)?.names || '—';
const trashItems = collection => data.trash?.[collection] || [];
const allContracts = () => [...data.contracts, ...trashItems('contracts')];
const trashAction = (collection, id) => data.recycleAvailable ? recycleButton(collection, id) : '';
const sortedEvents = () => [...data.events].sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));

function balanceFor(contract) {
  const balance = data.balances.get(contract.id);
  if (!balance) throw new Error('נתוני היתרה השתנו בזמן הטעינה. יש לטעון שוב.');
  return balance;
}

function syncBadge(event) {
  if (event.googleSyncStatus === 'pending') {
    return ' <span class="sync-badge pending" title="ממתין לסנכרון ליומן Google">ממתין לסנכרון</span>';
  }
  if (event.googleSyncStatus === 'synced' || event.googleEventId) {
    return event.googleEventLink
      ? ` <a class="sync-badge synced" href="${escape(event.googleEventLink)}" target="_blank" rel="noopener" title="סונכרן ליומן Google">✓ Google</a>`
      : ' <span class="sync-badge synced" title="סונכרן ליומן Google">✓ Google</span>';
  }
  return '';
}

function googleSyncButton(event) {
  if (!data.googleCalendarConfigured) return '';
  if (event.googleSyncStatus === 'pending') {
    return ` <button class="quiet" type="button" data-google-sync="${escape(event.id)}">נסה סנכרון שוב</button>`;
  }
  if (event.status !== 'בוטל' && !event.googleEventId) {
    return ` <button class="quiet" type="button" data-google-sync="${escape(event.id)}">סנכרון ל־Google</button>`;
  }
  return '';
}

function eventTable(events, editable = false) {
  return table(['לקוחות', 'תאריך', 'סוג אירוע', 'מקום', 'שעות', 'סטטוס', ...(editable ? ['פעולות'] : [])],
    events.map(event => [escape(nameOf(event.customerId)), displayDate(event.date), escape(event.kind),
      escape(event.venue), `<bdi>${escape(event.start)}</bdi>${event.end ? `–<bdi>${escape(event.end)}</bdi>` : ' · ללא הגבלת שעת סיום'}`, status(event.status) + syncBadge(event),
      ...(editable ? [musicCard(event.id) + editButton(event.id) + ' ' + trashAction('events', event.id) + googleSyncButton(event) + receiptEntry('event', event.id) + '<div data-invite="'+escape(event.id)+'"></div>'] : [])]));
}

function receiptEntry(source, id) {
  return data.receiptWorkspaceAvailable && id
    ? ` <a class="quiet" href="#receipts/${source}-${encodeURIComponent(id)}">הפקת קבלה</a>` : '';
}

function alerts() {
  const now = new Date(today + 'T12:00:00');
  const until = dateKey(addDays(now, 6));
  const since = dateKey(addDays(now, -6));
  const pending = data.contracts.filter(item => signingStatus(item) === 'awaiting_supplier');
  const signed = data.contracts.filter(item => item.signedAt && item.signedAt.slice(0, 10) >= since)
    .sort((a, b) => b.signedAt.localeCompare(a.signedAt));
  const soon = sortedEvents().filter(event => event.date >= today && event.date <= until &&
    statuses.slice(0, 2).includes(event.status));
  const groups = [
    ['ממתינים לחתימתך', pending, item => signedLink(item, escape(item.names) + ' · חתימת ספק')],
    ['נחתמו בשבעת הימים האחרונים', signed, item => signedLink(item, escape(item.names) + ' · ' + displayDate(item.signedAt))],
    ['אירועים בשבעת הימים הקרובים', soon, item =>
      `<a href="#events/${encodeURIComponent(item.id)}">${escape(nameOf(item.customerId))} · ${displayDate(item.date)} · <bdi>${escape(item.start)}</bdi></a>`],
  ];
  const active = groups.filter(([, items]) => items.length);
  return `<section class="panel section alerts" aria-labelledby="alerts-title">
    <div class="section-head"><h2 id="alerts-title">התראות</h2></div>
    ${active.length ? `<div class="alert-grid">${active.map(([label, items, link]) => `<div><h3>${label} <bdi>(${items.length})</bdi></h3>
      <ul>${items.slice(0, 5).map(item => `<li>${link(item)}</li>`).join('')}</ul></div>`).join('')}</div>`
    : '<p class="empty">אין חתימות או אירועים קרובים שדורשים תשומת לב.</p>'}</section>`;
}

function dashboard() {
  const upcoming = sortedEvents().filter(event => event.date >= today && statuses.slice(0, 2).includes(event.status));
  const stats = [
    ['אירועים קרובים', upcoming.length, 'מהיום ואילך', '◇'],
    ['לקוחות', activeCustomers().length, 'במאגר הלקוחות', '♙'],
    ['חוזים חתומים', data.contracts.filter(contract => contract.signedAt).length, 'בארכיון', '✓'],
    ['יתרה פתוחה', money(data.contracts.reduce((sum, contract) => sum + balanceFor(contract).outstanding, 0)), 'בכל החוזים', '₪'],
  ];
  return `<div class="stats">${stats.map(([label, value, note, icon]) => `
    <article class="panel stat"><div><span>${label}</span><i aria-hidden="true">${icon}</i></div>
      <strong><bdi>${value}</bdi></strong><small>${note}</small></article>`).join('')}</div>
    ${alerts()}<section class="panel section"><div class="section-head"><h2>אירועים קרובים</h2><a href="#calendar">ליומן האירועים</a></div>
    ${eventTable(upcoming)}</section>`;
}

function calendar() {
  const weekly = calendarMode === 'week';
  const first = weekly ? addDays(calendarDate, -calendarDate.getDay()) :
    new Date(calendarDate.getFullYear(), calendarDate.getMonth(), 1, 12);
  const last = weekly ? addDays(first, 6) : new Date(first.getFullYear(), first.getMonth() + 1, 0, 12);
  const events = sortedEvents().filter(event => event.date >= dateKey(first) && event.date <= dateKey(last));
  const byDay = new Map();
  for (const event of events) {
    if (!byDay.has(event.date)) byDay.set(event.date, []);
    byDay.get(event.date).push(event);
  }
  const cells = Array(weekly ? 0 : first.getDay()).fill('<div class="blank" aria-hidden="true"></div>');
  for (let day = first; day <= last; day = addDays(day, 1)) {
    const key = dateKey(day);
    const dayEvents = byDay.get(key) || [];
    const googleBusy = googleBusyDates.has(key);
    cells.push(`<div class="day ${key === today ? 'today' : ''} ${googleBusy ? 'google-busy' : ''}"><time datetime="${key}">${day.getDate()}</time>
      ${dayEvents.map(event => `<a href="#events/${encodeURIComponent(event.id)}" title="${escape(nameOf(event.customerId))}">
        <bdi>${escape(event.start)}</bdi><span> ${escape(event.kind)}</span></a>`).join('')}
      ${googleBusy && !dayEvents.length ? '<span class="google-busy-tag">תפוס ב־Google</span>' : ''}</div>`);
  }
  const title = weekly ? shortDate.formatRange(first, last) :
    new Intl.DateTimeFormat('he-IL', { month: 'long', year: 'numeric' }).format(first);
  return `<section class="panel section"><div class="section-head">
    <h2>${title}</h2><div class="actions" role="group" aria-label="תצוגת יומן">
      <button class="quiet" data-calendar-mode="month" aria-pressed="${!weekly}">חודש</button>
      <button class="quiet" data-calendar-mode="week" aria-pressed="${weekly}">שבוע</button></div></div>
    <div class="actions calendar-controls"><button class="quiet" data-calendar-offset="-1">${weekly ? 'שבוע קודם' : 'חודש קודם'}</button>
    <button class="quiet" data-calendar-offset="0">היום</button>
    <button class="quiet" data-calendar-offset="1">${weekly ? 'שבוע הבא' : 'חודש הבא'}</button>
    ${data.googleCalendarReadEnabled ? '<button class="quiet" type="button" id="refresh-google-calendar">רענון מיומן Google</button>' : ''}</div>
    <div class="calendar ${weekly ? 'calendar-week' : ''}">${['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'].map(day => `<div class="weekday">${day}</div>`).join('')}${cells.join('')}</div>
    <h2 class="month-list">${weekly ? 'אירועי השבוע' : 'אירועי החודש'}</h2>${eventTable(events)}</section>`;
}

const field = (label, name, value = '', type = 'text', options = '') =>
  `<label>${label}<input name="${name}" type="${type}" value="${escape(value)}" required ${options}></label>`;
const select = (label, name, options, value) =>
  `<label>${label}<select name="${name}" required><option value="">בחירה</option>${options.map(([id, text]) =>
    `<option value="${escape(id)}" ${id === value ? 'selected' : ''}>${escape(text)}</option>`).join('')}</select></label>`;
const choices = values => values.map(value => [value, value]);
const textarea = (label, name, value, required = '') =>
  `<label class="wide">${label}<textarea name="${name}" rows="4" ${required}>${escape(value)}</textarea></label>`;
const price = (label, name, value, min) => field(label, name, value == null ? '' : value / 100, 'number',
  `min="${min}" max="10000000" step="0.01"`);
const contactFields = item => field('שמות הלקוחות', 'names', item.names, 'text', 'maxlength="254"') +
  field('מספר טלפון', 'phone', item.phone, 'tel', 'dir="ltr" maxlength="254"');
const optionalEmail = value => `<label>כתובת דוא״ל (לא חובה)<input name="email" type="email" dir="ltr"
  maxlength="254" value="${escape(value)}"></label>`;
const eventFields = (item, contract = false) => select('סוג האירוע', 'kind', choices(kinds), item.kind) +
  field('תאריך האירוע', 'date', item.date, 'date') + field('מקום האירוע', 'venue', item.venue) +
  field('שעת התחלה', 'start', item.start, 'time') +
  (contract ? '<label>שעת סיום<output>ללא הגבלת שעת סיום</output><small>לפי תנאי התבנית הרשמית. שעת הסיום ביומן האירועים נשמרת בנפרד.</small></label>' :
  `<div class="end-time"><label>שעת סיום <input name="end" type="time" value="${escape(item.end)}"
    ${item.end === null ? 'disabled' : ''}></label>
    <label class="check"><input name="unlimitedEnd" type="checkbox" ${item.end === null ? 'checked' : ''}>
    ללא הגבלת שעת סיום</label></div>`);

function editor(page) {
  if (!editing) return '';
  const item = data[page].find(record => record.id === editing) || {};
  if (page === 'contracts' && item.signedAt) return '';
  let fields;
  if (page === 'customers') fields = contactFields(item) +
    `<label>שם עסק (לא חובה)<input name="businessName" maxlength="254" value="${escape(item.businessName)}"></label>
     <label>ח.פ. (לא חובה)<input name="companyNumber" inputmode="numeric" dir="ltr" pattern="[0-9]{9}" title="9 ספרות" maxlength="9" value="${escape(item.companyNumber)}"></label>`;
  if (page === 'events') fields = select('לקוחות', 'customerId', data.customers.filter(c => !c.recycledAt || c.id === item.customerId).map(c => [c.id, c.names]), item.customerId) +
    eventFields(item) + select('סטטוס', 'status', choices(statuses), item.status || statuses[0]);
  const retainedEvent = page === 'contracts' && trashItems('events').find(event => event.id === item.eventId);
  const eventChoices = page === 'contracts' ? sortedEvents().map(event =>
    [event.id, nameOf(event.customerId) + ' · ' + displayDate(event.date)]) : [];
  if (retainedEvent) eventChoices.push([retainedEvent.id, nameOf(retainedEvent.customerId) + ' · אירוע בסל המיחזור']);
  if (page === 'contracts') fields = select('אירוע מקושר', 'eventId', eventChoices,
    item.eventId || (data.events.length === 1 ? data.events[0].id : '')) + contactFields(item) +
    optionalEmail(item.email) + eventFields(item, true) + price('מחיר כולל (₪)', 'total', item.total, '0.01') + price('מקדמה (₪)', 'deposit', item.deposit ?? 0, 0) +
    '<label>יתרה לאחר מקדמה<output name="remaining">—</output></label>' +
    `<details class="wide legal-preview"><summary>תנאי החוזה · גרסה ${escape(data.template.version)}</summary>
    <p><a href="/admin/api/templates/wedding">הורדת ה־PDF המקורי</a></p>
    <p class="prewrap">${escape(data.template.terms)}</p></details>` +
    textarea('הערות ותנאים מיוחדים', 'notes', item.notes, 'maxlength="12000"') +
    '<dialog id="contract-preview" class="panel" aria-labelledby="preview-title"><h2 id="preview-title">תצוגה מקדימה של החוזה</h2><div data-preview-content></div><button type="button" class="quiet" data-close-preview>סגירה</button></dialog>';
  if (page === 'payments') {
    fields = `<label>שיוך תשלום<select data-target><option value="contract">לפי חוזה</option>
      <option value="customer">לפי לקוח</option></select></label>
      <label>חיפוש<input type="search" data-payment-search placeholder="שם לקוח או מספר חוזה"></label>
      <label class="wide"><span data-target-label></span><select required data-recipient></select></label>
      <div class="wide notice" data-payment-summary role="status"></div>` +
      select('סוג תשלום', 'type', [['deposit', 'מקדמה'], ['balance', 'תשלום יתרה']], 'deposit') +
      price('סכום (₪)', 'amount', null, '0.01') + field('תאריך קבלה', 'date', today, 'date') +
      select('אמצעי תשלום', 'method', Object.entries(receiptMethods), 'unknown') +
      textarea('הערות', 'notes', '', 'maxlength="2000"') +
      '<label>אסמכתה ייחודית של ספק התשלום (אם קיימת)<input name="reference" maxlength="100"></label>' +
      '<fieldset class="wide" data-cheque-fields disabled hidden><legend>פרטי שיק</legend>' +
      '<label>מספר שיק<input name="chequeNumber" maxlength="30" required></label>' +
      '<label>שם הבנק<input name="chequeBank" maxlength="100" required></label>' +
      '<label>תאריך פירעון<input name="chequeDue" type="date" required></label></fieldset>';
  }
  if (!fields) return '';
  if (page === 'customers' && item.id) {
    fields += `<div class="wide">${customerPayments(paymentsByCustomer().get(item.id))}</div>`;
  }
  return `<section class="panel section editor"><h2>${item.id ? 'עריכת רשומה' : 'רשומה חדשה'}</h2>
    ${page==='events'&&item.id?'<div data-invite="'+escape(item.id)+'"></div>':''}
    ${page==='events'&&item.id?musicCard(item.id):''}
    <form id="editor" class="form-grid">${fields}
    <div class="wide actions"><button class="primary" type="submit">${page === 'contracts' ? 'שמירת חוזה' : 'שמירה'}</button>
    ${page === 'contracts' ? '<button type="button" class="quiet" data-preview>תצוגה מקדימה של החוזה</button>' : ''}
    <button type="button" class="quiet" data-cancel>ביטול</button>
    ${item.id && ['customers', 'events', 'contracts'].includes(page) ? trashAction(page, item.id) : ''}
    ${page === 'events' ? receiptEntry('event', item.id) : ''}</div>
    <p class="wide error" role="alert"></p></form></section>`;
}

function normalizeSearch(value) {
  return String(value || '').normalize('NFKC').toLocaleLowerCase('he').trim();
}

function archiveTable() {
  const query = normalizeSearch(archive.query);
  const contracts = data.contracts.filter(contract => contract.signedAt &&
    (!archive.kind || contract.kind === archive.kind) &&
    (!archive.balance || (balanceFor(contract).outstanding > 0) === (archive.balance === 'open')) &&
    (!query || [contract.names, contract.number, contract.venue, contract.phone, contract.email]
      .some(value => normalizeSearch(value).includes(query))))
    .sort((a, b) => b.signedAt.localeCompare(a.signedAt));
  return `<p class="muted" role="status">${contracts.length} חוזים</p>${table(
    ['לקוחות', 'אירוע', 'מחיר כולל', 'יתרה לתשלום', 'חתימת לקוח', 'חתימת ספק', 'פעולות'],
    contracts.map(contract => [escape(contract.names), displayDate(contract.date), money(contract.total),
      money(balanceFor(contract).outstanding), displayDate(contract.customerSignedAt), displayDate(contract.signedAt),
      signedLink(contract, 'צפייה וייצוא') + ' ' + trashAction('contracts', contract.id)]))}`;
}

function archivePanel() {
  return `<section class="panel section"><div class="archive-controls">
    <label>חיפוש חוזה<input id="archive-search" type="search" autocomplete="off" value="${escape(archive.query)}"
      placeholder="שם, מספר חוזה או מקום"></label>
    <label>סוג אירוע<select id="archive-kind"><option value="">כל הסוגים</option>
      ${kinds.map(kind => `<option ${archive.kind === kind ? 'selected' : ''}>${escape(kind)}</option>`).join('')}</select></label>
    <label>יתרה<select id="archive-balance"><option value="">כל החוזים</option>
      <option value="open" ${archive.balance === 'open' ? 'selected' : ''}>יתרה פתוחה</option>
      <option value="paid" ${archive.balance === 'paid' ? 'selected' : ''}>שולם במלואו</option></select></label>
    </div><div id="archive-results">${archiveTable()}</div></section>`;
}

const activeCustomers = () => data.customers.filter(c => !c.recycledAt);
const normalizeName = value => (value || '').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/\s+/g,' ').trim();
const digits = value => (value || '').replace(/\D/g,'');
function customerPayments(rows = []) {
  if (!rows.length) return '';
  return `<details><summary>תשלומים · ${money(rows.reduce((sum, p) => sum + p.amount, 0))}</summary>
    ${rows.map(p => `<p>${displayDate(p.date)} · ${money(p.amount)} · ${p.type === 'deposit' ? 'מקדמה' : 'תשלום יתרה'}
      · ${p.contract ? 'חוזה ' + escape(p.contract.number || displayDate(p.contract.date)) : 'ללא חוזה'}
      · ${escape(receiptMethods[p.method] || receiptMethods.unknown)}<br>${escape(p.notes || '')}</p>`).join('')}</details>`;
}

function paymentsByCustomer() {
  const events = new Map([...data.events, ...trashItems('events')].map(e => [e.id, e.customerId]));
  const contracts = new Map(allContracts().map(c => [c.id, c]));
  const history = new Map();
  for (const payment of [...data.payments].sort((a,b) => b.date.localeCompare(a.date))) {
    const contract = contracts.get(payment.contractId);
    const id = payment.customerId ?? events.get(contract?.eventId);
    if (!history.has(id)) history.set(id, []);
    history.get(id).push({ ...payment, contract });
  }
  return history;
}

function customerPanel() {
  const history = paymentsByCustomer();
  return `<div class="customer-search" role="search">
    <input id="customer-query" type="search" aria-label="חיפוש לקוחות" autocomplete="off" placeholder="שם, עסק, טלפון או ח.פ.">
    <button type="button" class="quiet" id="clear-customers">ניקוי</button>
    <span id="customer-count" role="status"></span>
  </div><div class="customer-list">${table(['לקוחות', 'טלפון', 'דוא״ל', 'פעולות'], activeCustomers().map(item =>
    [escape(item.names) + (item.businessName ? '<br>'+escape(item.businessName) : '') +
      (item.companyNumber ? '<br>ח.פ. '+escape(item.companyNumber) : '') + customerPayments(history.get(item.id)),
      `<bdi>${escape(item.phone)}</bdi>`, `<bdi>${escape(item.email)}</bdi>`,
      editButton(item.id)+' '+trashAction('customers',item.id)]))}</div>`;
}
function connectCustomerSearch(){
  const input = app.querySelector('#customer-query');
  if (!input) return;
  const clear = app.querySelector('#clear-customers');
  const customers = activeCustomers();
  const rows = [...app.querySelectorAll('.customer-list tbody tr')].map((row,i)=>{
    const c=customers[i], phone=digits(c.phone);
    return {row, names:[c.names,c.businessName].map(normalizeName),
      numbers:[phone,phone.replace(/^972/,'0'),digits(c.companyNumber)]};
  });
  function filter(){
    const q=normalizeName(input.value), number=/^[+0-9().\s-]+$/.test(q) ? digits(q) : '';
    let count=0;
    for(const {row,names,numbers} of rows){
      row.hidden=!(names.some(n=>n.includes(q)) || (number && numbers.some(n=>n.includes(number))));
      if(!row.hidden)count++;
    }
    app.querySelector('#customer-count').textContent='תוצאות: '+count;
    clear.disabled=!input.value;
  }
  input.oninput=filter;
  clear.onclick=()=>{input.value='';filter();input.focus()};
  filter();
}

function records(page) {
  if (page === 'customers') return customerPanel();
  if (page === 'events') return eventTable(sortedEvents(), true);
  if (page === 'contracts') {
    return table(['לקוחות', 'אירוע', 'מחיר כולל', 'יתרה לתשלום', 'סטטוס', 'פעולות'],
      data.contracts.filter(contract => !contract.signedAt).map(contract => [
        escape(contract.names), displayDate(contract.date), money(contract.total),
        money(balanceFor(contract).outstanding), `<span class="status">${signingLabel(contract)}</span>`,
        (['cancelled', 'awaiting_supplier'].includes(signingStatus(contract)) ? '' : editButton(contract.id) + ' ') +
          signedLink(contract, 'תצוגה וחתימה') + ' ' + trashAction('contracts', contract.id),
      ]));
  }
  return `<h2>יתרות ומקדמות לפי חוזה</h2>${table(['לקוחות', 'תאריך אירוע', 'מקדמה מוסכמת', 'מקדמה שהתקבלה', 'סך שהתקבל', 'יתרה לתשלום'],
    data.contracts.map(contract => {
      const balance = balanceFor(contract);
      return [escape(contract.names), displayDate(contract.date), money(balance.agreedDeposit),
        money(balance.depositReceived), money(balance.totalReceived), money(balance.outstanding)];
    }))}
    <h2 class="month-list">היסטוריית תשלומים</h2>${table(['לקוחות', 'סוג תשלום', 'סכום', 'תאריך קבלה'],
      [...data.payments].sort((a, b) => b.date.localeCompare(a.date)).map(payment => [
        escape(payment.customerId ? nameOf(payment.customerId) + ' · ללא חוזה' : allContracts().find(contract => contract.id === payment.contractId)?.names),
        payment.type === 'deposit' ? 'מקדמה' : 'תשלום יתרה', money(payment.amount), displayDate(payment.date) + (payment.contractId ? receiptEntry('payment', payment.id) : ''),
      ]))}`;
}

function recyclePanel() {
  if (!data.recycleAvailable) return '<p class="notice">סל המיחזור עדיין לא הופעל בשרת.</p>';
  const rows = [
    ...trashItems('customers').map(customer => ({ ...customer, collection: 'customers' })),
    ...trashItems('events').map(event => ({ ...event, names: nameOf(event.customerId), collection: 'events' })),
    ...trashItems('quotes').map(quote => ({ ...quote, collection: 'quotes' })),
    ...trashItems('contracts').map(contract => ({ ...contract, collection: 'contracts' })),
  ].sort((a, b) => b.recycledAt.localeCompare(a.recycledAt));
  return `<section class="panel section recycle-list">${table(['סוג', 'לקוח', 'תאריך האירוע', 'הועבר לסל', 'פעולות'],
    rows.map(item => [
      item.collection === 'customers' ? 'לקוח'
        : item.collection === 'events' ? 'אירוע'
        : item.collection === 'quotes' ? (item.acceptedAt ? 'הצעת מחיר שאושרה' : 'הצעת מחיר')
        : item.signedAt ? 'חוזה חתום' : 'חוזה',
      escape(item.names) + (item.collection === 'quotes' && item.number != null ? ` <small class="muted"><bdi>#${escape(item.number)}</bdi></small>` : ''),
      item.date ? displayDate(item.date) : '—', displayDate(item.recycledAt),
      (item.collection === 'contracts' ? signedLink(item, 'צפייה') + ' '
        : item.collection === 'quotes' ? `<a class="quiet" href="#quotes/${encodeURIComponent(item.id)}">צפייה</a> ` : '') +
        restoreButton(item.collection, item.id),
    ]))}</section>`;
}

async function changeRecycle(button, page) {
  const restore = Boolean(button.dataset.restore);
  const collection = button.dataset.restore || button.dataset.recycle;
  let record;
  if (collection === 'quotes') {
    if (restore) {
      record = trashItems('quotes').find(item => item.id === button.dataset.id);
    } else {
      const q = activeQuotes.find(item => item.id === button.dataset.id);
      if (q) record = { id: q.id, names: q.content?.couple || '', number: q.quote_number, date: q.content?.date || '' };
    }
  } else {
    record = (restore ? trashItems(collection) : data[collection]).find(item => item.id === button.dataset.id);
  }
  if (!record) return;
  const item = collection === 'events' ? { ...record, names: nameOf(record.customerId) } : record;
  let linked = collection === 'events' && allContracts().some(contract => contract.eventId === item.id);
  const error = app.querySelector('#mutation-error');
  error.textContent = '';
  button.disabled = true;
  try {
    if (!restore && !await confirmRecycle(collection, item, linked)) return;
    let result = await repository.recycle(collection, item.id, restore ? 'restore' : 'recycle', linked);
    if (result.status === 'linked') {
      linked = true;
      if (!await confirmRecycle(collection, item, linked)) return;
      result = await repository.recycle(collection, item.id, 'recycle', true);
    }
    if (result.status !== 'ok') throw new Error('לא ניתן לעדכן את סל המיחזור.');
    if (collection === 'events') googleBusyLoaded = false;
    editing = null;
    if (location.hash.includes('/') && !(collection === 'quotes' && restore)) {
      history.replaceState(null, '', '#' + page);
    }
    const doneMessage = collection === 'customers'
      ? (restore ? 'הלקוח שוחזר בהצלחה.' : 'הלקוח הועבר לסל המיחזור בהצלחה.')
      : collection === 'quotes'
        ? (restore ? 'הצעת המחיר שוחזרה בהצלחה. ניתן להפיק קישור חדש.' : 'הצעת המחיר הועברה לסל המיחזור והקישור בוטל.')
        : restore ? 'הרשומה שוחזרה.' : 'הרשומה הועברה לסל המיחזור.';
    await render(doneMessage);
  } catch (failure) {
    error.textContent = failure.message;
  } finally {
    button.disabled = false;
  }
}

function updateBalance(form) {
  const { total, deposit, remaining } = form.elements;
  const invalid = deposit.valueAsNumber > total.valueAsNumber;
  deposit.setCustomValidity(invalid ? 'המקדמה אינה יכולה לעלות על המחיר הכולל.' : '');
  remaining.value = Number.isFinite(total.valueAsNumber) && !invalid
    ? money(Math.round(total.valueAsNumber * 100) - Math.round((deposit.valueAsNumber || 0) * 100)) : '—';
}

function connectPayment(form) {
  const mode = form.querySelector('[data-target]');
  const search = form.querySelector('[data-payment-search]');
  const recipient = form.querySelector('[data-recipient]');
  const summary = form.querySelector('[data-payment-summary]');
  const events = new Map([...data.events, ...trashItems('events')].map(e => [e.id, e.customerId]));
  const customerName = c => nameOf(events.get(c.eventId));
  function describe() {
    const contract = mode.value === 'contract' && data.contracts.find(c => c.id === recipient.value);
    if (!contract) {
      summary.textContent = mode.value === 'customer' ? 'התשלום יירשם ללקוח בלבד, ללא שינוי ביתרות החוזים.' : 'בחרו חוזה להצגת היתרה';
      return;
    }
    const balance = balanceFor(contract);
    summary.textContent = `${customerName(contract)} · סכום החוזה ${money(contract.total)} · שולם ${money(balance.totalReceived)} · יתרה לתשלום ${money(balance.outstanding)}`;
  }
  function filter() {
    const direct = mode.value === 'customer';
    recipient.name = direct ? 'customerId' : 'contractId';
    form.querySelector('[data-target-label]').textContent = direct ? 'לקוח' : 'חוזה';
    const query = normalizeName(search.value);
    const options = (direct ? activeCustomers() : data.contracts).map(row => {
      const label = direct ? [row.names, row.phone] :
        [row.number, customerName(row), row.names, displayDate(row.date)];
      return new Option([...new Set(label.filter(Boolean))].join(' · '), row.id);
    }).filter(option => normalizeName(option.text).includes(query));
    recipient.replaceChildren(new Option(options.length ? 'בחירה' : 'לא נמצאו תוצאות', ''), ...options);
    describe();
  }
  mode.addEventListener('change', () => { search.value = ''; filter(); });
  search.addEventListener('input', filter);
  recipient.addEventListener('change', describe);
  filter();
}

function connectForm(page) {
  const form = app.querySelector('#editor');
  if (!form) return;
  const { end, unlimitedEnd } = form.elements;
  if (unlimitedEnd) {
    unlimitedEnd.addEventListener('change', () => { end.disabled = unlimitedEnd.checked; });
  }
  if (page === 'contracts') {
    updateBalance(form);
    form.addEventListener('input', () => updateBalance(form));
    const fillFromEvent = () => {
      const event = data.events.find(item => item.id === form.elements.eventId.value);
      if (!event) return;
      const customer = data.customers.find(item => item.id === event.customerId);
      for (const key of ['names', 'phone', 'email', 'kind', 'date', 'venue', 'start']) {
        form.elements[key].value = event[key] ?? customer?.[key] ?? '';
      }
    };
    form.elements.eventId.addEventListener('change', fillFromEvent);
    if (editing === 'new' && form.elements.eventId.value) fillFromEvent();
    const preview = form.querySelector('#contract-preview');
    form.querySelector('[data-preview]').onclick = () => {
      if (!form.reportValidity()) return;
      preview.querySelector('[data-preview-content]').innerHTML = contractDetails({
        ...formRecord(form), terms: data.template.terms,
      });
      preview.showModal();
    };
    preview.querySelector('[data-close-preview]').onclick = () => preview.close();
  }
  if (page === 'payments') connectPayment(form);
  const chequeFields = form.querySelector('[data-cheque-fields]');
  if (chequeFields) {
    form.elements.method.addEventListener('change', () => {
      chequeFields.hidden = chequeFields.disabled = form.elements.method.value !== 'cheque';
    });
  }
  let paymentRequest;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      let message = 'הרשומה נשמרה.';
      const record = formRecord(form);
      for (const key of ['names', 'venue']) {
        if (key in record && !record[key]) throw new Error('יש למלא את כל שדות החובה.');
      }
      if (page === 'payments') {
        record.amount = Math.round(Number(record.amount) * 100);
        const submission = JSON.stringify(record);
        if (paymentRequest?.submission !== submission) paymentRequest = { submission, id: crypto.randomUUID() };
        record.requestId = paymentRequest.id;
        await repository.addPayment(record);
      } else {
        const isNew = editing === 'new';
        const previousEvent = page === 'events' && !isNew ? data.events.find(item => item.id === editing) : null;
        const result = await repository.save(page, { ...record, id: editing });
        if (page === 'contracts' && result.pdfStatus !== 'stored') {
          message = result.pdfStatus === 'download-only'
            ? 'החוזה נשמר. ה־PDF זמין להורדה, אך טרם נשמר באחסון הפרטי.'
            : 'החוזה נשמר. הפקת ה־PDF עדיין ממתינה. אפשר לנסות שוב ממסך החוזה.';
        } else if (page === 'events' && data.googleCalendarConfigured && shouldSyncEvent({ isNew, previous: previousEvent, saved: record })) {
          const customer = data.customers.find(item => item.id === record.customerId);
          const isCancel = record.status === 'בוטל';
          const sync = await syncEventToGoogleCalendar({
            id: result.id || editing,
            action: isCancel ? 'delete' : 'upsert',
            title: `${record.kind} · ${customer?.names || record.venue}`,
            date: record.date,
            startTime: record.start || '',
            endTime: record.end || '',
            location: record.venue || '',
            clientName: customer?.names || '',
            clientPhone: customer?.phone || '',
            notes: `סטטוס: ${record.status}${record.end ? '' : ' · ללא הגבלת שעת סיום'}`,
            eventId: previousEvent?.googleEventId || '',
          });
          googleBusyLoaded = false;
          if (sync.ok) {
            if (!isCancel) googleBusyDates.add(record.date);
            message = isCancel ? 'האירוע בוטל והוסר מיומן Google.' : 'האירוע נשמר. האירוע סונכרן ליומן Google';
          } else if (sync.configured) {
            message = sync.message || 'האירוע נשמר באפליקציה, אך הסנכרון ליומן Google ממתין לסנכרון.';
          }
        }
      }
      if (location.hash.includes('/')) location.hash = page;
      editing = null;
      await render(message);
    } catch (error) {
      form.querySelector('.error').textContent = error.message;
      button.disabled = false;
    }
  });
}

function formRecord(form) {
  const record = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
  const { end, unlimitedEnd } = form.elements;
  if (unlimitedEnd) {
    record.end = unlimitedEnd.checked ? null : end.value || null;
    delete record.unlimitedEnd;
  }
  if ('total' in record) {
    record.end = null;
    record.total = Math.round(Number(record.total) * 100);
    record.deposit = Math.round(Number(record.deposit) * 100);
  }
  return record;
}

async function render(message = '') {
  if(await leaveMusic()===false)return;
  const version = ++renderVersion;
  const [route, id] = location.hash.slice(1).split('/');
  const page = Object.hasOwn(pages, route) ? route : 'dashboard';
  let snapshot;
  try {
    snapshot = await repository.snapshot();
    if (page === 'contracts' && editing) {
      const draft = snapshot.contracts.find(item => item.id === editing);
      if (!draft?.signedAt) snapshot.template = draft?.templateVersion
        ? { version: draft.templateVersion, terms: draft.terms } : await repository.template();
    }
  } catch (error) {
    if (version === renderVersion) showFailure(error);
    return;
  }
  if (version !== renderVersion) return;
  data = snapshot;
  today = dateKey();
  if (page === 'events' && id && data.events.some(event => event.id === id)) editing = id;
  const create = { customers: 'לקוח חדש', events: 'אירוע חדש', contracts: 'חוזה חדש', payments: 'רישום תשלום' }[page];
  const action = create ? `<button class="primary" data-new>＋ ${create}</button>` : '';
  if (page === 'calendar' && snapshot.googleCalendarReadEnabled && !googleBusyLoaded) {
    const busy = await fetchGoogleBusyDates();
    if (version !== renderVersion) return;
    if (busy.ok) {
      googleBusyDates = busy.busyDates;
      googleBusyLoaded = true;
    }
  }
  const quotePage = page === 'quotes' ? await quotesPage(id, snapshot,
    /^page-\d+$/.test(id || '') ? Number(id.slice(5)) : 0) : null;
  activeQuotes = quotePage?.quotes || (quotePage?.quote ? [quotePage.quote] : []);
  const exampleRoute = id === 'examples' || id?.startsWith('example-');
  const linkedReceiptPage = page === 'receipts' && data.receiptWorkspaceAvailable && !exampleRoute;
  const receiptPage = page === 'receipts'
    ? linkedReceiptPage ? await linkedReceiptsPage(id, snapshot) :
      await receiptsPage(id === 'examples' ? null : exampleRoute ? id.slice(8) : id, data.receiptWorkspaceAvailable)
    : null;
  if (version !== renderVersion) return;
  const content = page==='music' ? '<section class="music" id="music">טוען…</section>' : page==="reviews" ? '<div id="reviews"></div>' : receiptPage ? receiptPage.html : quotePage ? quotePage.html : page === 'dashboard' ? dashboard() : page === 'calendar' ? calendar() :
    page === 'archive' ? archivePanel() : page === 'recycle' ? recyclePanel() : page === 'settings' ? pushSettingsPanel : editor(page) + `<section class="panel section">${records(page)}</section>`;
  const navLink = (key, label, icon) => `<a href="#${key}" ${page === key ? 'aria-current="page"' : ''}><i aria-hidden="true">${icon}</i><span>${label}</span></a>`;
  const mobile = [['dashboard', 'בית'], ['calendar', 'יומן'], ['customers', 'לקוחות'], ['contracts', 'חוזים']];
  const receiptsAvailable = data.receiptExamplesAvailable || data.receiptWorkspaceAvailable;
  const more = ['events','music', 'quotes','reviews', ...(receiptsAvailable ? ['receipts'] : []),
    'archive', 'payments', ...(data.recycleAvailable ? ['recycle'] : []), 'settings'];
  app.innerHTML = `<div class="shell"><aside class="sidebar">${brand}<nav aria-label="ניווט ניהול">
    ${Object.entries(pages).filter(([key]) => (key !== 'recycle' || data.recycleAvailable) &&
      (key !== 'receipts' || receiptsAvailable))
      .map(([key, [label, icon]]) => navLink(key, label, icon)).join('')}
    </nav><button class="quiet logout" id="logout">יציאה</button></aside>
    <nav class="mobile-nav" aria-label="ניווט מהיר">
      ${mobile.map(([key, label]) => navLink(key, label, pages[key][1])).join('')}
      <details ${more.includes(page) ? 'class="current"' : ''}><summary><i aria-hidden="true">⋯</i>עוד</summary>
        <div class="panel">${more.map(key => navLink(key, ...pages[key])).join('')}</div></details></nav>
    <div class="workspace"><div class="topbar"><span>מערכת ניהול פרטית</span>
      <button class="quiet" type="button" data-install aria-expanded="false" hidden>התקנה במכשיר</button></div>${installHelp}
    <header class="page-head"><div><h1>${pages[page][0]}</h1>${page === 'dashboard' ? '<p>תמונת מצב של האירועים, החוזים והתשלומים.</p>' : ''}</div>${action}</header>
    <p class="error" id="mutation-error" role="alert"></p>
    ${message ? `<p class="notice" role="status">${escape(message)}</p>` : ''}${content}</div></div>`;
  if (['events','dashboard','music','recycle'].includes(page)) {
    void mountMusic(app,page,id,snapshot);
  }
  app.onclick = event => {
    const syncBtn = event.target.closest('[data-google-sync]');
    if (syncBtn && !syncBtn.disabled) {
      void (async () => {
        const error = app.querySelector('#mutation-error');
        error.textContent = '';
        syncBtn.disabled = true;
        try {
          const sync = await syncEventToGoogleCalendar({ id: syncBtn.dataset.googleSync });
          if (sync.ok) {
            const ev = data.events.find(item => item.id === syncBtn.dataset.googleSync);
            if (ev?.date) googleBusyDates.add(ev.date);
          }
          await render(sync.ok ? 'האירוע סונכרן ליומן Google' : sync.message);
        } catch (failure) {
          error.textContent = failure.message;
          syncBtn.disabled = false;
        }
      })();
      return;
    }
    const button = event.target.closest('[data-recycle], [data-restore]');
    if (button && !button.disabled) void changeRecycle(button, page);
  };
  const refreshGoogle = app.querySelector('#refresh-google-calendar');
  if (refreshGoogle) {
    refreshGoogle.onclick = async () => {
      refreshGoogle.disabled = true;
      const busy = await fetchGoogleBusyDates(true);
      if (busy.ok) {
        googleBusyDates = busy.busyDates;
        googleBusyLoaded = true;
        await render('יומן Google רוענן.');
      } else {
        refreshGoogle.disabled = false;
        app.querySelector('#mutation-error').textContent = 'לא ניתן לרענן את יומן Google כרגע.';
      }
    };
  }
  if (page === 'customers') connectCustomerSearch();
  connectInstall(app);
  if (page === 'settings') void connectPushSettings(app);
  if(page==='reviews'||page==='events'||(page==='quotes'&&id==='new')) void mountReviews(app,page,snapshot);
  if (quotePage) connectQuotes(app, quotePage.quote, snapshot, render, quotePage.quotes || []);
  if (linkedReceiptPage) connectLinkedReceipts(app, receiptPage.rows);
  else if (receiptPage) connectReceipts(app, receiptPage.row, render, data.receiptWorkspaceAvailable);
  app.querySelectorAll('.mobile-nav details a').forEach(link => {
    link.addEventListener('click', () => { link.closest('details').open = false; });
  });
  app.querySelector('#logout').onclick = async () => {
    if(await leaveMusic()===false)return;
    ++renderVersion;
    data = null;
    app.innerHTML = '<p class="boot" role="status">מתנתק…</p>';
    try { await auth.signOut(); location.replace('/admin/login'); }
    catch (error) { showFailure(error); }
  };
  app.querySelectorAll('[data-new], [data-edit], [data-cancel]').forEach(button => {
    button.onclick = async () => {
      editing = button.hasAttribute('data-cancel') ? null : button.dataset.edit || 'new';
      if (!editing && id) location.hash = page;
      await render();
      app.querySelector('#editor input, #editor select')?.focus();
    };
  });
  app.querySelectorAll('[data-calendar-offset], [data-calendar-mode]').forEach(button => {
    button.onclick = () => {
      if (button.dataset.calendarMode) calendarMode = button.dataset.calendarMode;
      else {
        const offset = Number(button.dataset.calendarOffset);
        calendarDate = !offset ? new Date(today + 'T12:00:00') : calendarMode === 'week' ? addDays(calendarDate, offset * 7) :
          new Date(calendarDate.getFullYear(), calendarDate.getMonth() + offset, 1, 12);
      }
      return render().catch(showFailure);
    };
  });
  if (page === 'archive') {
    const search = app.querySelector('#archive-search');
    const kind = app.querySelector('#archive-kind');
    const balance = app.querySelector('#archive-balance');
    const filter = () => {
      Object.assign(archive, { query: search.value, kind: kind.value, balance: balance.value });
      app.querySelector('#archive-results').innerHTML = archiveTable();
    };
    search.addEventListener('input', filter);
    kind.addEventListener('change', filter);
    balance.addEventListener('change', filter);
  }
  connectForm(page);
}
function showFailure(error) {
  data = null;
  app.innerHTML = `<section class="login panel">${brand}<h1>לא ניתן לטעון את הנתונים</h1>
    <p role="alert">${escape(error.message)}</p><button class="quiet" id="retry">ניסיון נוסף</button></section>`;
  app.querySelector('#retry').onclick = () => { location.reload(); };
}
let checkingAlerts = false;
async function refreshAlerts() {
  const section = app.querySelector('.alerts');
  if (checkingAlerts || !section || document.hidden || !data) return;
  checkingAlerts = true;
  try {
    const snapshot = await repository.snapshot();
    if (!section.isConnected || !data || section.contains(document.activeElement)) return;
    const focusedHtml = alerts();
    data = snapshot;
    today = dateKey();
    const currentHtml = alerts();
    if (currentHtml !== focusedHtml) section.outerHTML = currentHtml;
  } catch {
    // Keep the current dashboard visible during temporary connection failures.
  } finally {
    checkingAlerts = false;
  }
}
document.addEventListener('visibilitychange', refreshAlerts);
setInterval(refreshAlerts, 60000);
const notificationPath = managerContractPath(location.pathname + location.search);
if (notificationPath.startsWith('/admin/?quote=')) {
  history.replaceState(null, '', '/admin/#quotes/' + notificationPath.slice('/admin/?quote='.length));
}
window.addEventListener('hashchange', () => {
  editing = null;
  window.scrollTo(0, 0);
  void render().catch(showFailure);
});
render().catch(showFailure);
