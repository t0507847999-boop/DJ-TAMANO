import { escape, displayDate } from './ui.mjs';

export const recycleButton = (collection, id) =>
  `<button class="quiet danger" type="button" data-recycle="${collection}" data-id="${escape(id)}">
    <span aria-hidden="true">🗑</span> העברה לסל</button>`;

export const restoreButton = (collection, id) =>
  `<button class="quiet" type="button" data-restore="${collection}" data-id="${escape(id)}">שחזור</button>`;

export function confirmRecycle(collection, record, linked = false) {
  const dialog = document.createElement('dialog');
  dialog.className = 'panel recycle-dialog';
  dialog.setAttribute('aria-labelledby', 'recycle-title');
  dialog.innerHTML = `<form method="dialog">
    <h2 id="recycle-title">${collection === 'customers' ? 'להעביר את הלקוח לסל המיחזור?' : collection === 'events' ? 'להעביר את האירוע לסל המיחזור?' : 'להעביר את החוזה לסל המיחזור?'}</h2>
    <p><strong>${escape(record.names)}</strong>${collection === 'customers' ? '' : ' · '+escape(displayDate(record.date))}</p>
    ${collection === 'customers' ? '<p>ניתן לשחזר את הלקוח מהסל. האירועים, החוזים, הקבלות, התשלומים וההמלצות יישמרו.</p>' : ''}
    ${linked ? '<p class="notice">לאירוע יש חוזים מקושרים, וייתכן שנרשמו עבורם תשלומים. הם יישארו במערכת. רק האירוע יוסר מהיומן.</p>' : ''}
    ${collection === 'contracts' ? '<p>קישור החתימה יבוטל. המסמך, החתימות והתשלומים יישמרו. שחזור לא יפעיל מחדש את הקישור.</p>' : ''}
    <div class="actions"><button class="quiet" value="cancel" autofocus>ביטול</button>
      <button class="primary" value="confirm">העברה לסל</button></div>
    </form>`;
  document.body.append(dialog);
  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      const confirmed = dialog.returnValue === 'confirm';
      dialog.remove();
      resolve(confirmed);
    }, { once: true });
    dialog.showModal();
  });
}
