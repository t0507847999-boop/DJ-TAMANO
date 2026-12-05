import { repository, request } from '../runtime.mjs';
import { app, brand, contractDetails, displayDate, escape } from '../ui.mjs';
import { signingStatus, signingLabel } from './status.mjs';
import { signatureFields, signaturePad } from './pad.mjs';
import '../pwa.mjs';
import { recycleButton, restoreButton, confirmRecycle } from '../recycle.mjs';

const deliveryLabels = {
  no_consent: 'לא ניתנה הסכמה לשליחה בוואטסאפ.',
  pending: 'החוזה ממתין לשליחה.',
  preparing: 'החוזה בהכנה לשליחה.',
  sending: 'בקשת השליחה בתהליך.',
  uncertain: 'טרם התקבל אישור שליחה. ממתינים לעדכון מ־Meta.',
  accepted: 'Meta קיבלה את הבקשה. ממתינים לאישור שליחה.',
  sent: 'החוזה נשלח ללקוח בוואטסאפ.',
  delivered: 'החוזה נמסר ללקוח בוואטסאפ.',
  failed: 'שליחת החוזה בוואטסאפ נכשלה.',
};

function deliveryPanel(contract) {
  const delivery = contract.whatsappDelivery;
  const message = deliveryLabels[delivery?.status] || 'אין בקשת שליחה עבור חוזה זה.';
  const pdf = '/admin/api/contracts/' + encodeURIComponent(contract.id) + '/pdf?download=1';
  const retry = contract.whatsappEnabled && ['failed', 'pending'].includes(delivery?.status);
  return `<section class="panel section screen-only" id="signing-controls">
    <h2>החוזה נחתם בהצלחה</h2>
    <p id="signing-feedback" role="status" aria-live="polite">שני הצדדים חתמו וה־PDF החתום זמין.</p>
    <div class="actions">
      <button class="primary" id="share-signed" type="button" hidden>הכנת PDF לשיתוף</button>
      <a class="quiet" href="${pdf}">הורדת החוזה החתום כ־PDF</a>
      ${contract.signedWhatsAppUrl ? `<a class="quiet" href="${escape(contract.signedWhatsAppUrl)}" target="_blank" rel="noopener noreferrer">פתיחת הודעה בוואטסאפ</a>`
        : '<p class="muted">מספר הטלפון בחוזה אינו תקין לפתיחת וואטסאפ.</p>'}
    </div>
    ${contract.signedWhatsAppUrl ? '<p class="muted">צרפו להודעה בוואטסאפ את ה־PDF שהורדתם ושלחו אותה ידנית.</p>' : ''}
    ${contract.whatsappEnabled ? `<p>${message}
      ${delivery?.sent_at ? ' · ' + displayDate(delivery.sent_at) : ''}</p>
      ${retry ? '<button class="quiet" type="button" data-action="whatsapp-retry">ניסיון שליחה חוזר</button>' : ''}
      <button class="quiet" type="button" id="refresh-delivery">עדכון סטטוס</button>` : ''}
    <p class="error" id="signing-error" role="alert"></p></section>`;
}

function connectShare(id) {
  const button = app.querySelector('#share-signed');
  if (!button || !navigator.share || !navigator.canShare) return;
  const filename = 'DJ-TAMANO-signed-contract.pdf';
  if (!navigator.canShare({ files: [new File(['%PDF-'], filename, { type: 'application/pdf' })] })) return;
  button.hidden = false;
  const feedback = app.querySelector('#signing-feedback');
  const failure = app.querySelector('#signing-error');
  let file;
  const reset = () => {
    file = undefined;
    button.textContent = 'הכנת PDF לשיתוף';
  };
  window.addEventListener('pagehide', reset, { once: true });
  button.onclick = async () => {
    failure.textContent = '';
    button.disabled = true;
    try {
      if (!file) {
        const pdf = await repository.downloadPdf(id);
        if (pdf.type !== 'application/pdf' || !pdf.size) throw new Error('השרת לא החזיר PDF תקין.');
        file = new File([pdf], filename, { type: 'application/pdf' });
        if (!navigator.canShare({ files: [file] })) {
          reset();
          throw new Error('המכשיר אינו יכול לשתף את הקובץ הזה. אפשר להוריד אותו ולצרף ידנית.');
        }
        button.textContent = 'פתיחת תפריט שיתוף';
        feedback.textContent = 'ה־PDF מוכן. פתחו את תפריט השיתוף ובחרו בוואטסאפ.';
        return;
      }
      await navigator.share({ files: [file], title: 'החוזה החתום · DJ TAMANO' });
      feedback.textContent = 'הקובץ הועבר לתפריט השיתוף.';
      reset();
    } catch (error) {
      if (error.name !== 'AbortError') {
        failure.textContent = 'השיתוף לא הושלם. אפשר להוריד את ה־PDF ולצרף אותו ידנית בוואטסאפ.';
        reset();
      }
    } finally {
      button.disabled = false;
    }
  };
}

