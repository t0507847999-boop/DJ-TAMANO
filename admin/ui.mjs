export const app = document.querySelector('#app');
export function table(headers, rows) {
  if (!rows.length) return '<p class="empty">אין רשומות להצגה.</p>';
  return `<div class="scroll-table" tabindex="0" role="region" aria-label="טבלת נתונים"><table><thead><tr>${headers.map(label =>
    `<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${rows.map(row =>
    '<tr>' + row.map(cell => `<td>${cell}</td>`).join('') + '</tr>').join('')}</tbody></table></div>`;
}
export const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
export const money = amount => new Intl.NumberFormat('he-IL', {
  style: 'currency', currency: 'ILS', maximumFractionDigits: 2, minimumFractionDigits: 0,
}).format(amount / 100);
export const displayDate = date => date ? new Intl.DateTimeFormat('he-IL', {
  dateStyle: 'medium',
}).format(new Date(date.length === 10 ? date + 'T12:00:00' : date)) : '—';
export const brand = '<div class="brand"><img class="brand-mark" src="/admin/icon-192.png" alt="" width="44" height="44"><div><b dir="ltr">DJ TAMANO</b><small>ניהול אירועים וחוזים</small></div></div>';

export function contractDetails(contract) {
  const details = [
    ['לקוחות', contract.names], ['טלפון', contract.phone], ...(contract.email?.trim() ? [['דוא״ל', contract.email]] : []),
    ['סוג האירוע', contract.kind], ['תאריך האירוע', displayDate(contract.date)],
    ['מקום האירוע', contract.venue], ['שעת התחלה', contract.start], ['שעת סיום', contract.end || 'ללא הגבלת שעת סיום'],
    ['מחיר כולל', money(contract.total)], ['מקדמה מוסכמת', money(contract.deposit)],
    ['יתרה לאחר מקדמה', money(contract.total - contract.deposit)],
  ];
  return '<dl class="details">' + details.map(([label, value]) =>
    `<div><dt>${label}</dt><dd><bdi>${escape(value)}</bdi></dd></div>`).join('') + '</dl>' +
    `<h2>תנאי החוזה</h2><p class="prewrap">${escape(contract.terms)}</p>` +
    (contract.notes ? `<h2>הערות ותנאים מיוחדים</h2><p class="prewrap">${escape(contract.notes)}</p>` : '');
}

