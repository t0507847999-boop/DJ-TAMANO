import { request } from './runtime.mjs';

export const pushSettingsPanel = `<section class="panel section" aria-labelledby="push-heading">
  <h2 id="push-heading">התראות Push</h2>
  <p>קבלו התראה אחת כשהלקוח חותם והחוזה ממתין לחתימתכם. הפעלה במכשיר אחר תחליף את המכשיר שמקבל את ההתראה.</p>
  <button type="button" class="primary" id="enable-signature-push" disabled>הפעלת התראות במכשיר הזה</button>
  <button type="button" class="quiet" id="disable-signature-push" hidden>כיבוי התראות במכשיר הזה</button>
  <p role="status" id="push-state"></p>
</section>`;

function keyBytes(value) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));
}

async function endpointHash(endpoint) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function connectPushSettings(root) {
  const enable = root.querySelector('#enable-signature-push');
  const disable = root.querySelector('#disable-signature-push');
  const state = root.querySelector('#push-state');
  if (!enable) return;
  if (!('Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator)) {
    state.textContent = 'התראות אינן זמינות כאן. באייפון יש להתקין את ה־CRM במסך הבית ולפתוח אותו מהאייקון.';
    return;
  }
  try {
    const settings = await (await request('push')).json();
    if (!settings.available) {
      state.textContent = 'התראות Push עדיין אינן זמינות בשרת.';
      return;
    }
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    const publicKey = keyBytes(settings.publicKey);
    const show = async () => {
      const active = Notification.permission === 'granted' && subscription &&
        await endpointHash(subscription.endpoint) === settings.endpointHash;
      enable.hidden = Boolean(active);
      enable.disabled = false;
      disable.hidden = !active;
      state.textContent = active ? 'התראות פעילות במכשיר הזה.'
        : settings.enrolled ? 'מכשיר אחר מוגדר לקבלת ההתראות.' : 'התראות אינן פעילות.';
    };
    enable.onclick = async () => {
      enable.disabled = true;
      try {
        if (await Notification.requestPermission() !== 'granted') {
          state.textContent = 'יש לאפשר התראות בהגדרות הדפדפן או הטלפון.';
          return;
        }
        const previous = subscription?.options.applicationServerKey;
        const matches = previous && new Uint8Array(previous).length === publicKey.length &&
          new Uint8Array(previous).every((byte, index) => byte === publicKey[index]);
        if (subscription && !matches) {
          await subscription.unsubscribe();
          subscription = null;
        }
        subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
        await request('push', { action: 'enable', subscription: subscription.toJSON() });
        settings.endpointHash = await endpointHash(subscription.endpoint);
        settings.enrolled = true;
        await show();
      } catch {
        state.textContent = 'לא ניתן להפעיל התראות במכשיר הזה. נסו שוב מתוך האפליקציה המותקנת.';
      } finally { enable.disabled = false; }
    };
    disable.onclick = async () => {
      disable.disabled = true;
      try {
        await request('push', { action: 'disable', endpoint: subscription.endpoint });
        await subscription.unsubscribe();
        subscription = null;
        settings.endpointHash = null;
        settings.enrolled = false;
        await show();
      } catch {
        state.textContent = 'לא ניתן לעדכן את הגדרת ההתראות. נסו שוב.';
      } finally { disable.disabled = false; }
    };
    await show();
  } catch {
    state.textContent = 'לא ניתן לטעון את הגדרות ההתראות.';
  }
}