function signingPanel(contract) {
  const state = signingStatus(contract);
  if (contract.recycledAt) return `<section class="panel section screen-only">
    <h2>החוזה בסל המיחזור</h2>
    ${contract.signedAt ? `<a class="quiet" href="/admin/api/contracts/${encodeURIComponent(contract.id)}/pdf?download=1">הורדת ה־PDF החתום המקורי</a>` : ''}
    </section>`;
  if (state === 'signed') return deliveryPanel(contract);
  if (state === 'cancelled') return '';
  if (!contract.signingTest && !contract.signingManual) {
    if (!['draft', 'awaiting_signature', 'expired'].includes(state)) return '';
    return `<section class="panel section screen-only" id="signing-controls"><h2>חתימה</h2>
      <button class="primary" type="button" data-action="whatsapp" disabled aria-describedby="whatsapp-unavailable">שליחת חוזה בוואטסאפ</button>
      <p class="muted" id="whatsapp-unavailable">שליחה מדומה זמינה רק בחוזה הבדיקה שהוגדר בשרת.</p></section>`;
  }
  return `<section class="panel section screen-only" id="signing-controls"><h2>${contract.signingTest ? 'חתימה · בדיקה' : 'חתימה'}</h2>
    ${state === 'awaiting_supplier' ? `<form id="supplier-sign">${signatureFields}
      <label class="check"><input name="consent" type="checkbox" required>
      אני מאשר/ת במפורש את חתימת ספק המוזיקה על החוזה.</label>
      <button class="primary">חתימת ספק וסגירת חוזה</button></form>` : `
      <div class="actions"><button class="quiet" data-action="prepare">הכנת חוזה לחתימה</button>
      <button class="primary" data-action="issue">${state === 'draft' ? 'יצירת קישור לחתימה' : 'יצירת קישור חדש'}</button>
      ${contract.signingTest ? '<button class="primary" type="button" data-action="whatsapp">שליחת חוזה בוואטסאפ</button>' : ''}
      ${contract.signingManual ? '<button class="primary" type="button" data-action="whatsapp-manual">הכנת הודעה לוואטסאפ</button>' : ''}
      <button class="quiet" data-action="revoke" ${state === 'draft' ? 'hidden' : ''}>ביטול קישור</button>
      <button class="quiet" data-action="cancel">ביטול חוזה</button></div>
      <div id="invite-result" hidden><label>קישור אישי לחתימה<input readonly dir="ltr" id="invite-link"></label>
      <div class="actions"><button class="quiet" type="button" id="copy-link">העתקת קישור החתימה</button>
      <a id="manual-whatsapp" class="primary" target="_blank" rel="noopener noreferrer" hidden>פתיחת הודעה בוואטסאפ</a></div></div>`}
    <p id="signing-feedback" role="status"></p><p class="error" id="signing-error" role="alert"></p></section>`;
}

function connectSigning(id) {
  const panel = app.querySelector('#signing-controls');
  const feedback = panel?.querySelector('#signing-feedback');
  if (!feedback) return;
  const failure = panel.querySelector('#signing-error');
  const refresh = panel.querySelector('#refresh-delivery');
  if (refresh) refresh.onclick = () => render().catch(error => { failure.textContent = error.message; });
  const run = async (button, action, body = {}) => {
    button.disabled = true;
    failure.textContent = '';
    feedback.textContent = action === 'whatsapp' ? 'מדמה שליחת חוזה…' : '';
    try {
      const result = await (await request('signing/' + action + '/' + encodeURIComponent(id), body)).json();
      if (action === 'whatsapp' && (!result.simulated || !result.link)) throw new Error('הדמיית השליחה לא הושלמה.');
      if (result.link) {
        panel.querySelector('[data-action="revoke"]').hidden = false;
        panel.querySelector('#invite-result').hidden = false;
        panel.querySelector('#invite-link').value = result.link;
        const manual = panel.querySelector('#manual-whatsapp');
        manual.hidden = !result.manualUrl;
        if (result.manualUrl) manual.href = result.manualUrl;
        else manual.removeAttribute('href');
        panel.querySelector('#copy-link').onclick = async () => {
          try { await navigator.clipboard.writeText(result.link); feedback.textContent = 'הקישור הועתק.'; }
          catch { panel.querySelector('#invite-link').select(); feedback.textContent = 'אפשר להעתיק את הקישור משדה הטקסט.'; }
        };
        feedback.textContent = result.simulated
          ? 'הדמיית שליחת וואטסאפ הושלמה. אפשר לפתוח את קישור הבדיקה.'
          : result.manualUrl ? 'ההודעה מוכנה. אפשר לפתוח אותה בוואטסאפ ולשלוח ידנית.'
          : 'קישור החתימה נוצר. קישור קודם בוטל.';
      } else if (action === 'prepare') feedback.textContent = 'ה־PDF המאומת מוכן באחסון הפרטי.';
      else await render();
    } catch (error) {
      feedback.textContent = '';
      failure.textContent = action === 'whatsapp' ? 'הדמיית השליחה נכשלה. ' + error.message : error.message;
    }
    finally { button.disabled = false; }
  };
  panel.querySelectorAll('[data-action]').forEach(button => {
    button.onclick = () => {
      if (button.dataset.action === 'cancel' && !window.confirm('לבטל את החוזה?')) return;
      return run(button, button.dataset.action);
    };
  });
  const form = panel.querySelector('#supplier-sign');
  if (form) {
    const signature = signaturePad(form);
    form.onsubmit = event => { event.preventDefault(); return run(event.submitter, 'supplier', signature()); };
  }
}

