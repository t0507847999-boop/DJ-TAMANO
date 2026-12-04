const installed = () => navigator.standalone ||
  ['standalone', 'fullscreen'].some(mode => matchMedia('(display-mode: ' + mode + ')').matches);
let prompt;

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  prompt = event;
});
window.addEventListener('appinstalled', () => {
  prompt = undefined;
  document.querySelectorAll('[data-install]').forEach(button => { button.hidden = true; });
});

if (isSecureContext && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/admin/sw.mjs', { scope: '/admin/', updateViaCache: 'none' }).catch(() => {});
}

export function connectInstall(root = document) {
  const button = root.querySelector('[data-install]');
  const help = root.querySelector('[data-install-help]');
  if (!button || !help) return;
  button.hidden = Boolean(installed());
  button.onclick = async () => {
    if (prompt) {
      const available = prompt;
      prompt = undefined;
      const choice = await available.prompt().catch(() => null);
      if (choice?.outcome === 'accepted' || installed()) {
        button.hidden = true;
        return;
      }
    }
    help.hidden = !help.hidden;
    button.setAttribute('aria-expanded', String(!help.hidden));
  };
}

export const installHelp = `<p class="install-help" data-install-help hidden>
  באייפון פתחו ב־Safari, בחרו ״שיתוף״ ואז ״הוספה למסך הבית״.
  באנדרואיד או במחשב בחרו ״התקנת אפליקציה״ בתפריט הדפדפן.</p>`;
