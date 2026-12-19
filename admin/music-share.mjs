import {esc,timing,songText,validLink} from './music-model.mjs';
const token=location.hash.slice(1),root=document.querySelector('main');
async function call(body={}){
  const response=await fetch('/admin/api/music-public',{method:'POST',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,token})});
  if(!response.ok)throw Error((await response.json()).message||'הקישור אינו זמין');
  return response.json();
}
try{
  const {event,stages,accepts}=await call();
  root.innerHTML=`<img width="180" src="logo-mark.webp" alt="DJ TAMANO"><h1>${esc(event.names)}</h1>
  <p>${[event.kind,event.date,event.venue,event.start].map(esc).join(' · ')}</p><h2>לו״ז מוזיקלי · זמנים משוערים</h2>
  ${stages.map((s,i)=>`<section class="panel"><small>${i+1} · <bdi>${esc(timing(s))}</bdi> ${s.minutes!==''?s.minutes+' דקות':''}</small><h2>${esc(s.name)} ${s.pending?'· טרם נקבע':''}</h2>
    ${s.songs.map(t=>`<p>${esc(songText(t))} ${t.url&&validLink(t.url)?'<a target="_blank" rel="noopener noreferrer" href="'+esc(t.url)+'">פתיחת השיר</a>':''}</p>`).join('')}
    <p>${esc([s.dance,...s.styles,s.custom,s.notes].filter(Boolean).join(' · '))}</p></section>`).join('')}
    ${accepts?`<form class="panel"><h2>הצעת שיר או בקשה מיוחדת</h2><label>שלב<select name="stage"><option value="">כללי</option>${stages.map(s=>'<option value="'+s.id+'">'+esc(s.name)+'</option>').join('')}</select></label>
    <label>שם השיר, קישור או בקשה<textarea name="message" required maxlength="2000"></textarea></label>
    <button class="primary">שליחה לאישור</button><p role="status"></p></form>`:''}`;
  if(accepts)root.querySelector('form').onsubmit=async e=>{
    e.preventDefault();const form=e.target,btn=form.querySelector('button'),msg=form.querySelector('p');
    btn.disabled=true;
    try{await call(Object.fromEntries(new FormData(form)));form.reset();msg.textContent='תודה! הבקשה ממתינה לאישור.'}
    catch(err){msg.textContent=err.message}finally{btn.disabled=false}
  };
}catch(e){root.textContent=e.message}