import {timeline,stageTime,esc,songText,delay} from './music-model.mjs';
export async function startLive(root,event,plan,locked,save,close,offline=false){
  const active=()=>timeline(plan,event.start);
  const live=plan.live;
  const initial=active();
  if(!initial.length)throw Error('אין שלבים פעילים');
  if(!initial.some(s=>s.id===live.id)){live.id=initial[0].id;live.since=Date.now()}
  let wake,disposed=false,clock,dirty=false,sequence=0;
  const sync=()=>root.querySelector('[data-sync]');
  let offlineStatus='';
  const report=()=>{if(sync())sync().textContent=offline?offlineStatus||'עותק מקומי · ללא סנכרון':!navigator.onLine?'אין חיבור · השינויים בהמתנה':dirty?'ממתין לסנכרון':'מסונכרן'};
  async function persist(changed=true){
    const at=++sequence;dirty=true;report();
    try{
      const result=await save(changed);
      if(offline)offlineStatus=result;
      if(at===sequence)dirty=false;
      report();
    }catch(e){if(sync())sync().textContent='לא נשמר · '+e.message}
  }
  async function lock(){
    if(!disposed&&document.visibilityState==='visible'&&!wake){
      try{wake=await navigator.wakeLock?.request('screen');wake?.addEventListener('release',()=>wake=null)}catch{}
    }
  }
  function tick(){
    const now=Date.now(),elapsed=Math.max(0,Math.floor((now-live.since)/1000));
    if(!root.isConnected)return;
    root.querySelector('time').textContent=new Date(now).toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    root.querySelector('[data-elapsed]').textContent=Math.floor(elapsed/60)+':'+String(elapsed%60).padStart(2,'0');
  }
  function draw(){
    const stages=active(),index=stages.findIndex(s=>s.id===live.id),s=stages[index],next=stages[index+1];
    root.innerHTML=`<div class="mlive" dir="rtl">
      <div class="mbar"><strong>${esc(event.names)}</strong><time dir="ltr"></time><span data-sync role="status"></span>
      <button data-act="retry">סנכרון</button><button data-act="full">מסך מלא</button><button data-act="close">יציאה</button></div>
      <p>${index+1} / ${stages.length}${stageTime(s)?' · '+esc(stageTime(s)):''} · עברו <bdi data-elapsed></bdi></p>
      <h1>${esc(s.name)} ${live.done[s.id]==='done'?'✓':live.done[s.id]?'דולג':''}</h1>
      ${s.songs.map(songText).filter(Boolean).map(t=>'<h2>'+esc(t)+'</h2>').join('')}
      <p>${esc([...s.styles,s.custom,s.notes].filter(Boolean).join(' · '))}</p>
      <p>הבא · ${esc(next?.name||'סוף האירוע')} — ${esc(next?.songs.map(songText).filter(Boolean).join(' / '))}</p>
      <div class="mbar"><button data-act="prev" ${index?'':'disabled'}>השלב הקודם</button>
      <button data-act="next" ${next?'':'disabled'}>השלב הבא</button>
      <button class="primary" data-act="done">הושלם ✓</button><button data-act="skip">דילוג</button>
      <button data-act="undo">החזרת השלב</button>
      ${locked?'': '<button data-act="delay">עיכוב בדקות</button>'}</div>
      <details><summary>כל השלבים והנחיות DJ</summary>${stages.map((item,i)=>`<button data-act="jump" data-i="${i}">${esc(item.name)} ${live.done[item.id]==='done'?'✓':live.done[item.id]?'↷':''}</button>`).join('')}
      <p>חובה · ${esc(plan.prefs.must)}</p><p>אסור · ${esc(plan.prefs.avoid)}</p><p>${esc(plan.prefs.private)}</p></details>
      <button data-act="finish">סיום האירוע</button></div>`;
    report();tick();
    root.onclick=async e=>{
      const btn=e.target.closest('[data-act]');if(!btn)return;
      const op=btn.dataset.act;
      if(op==='full'){
        if(document.fullscreenElement)await document.exitFullscreen();
        else if(root.requestFullscreen)await root.requestFullscreen().catch(()=>{});
        return;
      }
      if(op==='retry')return persist(false);
      if(op==='close'){if(dirty)await persist();if(dirty&&!confirm('יש שינויים שלא סונכרנו. לצאת?'))return;dispose();return close()}
      if(op==='finish'){if(!confirm('לסיים את האירוע?'))return;live.finished=true;await persist();if(!dirty){dispose();close()}return}
      if(op==='delay'){
        const minutes=Number(prompt('בכמה דקות לדחות את השלב הנוכחי והבאים?','10'));
        if(locked||!Number.isInteger(minutes)||minutes<=0||minutes>=1440)return;
        delay(plan,event.start,s.id,minutes);
      }else{
        if(op==='undo')delete live.done[s.id];
        if(op==='skip'||op==='done')live.done[s.id]=op;
        const target=op==='jump'?stages[+btn.dataset.i]:op==='prev'?stages[index-1]:op==='undo'?s:next;
        if(target){live.id=target.id;live.since=Date.now()}
      }
      draw();await persist();
    };
  }
  const online=()=>dirty||offline?persist(false):report();
  const disconnected=()=>{offlineStatus='';report()};
  const resumeSync=()=>{if(!document.hidden&&offline&&navigator.onLine)online()};
  function dispose(){
    if(document.fullscreenElement===root)void document.exitFullscreen().catch(()=>{});
    disposed=true;clearInterval(clock);wake?.release().catch(()=>{});
    document.removeEventListener('visibilitychange',lock);
    window.removeEventListener('online',online);window.removeEventListener('offline',disconnected);document.removeEventListener('visibilitychange',resumeSync);
    root.onclick=null;
  }
  dispose.pending=()=>dirty;
  dispose.applyRemote=(content,isLocked)=>{
    if(disposed||dirty||!content.stages.some(s=>s.enabled))return false;
    const copy=structuredClone(content);
    Object.assign(live,copy.live);
    Object.assign(plan,copy,{live});
    locked=isLocked;
    if(!active().some(s=>s.id===live.id))live.id=active()[0].id;
    draw();return true;
  };
  if(!offline)live.finished=false;
  draw();clock=setInterval(tick,1000);
  document.addEventListener('visibilitychange',lock);
  window.addEventListener('online',online);window.addEventListener('offline',disconnected);document.addEventListener('visibilitychange',resumeSync);
  void lock();if(offline||plan.status!==7)void persist(false);
  return dispose;
}

