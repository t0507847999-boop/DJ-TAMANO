import { app, brand, escape, money, displayDate } from '../ui.mjs';
import { signatureFields, signaturePad } from './pad.mjs';

const token = location.pathname.split('/').at(-1);
const header = brand;
const message = '<p class="error" role="alert"></p>';
let sessionView;

function endpoint(action, download = false) {
  const query = new URLSearchParams();
  if (sessionView) query.set('view', sessionView);
  if (download) query.set('download', '1');
  return '/sign/api/' + action + (query.size ? '?' + query : '');
}

async function api(action, body) {
  const response = await fetch(endpoint(action), {
    cache: 'no-store',
    ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'הפעולה לא הושלמה.');
  return data;
}
function buttonAction(button, action) {
  button.disabled = true;
  Promise.resolve().then(action).catch(error => {
    app.querySelector('.error').textContent = error.message;
  }).finally(() => { button.disabled = false; });
}
async function contractPage() {
  const contract = await api('info');
  if (contract.consumed) {
    app.innerHTML = header + (contract.signed
      ? `<h1>החוזה נחתם בהצלחה</h1><a class="primary" href="${escape(endpoint('download'))}">הורדת החוזה החתום כ־PDF</a>`
      : '<h1>החתימה התקבלה בהצלחה</h1><p>הורדת ה־PDF תהיה זמינה כאן אחרי חתימת ספק המוזיקה.</p><button class="quiet" id="refresh">בדיקת סטטוס</button>') + message;
    const refresh = app.querySelector('#refresh');
    if (refresh) refresh.onclick = () => buttonAction(refresh, contractPage);
    return;
  }
  app.innerHTML = header + `<h1>חוזה לאישור ולחתימה</h1>
    <p><b>${escape(contract.names)}</b> · ${displayDate(contract.eventDate)} · ${escape(contract.venue)}</p>
    <p>מחיר כולל ${money(contract.total)} · מקדמה ${money(contract.deposit)} · יתרה לאחר מקדמה ${money(contract.total-contract.deposit)}</p>
    <a class="quiet" href="${escape(endpoint('pdf', true))}">הורדת החוזה לעיון</a>
    <div id="approved-pages"><p role="status">טוען את כל עמודי החוזה…</p></div>
    <form id="customer-sign" hidden>${signatureFields}
    <label class="check"><input type="checkbox" name="consent" required>קראתי את מלוא החוזה ואני מסכים/ה לתנאיו ולחתימה אלקטרונית.</label>
    ${contract.whatsappConsent ? `<label class="check"><input type="checkbox" name="whatsappOptIn">${escape(contract.whatsappConsent)}</label>` : ''}
    <button class="primary">אישור ושליחת חתימה</button></form>` + message;
  const pages = await api('pages');
  const nodes = pages.map((image, index) => {
    const img = document.createElement('img');
    img.src = 'data:image/png;base64,' + image;
    img.alt = 'עמוד ' + (index + 1) + ' מתוך ' + pages.length;
    return img;
  });
  await Promise.all(nodes.map(img => img.decode()));
  app.querySelector('#approved-pages').replaceChildren(...nodes);
  const form = app.querySelector('#customer-sign');
  form.hidden = false;
  const signature = signaturePad(form);
  form.onsubmit = event => {
    event.preventDefault();
    buttonAction(event.submitter, async () => {
      await api('complete', { ...signature(), token, approved: contract.hash,
        whatsappOptIn: form.elements.whatsappOptIn?.checked === true });
      await contractPage();
    });
  };
}
api('open', { token }).then(({ view }) => {
  sessionView = view;
  return contractPage();
}).catch(error => {
  app.innerHTML = header + '<h1>לא ניתן לפתוח את החוזה</h1>' + message;
  app.querySelector('.error').textContent = error.message;
});
