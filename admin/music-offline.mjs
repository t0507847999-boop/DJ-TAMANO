import {openLocal} from './music-live.mjs';
const root=document.querySelector('main');
root.innerHTML='<h1>DJ TAMANO · עותק מקומי</h1><form><label>סיסמת הלו״ז<input type="password" required></label><button class="primary">פתיחה</button><button type="button">מחיקת העותק המקומי</button><p role="alert"></p></form>';
root.querySelector('form').onsubmit=async e=>{
  e.preventDefault();
  try{await openLocal(root,root.querySelector('input').value)}
  catch{root.querySelector('[role=alert]').textContent='אין עותק זמין או שהסיסמה שגויה.'}
};
root.querySelector('[type=button]').onclick=()=>{if(confirm('למחוק מהמכשיר?'))localStorage.removeItem('music-encrypted')};