const bytes=new TextEncoder();
async function derive(pin,salt){
  const material=await crypto.subtle.importKey('raw',bytes.encode(pin),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function offlineFile(record,pin){
  if(pin.length<10)throw Error('נדרשת סיסמה בת 10 תווים לפחות.');
  if(!navigator.serviceWorker?.controller)throw Error('המתינו להפעלת מצב אופליין ורעננו את העמוד.');
  const cache=await caches.open('music-shell-v2');
  await cache.addAll(['music-offline.html','music-offline.mjs','music-live.mjs','music-model.mjs','music.css','admin.css'].map(name=>new Request(new URL(name,location.href),{cache:'no-store'})));
  const salt=crypto.getRandomValues(new Uint8Array(16)),key=await derive(pin,salt);
  await encryptLocal(record,key,salt);
}
async function encryptLocal(record,key,salt){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,bytes.encode(JSON.stringify(record)));
  localStorage.setItem('music-encrypted',JSON.stringify({salt:[...salt],iv:[...iv],data:[...new Uint8Array(data)]}));
}
export async function openLocal(root,pin){
  const stored=JSON.parse(localStorage.getItem('music-encrypted'));
  const salt=new Uint8Array(stored.salt),key=await derive(pin,salt);
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(stored.iv)},key,new Uint8Array(stored.data));
  const record=JSON.parse(new TextDecoder().decode(data));
  let queue=Promise.resolve();
  const save=changed=>{
    const snapshot=structuredClone(record.content);
    const task=queue.then(async()=>{
      const write=()=>encryptLocal({...record,content:snapshot},key,salt);
      if(changed)record.pending=true;
      await write();
      if(!record.id||!record.version)return 'עותק מקומי ישן · ללא סנכרון';
      if(!navigator.onLine)return 'נשמר במכשיר · ללא חיבור';
      if(!record.pending)return 'עותק מוצפן · אין שינויים לשליחה';
      try{
        const response=await fetch('/admin/api/music',{method:'POST',cache:'no-store',
          headers:{'Content-Type':'application/json'},body:JSON.stringify({
            action:'live',id:record.id,version:record.version,live:snapshot.live,
            stages:record.locked?undefined:snapshot.stages
          })});
        if(response.status===409)return 'יש גרסה אחרת בשרת. ההתקדמות נשמרה במכשיר בלבד';
        if(response.status===401)return 'נדרשת התחברות ל־CRM לפני סנכרון';
        if(!response.ok)return 'נשמר במכשיר · נסו לסנכרן שוב';
        record.version=(await response.json()).version;
        record.pending=false;
      }catch{return 'נשמר במכשיר · ממתין לחיבור'}
      await write();
      return 'ההתקדמות סונכרנה';
    });
    queue=task.catch(()=>{});
    return task;
  };
  return startLive(root,record.event,record.content,record.locked,save,()=>location.reload(),true);
}