async function render() {
  const id = new URLSearchParams(location.search).get('contract');
  if (!id) throw new Error('מזהה החוזה חסר.');
  const contract = await repository.contract(id);
  const archive = contract.recycledAt ? 'recycle' : contract.signedAt ? 'archive' : 'contracts';
  const pdfUrl = '/admin/api/contracts/' + encodeURIComponent(id) + '/pdf';
  app.innerHTML = `<div class="sign-layout"><div class="section-head screen-only">
    <a href="/admin/#${archive}">חזרה לאזור הניהול</a>
    ${contract.kind === 'חתונה' ? '<a class="quiet" href="/admin/api/templates/wedding">הורדת תבנית החתונה המקורית</a>' : ''}
    <a class="quiet" href="${pdfUrl}" target="_blank" rel="noopener">תצוגה מקדימה של החוזה המלא</a>
    ${contract.signedAt ? '' : '<button class="quiet" id="download">הורדת חוזה PDF</button>'}
    <button class="quiet" id="print">הדפסת חוזה</button>
    ${contract.recycleAvailable ? (contract.recycledAt ? restoreButton('contracts', id) : recycleButton('contracts', id)) : ''}
    </div><p class="error screen-only" role="alert"></p>
    <article class="panel section contract">${brand}<h1>פרטי החוזה במערכת</h1>
    ${contract.templateVersion ? `<p class="muted">גרסת תבנית: ${escape(contract.templateVersion)}</p>` : ''}
    ${contract.kind === 'חתונה' ? '<p class="muted">הסעיפים המשפטיים המקוריים מופיעים בקובץ תבנית החתונה.</p>' : ''}
    ${contractDetails(contract)}
    <p class="muted">סטטוס: ${signingLabel(contract)}
    ${contract.customerSignedAt ? ' · חתימת הלקוח: ' + displayDate(contract.customerSignedAt) : ''}
    ${contract.signedAt ? ' · חתימת הספק: ' + displayDate(contract.signedAt) : ''}</p>
    </article>${signingPanel(contract)}</div>`;
  connectSigning(id);
  connectShare(id);
  const recycle = app.querySelector('[data-recycle], [data-restore]');
  if (recycle) recycle.onclick = async () => {
    const restore = Boolean(contract.recycledAt);
    const failure = app.querySelector('.error');
    recycle.disabled = true;
    failure.textContent = '';
    try {
      if (!restore && !await confirmRecycle('contracts', contract)) return;
      const result = await repository.recycle('contracts', id, restore ? 'restore' : 'recycle');
      if (result.status !== 'ok') throw new Error('לא ניתן לעדכן את סל המיחזור.');
      await render();
    } catch (error) {
      failure.textContent = error.message;
    } finally {
      recycle.disabled = false;
    }
  };
  const download = app.querySelector('#download');
  const print = app.querySelector('#print');
  print.onclick = async () => {
    print.disabled = true;
    const container = document.createElement('div');
    container.className = 'print-pages';
    try {
      const pages = await repository.printPages(id);
      const images = pages.map((data, index) => {
        const page = document.createElement('img');
        page.src = 'data:image/png;base64,' + data;
        page.alt = 'עמוד ' + (index + 1);
        container.append(page);
        return page;
      });
      app.append(container);
      await Promise.all(images.map(page => page.decode()));
      window.print();
    } catch (error) {
      app.querySelector('.error').textContent = error.message;
    } finally {
      container.remove();
      print.disabled = false;
    }
  };
  if (download) download.onclick = async () => {
    download.disabled = true;
    try {
      const url = URL.createObjectURL(await repository.downloadPdf(id));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'DJ-TAMANO-' + contract.id + '.pdf';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      app.querySelector('.error').textContent = error.message;
    } finally {
      download.disabled = false;
    }
  };
}

render().catch(error => {
  app.innerHTML = `<section class="login panel"><h1>לא ניתן לטעון את החוזה</h1>
    <p role="alert">${escape(error.message)}</p><a href="/admin/#contracts">לחוזים</a></section>`;
});
