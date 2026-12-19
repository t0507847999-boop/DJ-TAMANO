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
  const sw=navigator.serviceWorker;
  const controlled=!!sw.controller;
  sw.register('/admin/sw.mjs',{scope:'/admin/',updateViaCache:'none'}).then(registration=>{
    let last=Date.now();
    const update=()=>{
      if(document.hidden||!navigator.onLine||Date.now()-last<60000)return;
      last=Date.now();
      registration.update().catch(()=>{});
    };
    document.addEventListener('visibilitychange',update);
    window.addEventListener('online',update);
    window.addEventListener('pageshow',update);
  }).catch(()=>{});
  // Do not interrupt editing, signing, or a running Live session.
  sw.addEventListener('controllerchange',()=>{
    if(!controlled||!location.hash.startsWith('#music')||document.querySelector('[data-music-update]'))return;
    const button=document.createElement('button');
    button.dataset.musicUpdate='';
    button.className='quiet';
    button.textContent='גרסה חדשה זמינה · רענון לאחר שמירה';
    button.onclick=()=>location.reload();
    document.querySelector('#music')?.prepend(button);
  });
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
