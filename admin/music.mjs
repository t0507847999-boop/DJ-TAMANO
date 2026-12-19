import {request} from './runtime.mjs';
import {esc as h,pdfGroups,stage,song,preferences,presets,styles,statuses,danceTypes,names,entrances,build,timeline,timing,valid, fresh} from './music-model.mjs';
import {startLive,offlineFile} from './music-live.mjs';

let release;
export async function leaveMusic(){const previous=release;release=null;return previous?.()}
const api=async data=>(await request('music',data)).json();
const button=(op,label,primary=false)=>`<button type="button" class="${primary?'primary':'quiet'}" data-op="${op}">${label}</button>`;
const options=(list,value)=>list.map((s,i)=>{const [id,label]=Array.isArray(s)?s:[s,s];return `<option value="${h(id)}" ${String(id)===String(value)?'selected':''}>${h(label)}</option>`}).join('');
const select=(k,label,list,v)=>`<label>${label}<select name="${k}">${options(list,v)}</select></label>`;
const input=(k,label,v='',type='text',extra='')=>`<label>${label}<input name="${k}" type="${type}" value="${h(v)}" ${extra}></label>`;
const check=(k,label,on)=>`<label class="mcheck"><input type="checkbox" name="${k}" ${on?'checked':''}>${h(label)}</label>`;
const area=(k,label,v='')=>`<label>${label}<textarea name="${k}" rows="2" maxlength="12000">${h(v)}</textarea></label>`;
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date());
const state=p=>p?.inbox?.length?4:p?.content.status||0;
const badge=p=>`<span class="mbadge">${statuses[state(p)]}</span>`;
const meta=e=>[e.kind,e.date,e.venue,e.start,e.end].filter(Boolean).map(h).join(' · ');
const browserLink=(e,action,label)=>`<a class="quiet" href="#music/${e}/${action}">${label}</a>`;
export const musicCard=id=>`<div class="mcard" data-music-card="${id}">${browserLink(id,'edit','♫ לו״ז מוזיקלי')} ${browserLink(id,'pdf','ייצוא ל־PDF')}</div>`;
const choices=arr=>arr.map((s,i)=>[i,s]);
const pendingError='השמירה לא הושלמה. נסו שוב לפני היציאה.';
function download(blob,name){
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export async function mountMusic(app,page,id,data){
  const host=app.querySelector('.workspace');
  let db;
  try{db=await api()}catch(e){
    if(page==='music')host.querySelector('#music').textContent=e.message;
    return;
  }
  if(!host.isConnected)return;
  const events=data.events.map(e=>({...e,names:data.customers.find(c=>c.id===e.customerId)?.names||'—'})).sort((a,b)=>a.date.localeCompare(b.date));
  const active=db.plans.filter(p=>!p.recycled_at);
  const lookup=key=>active.find(p=>p.event_id===key);
  const templates=active.filter(p=>p.template_name);
  const eventName=e=>e.names+' · '+e.kind+' · '+e.date;
  const due=e=>{const days=(Date.parse(e.date)-Date.parse(today()))/86400000,p=lookup(e.id);
    return days>=0&&days<=db.days&&e.status!=='בוטל'&&(state(p)<6||state(p)===6&&p.content.stages.some(s=>s.enabled&&s.pending))};
  for(const el of host.querySelectorAll('[data-music-card]'))el.insertAdjacentHTML('afterbegin',badge(lookup(el.dataset.musicCard)));
  if(page==='dashboard'){
    const alerts=events.filter(e=>due(e)||lookup(e.id)?.inbox.length);
    if(alerts.length)host.querySelector('.page-head').insertAdjacentHTML('afterend',`<aside class="music panel"><h2>לו״ז מוזיקלי</h2>${alerts.map(e=>`<p><a href="#music/${e.id}">${h(eventName(e))}</a> · ${lookup(e.id)?.inbox.length?'בקשות לאישור':'נדרשת השלמה'}</p>`).join('')}</aside>`);
    return;
  }
  if(page==='recycle'){
    const trash=db.plans.filter(p=>p.recycled_at);
    if(!trash.length)return;
    const panel=document.createElement('section');panel.className='music panel section';
    panel.innerHTML='<h2>לוחות זמנים מוזיקליים</h2>'+trash.map(p=>`<p>${h(p.template_name||events.find(e=>e.id===p.event_id)?.names||'אירוע בסל')} · ${h(p.recycled_at.slice(0,10))} ${button(p.id,'שחזור')}</p>`).join('');
    host.append(panel);panel.onclick=async e=>{const row=trash.find(p=>p.id===e.target.dataset.op);if(!row)return;
      try{await api({action:'restore',id:row.id,version:row.version});location.reload()}catch(error){alert(error.message)}};
    return;
  }
  if(page!=='music')return;
  const root=host.querySelector('#music'),event=events.find(e=>e.id===id);
  const activeHash=location.hash;
  let row=lookup(id),plan=structuredClone(row?.content),undo=[],timer,dirty=false,queue=Promise.resolve(),liveEnd,preview;
  const action=location.hash.split('/')[2]||'edit';
  const note=txt=>{const el=root.querySelector('[data-save]');if(el)el.textContent=txt};
  const fail=err=>{host.querySelector('#mutation-error').textContent=err.message;note(err.message)};
  const setRow=r=>{row={inbox:row?.inbox||[],files:row?.files||[],...r}};
  const enqueue=fn=>{const task=queue.then(fn);queue=task.catch(()=>{});return task};
  function flush(){
    clearTimeout(timer);
    return enqueue(async()=>{
      if(!dirty)return;
      if(!valid(plan))throw Error('בדקו את פרטי השלבים והשעות בלו״ז.');
      const snapshot=structuredClone(plan);
      note('שומר…');
      const saved=await api({id:row.id,version:row.version,action:'save',content:snapshot});
      setRow(saved);dirty=JSON.stringify(snapshot)!==JSON.stringify(plan);
      note(dirty?'שינויים בשמירה':'נשמר ✓');
    });
  }
  const unload=e=>{if(dirty){e.preventDefault();e.returnValue=''}};
  const retry=()=>{if(dirty)flush().catch(fail)};
  window.addEventListener('beforeunload',unload);window.addEventListener('online',retry);
  release=async function cleanup(){
    clearTimeout(timer);liveEnd?.();
    try{await flush()}catch(err){
      if(!confirm(err.message+' '+pendingError+' לוותר על השינויים?')){history.replaceState(null,'',activeHash);release=cleanup;return false}
    }
    window.removeEventListener('beforeunload',unload);window.removeEventListener('online',retry);
    if(preview)URL.revokeObjectURL(preview);
  };
  function remember(){undo.push(structuredClone(plan));if(undo.length>35)undo.shift()}
  function change(){
    dirty=true;note('ממתין לשמירה…');clearTimeout(timer);
    timer=setTimeout(()=>flush().catch(fail),650);
  }
  const mutate=async(op,extra={})=>{
    await flush();
    const saved=await api({action:op,id:row.id,version:row.version,...extra});
    setRow(saved);plan=structuredClone(row.content);
    return saved;
  };
  function board(){
    root.innerHTML=`<section class="panel mfilters">
    ${input('q','חיפוש לקוח, אירוע או תאריך','','search')}
    ${select('kind','סוג אירוע',['',...new Set(events.map(e=>e.kind))])}
    ${select('state','סטטוס',[['','הכול'],...choices(statuses)])}
    ${input('date','תאריך','','date')}</section>
    <div class="mbar"><h2>אירועים ולוחות זמנים</h2>${button('new','＋ לו״ז חדש',true)}</div>
    <div class="mlist"></div>
    <details class="panel"><summary>תזכורות ותבניות אישיות</summary>
      ${input('days','ימים לפני האירוע',db.days,'number','min="0" max="365"')}${button('days','שמירת תזכורת')}
      ${templates.map(p=>'<p>'+h(p.template_name)+' '+button('template:'+p.id,'העברה לסל')+'</p>').join('')}
    </details>`;
    function filter(){
      const value=k=>root.querySelector('[name="'+k+'"]').value;
      const matches=events.filter(e=>(!value('kind')||value('kind')===e.kind)&&(!value('date')||value('date')===e.date)&&
        (value('state')===''||+value('state')===state(lookup(e.id)))&&
        (eventName(e)+' '+e.date.split('-').reverse().join('/')).toLowerCase().includes(value('q').trim().toLowerCase()));
      root.querySelector('.mlist').innerHTML=matches.map(e=>{
        const p=lookup(e.id);
        return `<article class="panel mrow" data-event="${e.id}"><div>${badge(p)} ${due(e)?'<small>נדרשת השלמה</small>':''}
          <h2>${h(e.names)}</h2>${meta(e)}${p?'<small>עודכן '+new Date(p.updated_at).toLocaleString('he-IL')+'</small>':''}</div>
          <div class="mbar">${browserLink(e.id,'edit',p?'עריכה':'יצירה')}
          ${p?browserLink(e.id,'pdf','PDF')+browserLink(e.id,'share','שיתוף')+browserLink(e.id,'live','Live')+button('duplicate','שכפול')+button('trash','לסל'):''}</div></article>`;
      }).join('')||'<p>אין אירועים מתאימים. <a href="#events">לכרטיסי האירועים</a></p>';
    }
    root.oninput=filter;filter();
  }
  function picker(source){
    const available=events.filter(e=>!lookup(e.id));
    root.oninput=null;
    root.innerHTML=`<a href="#music">חזרה</a><section class="panel"><h2>${source?'שכפול לאירוע אחר':'בחירת אירוע'}</h2>
      ${available.length?select('target','אירוע',available.map(e=>[e.id,eventName(e)]))+button('pick','המשך',true):'אין אירועים ללא לו״ז. ניתן לשחזר או לערוך לו״ז קיים.'}</section>`;
    root.querySelector('[data-op=pick]')?.addEventListener('click',async e=>{
      e.target.disabled=true;
      const target=root.querySelector('[name=target]').value;
      try{
        if(source)await create(target,fresh(source.content.stages.map(s=>({...s,id:crypto.randomUUID()}))));
        location.hash='music/'+target;
      }catch(err){fail(err);e.target.disabled=false}
    });
  }
  async function create(target,content,template){
    return api({action:'create',id:crypto.randomUUID(),event:target,content,template});
  }
  const head=()=>`<a href="#music">כל לוחות הזמנים ←</a><div class="mbar"><div><h2>${h(event.names)}</h2>${meta(event)}</div>
    ${badge(row)}<strong data-save role="status"></strong></div>`;
  let readStages;
  const fieldsFor=name=>{
    const style=name.startsWith('סבב ריקודים')||['קבלת פנים','אפטר פארטי','הפסקת אוכל'].includes(name);
    const track=!style&&!['קידושין','ברכות ונאומים','הקרנת סרטון','הופעת אמן','חופה – כניסות'].includes(name);
    return {style,track};
  };
  function wizard(){
    const base=event.kind==='אירוע חברה'?'אירוע עסקי':Object.hasOwn(presets,event.kind)?event.kind:'תבנית ריקה';
    root.innerHTML=head()+`<form class="panel mwizard"><h2>01 · בחירת תבנית</h2>
      ${select('preset','סוג התוכנית',[...Object.keys(presets),...templates.map(p=>[p.id,'אישי · '+p.template_name])],base)}
      <div data-config></div><div class="mbar">${button('build','יצירת לו״ז ועריכת שירים',true)}</div></form>`;
    const config=root.querySelector('[data-config]');
    function setup(k){
      const selected=presets[k];
      if(!selected){config.textContent='השלבים והשירים יועתקו מהתבנית. ניתן לשנות הכול לפני השיתוף.';return}
      const wedding=k==='חתונה';
      const order=names.map((_,i)=>i).slice(0,21);
      if(wedding){order.splice(1,0,21);order.splice(order.indexOf(12),0,22,23)}
      const labels=wedding?{2:'כניסת חתן + הורים',3:'כניסת כלה + הורים',5:'קידושין',7:'כניסה ראשונה לאולם',8:'שיר סלואו'}:{};
      config.innerHTML=`<h2>02 · שלבי האירוע</h2><div class="msteps"></div>
      ${input('custom','שלב מותאם אישית')}
      <h2>03 · התאמות לבחירה</h2><div class="mfields">
      ${select('entry','כניסה לחופה',[['','לפי השלבים שסומנו'],...choices(entrances.map(a=>a[0]))])}
      ${check('parents','הורים בנפרד')}${check('children','ילדים ושושבינים')}
      ${select('slow','סלואו',[['','לפי הסימון'],['yes','מתקיים'],['no','ללא סלואו'],['maybe','טרם הוחלט']])}
      ${select('position','מיקום הסלואו לפני',[...choices(names.slice(0,21)),['last','סוף האירוע']],10)}
      ${input('special','מספר ריקודים מיוחדים','','number','min="0" max="100"')}
      ${input('rounds','מספר סבבי ריקודים','','number','min="0" max="100"')}
      ${select('mode','סוג הריקודים בכל הסבבים',danceTypes,k==='חתונה דתית'?danceTypes[2]:'')}
      </div><p>בחירה מפורשת מחליפה את הסימון למעלה. שדות השירים והשעות הם לבחירה.</p>
`;
      const list=config.querySelector('.msteps');
      const cards=new Map();
      const initial=build({preset:k,eventStart:event.start,chosen:order,entry:'',slow:'',position:10,rounds:'',mode:''});
      function card(s,key,on){
        const el=document.createElement('div');
        el.className='mstep';
        const {style,track}=fieldsFor(s.name);
        const field=(name,label,type='text',extra='')=>input(key+'-'+name,label,s[name]??'',type,extra);
        el.innerHTML=check(key,s.name,on)+`<div class="mfold" id="fields-${key}"><div>
          <fieldset class="mfields" aria-label="${h(s.name)}">
          ${input(key+'-start','שעה',s.start||(s.name===names[0]?event.start:''),'time','dir="ltr"')}
          ${style?field('custom','סגנונות מוזיקליים'):''}
          ${track?field('title','שם השיר')+field('artist','שם האמן'):''}
          ${area(key+'-notes','הערות',s.notes)}
          </fieldset></div></div>`;
        const box=el.querySelector('input'),fold=el.querySelector('.mfold');
        box.setAttribute('aria-controls',fold.id);
        function sync(){
          fold.inert=!box.checked;
          fold.querySelector('fieldset').disabled=!box.checked||el.hidden;
          el.classList.toggle('open',box.checked);
        }
        box.onchange=sync;
        sync();
        const item={el,box,sync,key};
        cards.set(s.name,item);
        list.append(el);
        return item;
      }
      for(const i of order){
        const name=labels[i]||names[i];
        card(initial.stages.find(s=>s.name===name)||stage(name),'s'+i,selected.includes(i));
      }
      const baseCards=[...cards.values()];
      function configure(change){
        const b=Object.fromEntries(new FormData(root.querySelector('form')));
        if(Number(b.rounds)>100||Number(b.special)>100)return;
        const chosen=order.filter((i,j)=>baseCards[j].box.checked);
        const draft=build({...b,eventStart:event.start,chosen,custom:''});
        const active=new Set(draft.stages.map(s=>s.name));
        for(const [name,c] of cards){
          const i=Number(c.key.slice(1));
          const overridden=c.key.startsWith('x')||b.entry!==''&&[1,2,3,4].includes(i)||
            b.rounds!==''&&[10,12,13].includes(i)||b.slow!==''&&i===8;
          if(active.has(name)&&(
            change==='entry'&&[1,2,3,4].includes(i)||
            change==='parents'&&i===1||
            change==='slow'&&i===8||
            change==='rounds'&&[10,12,13].includes(i)))c.box.checked=true;
          c.el.hidden=overridden&&!active.has(name);
          c.sync();
        }
        for(const [index,s] of draft.stages.entries()){
          if(cards.has(s.name))continue;
          const c=card(s,'x'+cards.size,true);
          const next=draft.stages.slice(index+1).find(n=>cards.has(n.name));
          if(next)list.insertBefore(c.el,cards.get(next.name).el);
        }
      }
      config.onchange=e=>{
        const name=e.target.name;
        if(/^(s[0-9]+|entry|parents|children|rounds|mode|slow|special|position)$/.test(name))configure(name);
      };
      readStages=(data,b)=>{
        data.stages=data.stages.filter((s,i)=>{
          if(b.custom?.trim()&&i===data.stages.length-1)return true;
          const c=cards.get(s.name);
          if(!c)return true;
          if(!c.box.checked)return false;
          for(const name of ['start','custom','notes','title','artist']){
            const v=b[c.key+'-'+name];
            if(v===undefined)continue;
            if(['title','artist'].includes(name))s.songs[0][name]=v;
            else s[name]=v;
          }
          return true;
        });
      };
      configure();

    }
    setup(base);root.querySelector('[name=preset]').onchange=e=>setup(e.target.value);
  }
  function stageHtml(s,i,t){
    const {track,style}=fieldsFor(s.name);
    const hasSong=s.songs.some(t=>t.title||t.artist);
    return `<details class="panel mstage${s.enabled?'':' inactive'}" data-stage="${i}">
      <summary><span class="mhandle" draggable="true" title="גרירה לשינוי סדר">⠿</span>
      <small>${String(i+1).padStart(2,'0')}</small> <strong>${h(s.name)}</strong>
      <bdi data-time>${s.enabled?h(t&&timing(t)):'מוסתר'}</bdi> </summary>
      <div class="mbar">${check('enabled','שלב פעיל',s.enabled)}
      ${button('up','העלאה ↑')}${button('down','הורדה ↓')}${button('copy','שכפול')}${button('remove','מחיקה')}</div>
      <div class="mfields">${input('name','שם השלב',s.name)}
      ${input('start','שעה',t?.start||s.start,'time','dir="ltr"')}</div>
      ${track||hasSong?`${s.songs.map((t,j)=>`<fieldset data-song="${j}" class="mfields">
      ${input('title','שם השיר',t.title)}${input('artist','שם האמן',t.artist)}
      ${s.songs.length>1?button('removeSong','הסרת שיר'):''}</fieldset>`).join('')}
      ${button('song','＋ הוספת שיר')}`:''}
      ${style||s.styles.length||s.custom?`<details><summary>סגנונות מוזיקליים</summary>
      <div class="mchecks">${styles.map((n,j)=>check('genre'+j,n,s.styles.includes(n))).join('')}</div>
      ${input('custom','סגנון נוסף',s.custom)}</details>`:''}
      ${area('notes','הערות והנחיות מיוחדות',s.notes)}
    </details>`;
  }
  function edit(open=-1){
    root.oninput=null;
    const times=new Map(timeline(plan,event.start).map(t=>[t.id,t]));
    root.innerHTML=head()+`<div class="mbar mtools">${button('live','▶ מצב Live',true)}
      ${button('pdf','ייצוא ל־PDF')}${button('share','שיתוף')}${button('lock',row.locked?'פתיחת נעילה':'אישור ונעילה')}
      ${button('offline','שמירה ללא אינטרנט')}${button('template','שמירה כתבנית')}${button('duplicate','שכפול')}</div>
      <div data-output></div>
      ${row.inbox.map(x=>`<article class="panel" data-request="${x.id}"><strong>בקשה לאישור · ${h(plan.stages.find(s=>s.id===x.stage_id)?.name||'כללי')}</strong>
        <p>${h(x.message)}</p>${row.locked?'נדרשת פתיחת נעילה':button('approve','אישור',true)+button('reject','דחייה')}</article>`).join('')}
      <fieldset class="mplan" ${row.locked?'disabled':''}><div class="mbar">
      ${select('status','סטטוס',choices(statuses).slice(1),plan.status)}
      ${button('undo','ביטול שינוי')}${button('save','שמירה')}</div>
      <details class="panel"><summary>העדפות מוזיקליות והערות פנימיות</summary><div class="mfields">
      ${Object.entries(preferences).map(([k,label])=>area('pref-'+k,label,plan.prefs[k])).join('')}</div></details>
      <div class="mstages">${plan.stages.map((s,i)=>stageHtml(s,i,times.get(s.id))).join('')}</div>
      <div class="mbar">${select('stageType','שלב להוספה',[['','מותאם אישית'],...names])}${button('add','＋ הוספת שלב',true)}</div>
      </fieldset>
      <section class="panel"><h3>היסטוריית מסמכים</h3>${row.files.map(f=>`<p>${h(f.filename)} · גרסה ${f.version} · ${new Date(f.created_at).toLocaleString('he-IL')} ${button('file:'+f.id,'הורדה')}</p>`).join('')||'אין עדיין מסמכים שמורים'}</section>`;
    const group=root.querySelector('[data-stage="'+open+'"]');
    if(group)group.open=true;
    const editor=root.querySelector('.mplan');
    editor.oninput=e=>{
      const el=e.target,k=el.name;
      if(!k||k==='stageType'||row.locked)return;
      remember();
      const val=el.type==='checkbox'?el.checked:el.type==='number'&&el.value!==''?Number(el.value):el.value;
      if(k==='status')plan.status=Number(val);
      else if(k.startsWith('pref-'))plan.prefs[k.slice(5)]=val;
      else{
        const box=el.closest('[data-stage]'),s=plan.stages[box.dataset.stage],track=el.closest('[data-song]');
        if(track)s.songs[track.dataset.song][k]=val;
        else if(k.startsWith('genre'))s.styles=styles.filter((_,j)=>box.querySelector('[name=genre'+j+']').checked);
        else s[k]=val;
        if(k==='start')s.explicitTime=true;
        if(k==='enabled')box.classList.toggle('inactive',!val);
        if(k==='name')box.querySelector('summary strong').textContent=val;
      }
      const updated=new Map(timeline(plan,event.start).map(t=>[t.id,timing(t)]));
      editor.querySelectorAll('[data-stage]').forEach((box,i)=>{
        const time=updated.get(plan.stages[i].id);
        box.querySelector('[data-time]').textContent=time??'מוסתר';
        const input=box.querySelector('[name=start]');
        if(input!==el&&time!==undefined)input.value=time;
      });
      change();
    };
    editor.ondragstart=e=>{if(e.target.matches('.mhandle'))e.dataTransfer.setData('text/plain',e.target.closest('[data-stage]').dataset.stage)};
    editor.ondragover=e=>{if(!row.locked&&e.target.closest('[data-stage]'))e.preventDefault()};
    editor.ondrop=e=>{
      const target=e.target.closest('[data-stage]'),from=e.dataTransfer.getData('text/plain');
      if(!target||!/^\d+$/.test(from)||!plan.stages[from]||row.locked)return;
      e.preventDefault();move(+from,+target.dataset.stage);
    };
  }
  function move(i,j){
    if(row.locked||!plan.stages[j]||!plan.stages[i])return;
    remember();plan.stages.splice(j,0,...plan.stages.splice(i,1));edit(j);change();
  }
  const output=()=>root.querySelector('[data-output]');
  function sharing(){
    output().innerHTML=`<section class="panel"><h2>קישור אישי ללקוח</h2>
      <p>יצירת קישור חדש מבטלת את הקודם. העתיקו את הקישור לאחר יצירתו.</p>
      ${row.locked?'הלו״ז נעול לצפייה בלבד':check('accepts','לאפשר הצעות שירים ובקשות',row.accepts)}
      <div class="mbar">${button('issue','יצירת קישור חדש',true)}${row.shared?button('revoke','ביטול הקישור'):''}</div>
      <div data-url></div></section>`;
  }
  function pdf(){
    output().innerHTML=`<section class="panel"><h2>ייצוא ל־PDF</h2>
      ${select('audience','סוג מסמך',[['client','מסמך ללקוח'],['dj','פנימי ל־DJ']])}
      ${select('layout','התאמה למסך',[['phone','טלפון · קריאה בגלילה'],['a4','מחשב והדפסה · A4']],matchMedia('(max-width: 767px)').matches?'phone':'a4')}
      <div class="mchecks">${Object.entries({times:'שעות',songs:'שירים',styles:'סגנונות',notes:'הערות'}).map(([k,v])=>check(k,v,true)).join('')}</div>
      <div data-print-times></div>
      <h3>שלבים להדפסה</h3><div class="mchecks">${plan.stages.filter(s=>s.enabled).map(s=>check('pdf-'+s.id,s.name,true)).join('')}</div>
      <div class="mbar">${button('preview','תצוגה מקדימה',true)}${button('download','הורדה')}${button('archive','שמירה בכרטיס האירוע')}${button('print','הדפסה')}${button('sendPDF','שיתוף PDF')}</div>
      <div data-preview></div></section>`;
    const panel=output().querySelector('[data-print-times]');
    const values=new Map();
    function refresh(){
      const selected=timeline(plan,event.start).filter(s=>output().querySelector('[name="pdf-'+s.id+'"]').checked);
      const fields=pdfGroups(selected,event.kind).filter(g=>g.timed).map(({head,label})=>
        input('printTime-'+head.id,label||head.name,values.get(head.id)??head.start,'time','dir="ltr" lang="he-IL"'));
      panel.hidden=!fields.length||!output().querySelector('[name=times]').checked;
      panel.innerHTML='<h3>זמנים למסמך בלבד</h3><div class="printTimes">'+fields.join('')+'</div>';
    }
    panel.oninput=e=>values.set(e.target.name.slice(10),e.target.value);
    output().querySelector('section').onchange=e=>{
      if(e.target.name==='times'||e.target.name.startsWith('pdf-'))refresh();
    };
    refresh();
  }
  async function documentAction(op){
    await flush();
    const find=k=>output().querySelector('[name="'+k+'"]');
    const internal=find('audience').value==='dj';
    if(op==='sendPDF'&&internal&&!confirm('המסמך כולל הערות פנימיות. לשתף בכל זאת?'))return;
    const options={internal,phone:op!=='print'&&find('layout').value==='phone',ids:plan.stages.filter(s=>s.enabled&&find('pdf-'+s.id).checked).map(s=>s.id)};
    for(const k of ['times','songs','styles','notes'])options[k]=find(k).checked;
    options.printTimes=Object.fromEntries([...output().querySelectorAll('[name^=printTime-]')].map(el=>[el.name.slice(10),el.value]));
    note('מכין מסמך…');
    const response=await request('music',{action:'pdf',id:row.id,version:row.version,options,archive:op==='archive'});
    const blob=await response.blob(),name=[event.kind,event.names,event.date,internal?'DJ':'לקוח',options.phone?'מובייל':'A4'].join(' - ').replace(/[\\/:*?"<>|]/g,'')+'.pdf';
    note('המסמך מוכן');
    if(op==='archive'){row.files=(await api()).plans.find(p=>p.id===row.id).files;edit();note('נשמר בהיסטוריה');return}
    if(op==='download')return download(blob,name);
    if(op==='sendPDF'){
      const files=[new File([blob],name,{type:'application/pdf'})];
      if(navigator.canShare?.({files})){
        const btn=document.createElement('button');btn.className='primary';btn.textContent='בחירת WhatsApp או יישום אחר';
        btn.onclick=()=>navigator.share({files}).catch(fail);
        output().querySelector('[data-preview]').replaceChildren(btn);return;
      }
      download(blob,name);note('צרפו את הקובץ שהורד לשיחת WhatsApp');return;
    }
    if(preview)URL.revokeObjectURL(preview);
    preview=URL.createObjectURL(blob);
    const link=document.createElement('a');link.href=preview;link.target='_blank';link.rel='noopener';
    link.textContent=op==='print'?'פתיחת מסמך להדפסה':'פתיחת תצוגה מקדימה';
    output().querySelector('[data-preview]').replaceChildren(link);
    link.focus();
  }
  async function live(){
    await flush();
    root.oninput=null;
    liveEnd=await startLive(root,event,plan,row.locked,()=>enqueue(async()=>{
      const response=await api({id:row.id,version:row.version,action:'live',live:plan.live,stages:row.locked?undefined:plan.stages});
      setRow(response);
    }),()=>location.replace('#music/'+event.id+'/edit'));
  }
  async function click(el){
    const [op,key]=el.dataset.op.split(':');
    if(op==='new')return picker();
    if(op==='days'){await api({action:'days',days:Number(root.querySelector('[name=days]').value)});location.reload();return}
    if(op==='duplicate'||op==='trash'||op==='template'&&key){
      await flush();
      const p=key?templates.find(p=>p.id===key):lookup(el.closest('[data-event]')?.dataset.event)||row;
      if(op==='duplicate')return picker(row||p);
      if(confirm('להעביר לסל המיחזור? קישור שיתוף קיים יבוטל.')){
        await api({action:'trash',id:p.id,version:p.version});location.reload();
      }
      return;
    }
    if(op==='build'){
      const form=root.querySelector('form');
      if(!form.reportValidity())return;
      const b=Object.fromEntries(new FormData(form));
      const source=templates.find(p=>p.id===b.preset);
      const data=source?structuredClone(source.content):build({...b,eventStart:event.start,chosen:names.flatMap((_,i)=>b['s'+i]?[i]:[])});
      if(source)data.stages.forEach(s=>s.id=crypto.randomUUID());
      else readStages(data,b);
      if(data.stages.length && !data.stages.some(s=>s.enabled))throw Error('התבנית אינה מכילה שלבים פעילים');
      const created=await create(event.id,data);
      setRow(created);plan=structuredClone(row.content);
      edit(0);if(action==='pdf')pdf();if(action==='share')sharing();
      return;
    }
    if(op==='live'){await flush();location.hash='music/'+event.id+'/live';return}
    if(op==='save')return flush();
    if(op==='template'){
      const name=prompt('שם התבנית האישית');
      if(name?.trim()){await flush();await create(null,plan,name);note('התבנית נשמרה ללא פרטי לקוח או העדפות')}
      return;
    }
    if(op==='offline'){
      await flush();
      const pin=prompt('בחרו סיסמה של 10 תווים לפחות. עותק מקומי קודם במכשיר יוחלף.');
      if(pin===null)return;
      await offlineFile({event:{names:event.names,start:event.start},content:plan,locked:row.locked},pin);
      output().innerHTML='<p class="notice">עותק מוצפן נשמר בדפדפן הזה. פתחו וסמנו בסימניות לפני ניתוק. השינויים בעותק נשמרים במכשיר בלבד. <a href="music-offline.html" target="_blank" rel="noopener">פתיחת העותק המקומי</a></p>';return;
    }
    if(op==='pdf')return pdf();
    if(op==='share')return sharing();
    if(op==='file'){
      await flush();
      const f=row.files.find(f=>f.id===key);
      const response=await request('music',{action:'file',id:row.id,version:row.version,file:key});
      return download(await response.blob(),f.filename);
    }
    if(['preview','download','print','archive','sendPDF'].includes(op))return documentAction(op);
    if(op==='lock'){
      if(!row.locked&&row.inbox.length)throw Error('יש להכריע בבקשות לפני הנעילה.');
      await mutate('lock');undo=[];edit();return;
    }
    if(op==='issue'){
      if(row.shared&&!confirm('לבטל את הקישור הקודם וליצור חדש?'))return;
      const result=await mutate('share',{accepts:!!root.querySelector('[name=accepts]')?.checked});
      const url=result.url;
      edit();sharing();
      output().querySelector('[data-url]').innerHTML=input('url','קישור אישי',url,'text','readonly dir="ltr"')+
        button('copyUrl','העתקה')+' <a class="primary" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text='+encodeURIComponent('לו״ז מוזיקלי · DJ TAMANO '+url)+'">שיתוף ב־WhatsApp</a>';
      return;
    }
    if(op==='copyUrl'){await navigator.clipboard.writeText(output().querySelector('[name=url]').value);note('הועתק');return}
    if(op==='revoke'){await mutate('revoke');edit();note('הקישור בוטל');return}
    if(op==='approve'||op==='reject'){
      const key=el.closest('[data-request]').dataset.request;
      await mutate('decision',{request:key,approve:op==='approve'});
      row.inbox=row.inbox.filter(q=>q.id!==key);undo=[];edit();return;
    }
    if(row.locked)return;
    if(op==='undo'){if(undo.length){plan=undo.pop();edit();change()}return}
    const i=Number(el.closest('[data-stage]')?.dataset.stage),s=plan.stages[i];
    if(op==='up'||op==='down')return move(i,i+(op==='up'?-1:1));
    if(op==='remove'&&!confirm('למחוק שלב זה?'))return;
    remember();
    let open=i;
    if(op==='song')s.songs.push(song());
    if(op==='removeSong')s.songs.splice(Number(el.closest('[data-song]').dataset.song),1);
    if(op==='copy'){open=i+1;plan.stages.splice(open,0,{...structuredClone(s),id:crypto.randomUUID()})}
    if(op==='remove')plan.stages.splice(i,1);
    if(op==='add'){
      plan.stages.push(stage(root.querySelector('[name=stageType]').value||'שלב חדש'));
      open=plan.stages.length-1;
    }
    edit(open);change();
    root.querySelector('[data-stage="'+open+'"] [name=name]')?.focus();
  }
  root.onclick=async e=>{
    const el=e.target.closest('[data-op]');
    if(!el||el.disabled||el.dataset.op==='pick')return;
    el.disabled=true;host.querySelector('#mutation-error').textContent='';
    try{await click(el)}catch(err){fail(err)}finally{el.disabled=false}
  };
  root.onsubmit=e=>e.preventDefault();
  if(!id)return board();
  if(!event){root.textContent='האירוע אינו זמין';return}
  if(!row)return wizard();
  edit();
  if(action==='pdf')pdf();
  if(action==='share')sharing();
  if(action==='live')try{await live()}catch(e){fail(e)}
}
