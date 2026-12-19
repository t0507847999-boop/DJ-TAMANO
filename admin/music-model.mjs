export const statuses=['טרם הוכן','טיוטה','נשלח ללקוח','ממתין לעדכון מהלקוח','התקבל עדכון מהלקוח','ממתין לאישור','מוכן לאירוע','אירוע מתנהל','האירוע הסתיים'];
export const styles='מזרחית|ישראלית|מיינסטרים|דאנסהול|אפרוביט|אמפיאנו|היפ הופ|R&B|מוזיקה אתיופית|מוזיקה חסידית|מוזיקה דתית|מוזיקה לטינית|מוזיקה אלקטרונית|האוס|טכנו|שנות ה־80|שנות ה־90|שנות ה־2000'.split('|');
export const preferences={must:'חובה לנגן',avoid:'אסור לנגן',artists:'אמנים מועדפים',genres:'סגנונות מועדפים',excluded:'סגנונות שאינם רצויים',requests:'בקשות מיוחדות',dedications:'הקדשות',private:'הערות פנימיות ל־DJ'};
export const names='קבלת פנים|כניסת הורים|כניסת חתן|כניסת כלה|כניסה משותפת לחופה|חופה וקידושין|שבירת כוס|כניסה חגיגית לאולם|סלואו|ריקוד עם ההורים|סבב ריקודים ראשון|הפסקת אוכל|סבב ריקודים שני|סבב ריקודים נוסף|ברכות ונאומים|הקרנת סרטון|הופעת אמן|חיתוך עוגה|זריקת זר|אפטר פארטי|שיר סיום|חופה – כניסות|כניסה שנייה|שיר קבה|כניסה שלישית'.split('|');
export const entrances=[
 ['יחד',[4]],['יחד עם ההורים',['כניסה משותפת עם ההורים']],['בנפרד',[2,3]],
 ['בנפרד עם ההורים',['חתן עם ההורים','כלה עם ההורים']],['חתן לבד וכלה עם ההורים',[2,'כלה עם ההורים']],
 ['חתן עם ההורים וכלה לבד',['חתן עם ההורים',3]],['חתן ממתין בחופה והכלה נכנסת',[3]],['כניסת הורים בנפרד',[1]],['ילדים ושושבינים',['כניסת ילדים ושושבינים']],['התאמה אישית',['כניסה בהתאמה אישית']]
];
export const presets={
 'חתונה':[0,21,2,3,5,6,7,8,10,11,22,23,12,24,19,20],'חתונה דתית':[0,2,3,5,6,7,10,11,12,20],
 'בר מצווה':[0,7,14,15,10,11,12,20],'בת מצווה':[0,7,15,14,10,11,12,20],
 'אירוע פרטי':[0,14,11,10,17,20],'אירוע עסקי':[0,14,15,11,16,10,20],'מסיבה':[0,10,12,19,20],'תבנית ריקה':[]
};
export const song=()=>({title:'',artist:'',mix:'',cue:'',out:'',url:'',must:false});
export const stage=name=>({id:crypto.randomUUID(),name,enabled:true,start:'',end:'',minutes:'',songs:[song()],styles:[],custom:'',notes:'',pending:false,dance:''});
export const fresh=stages=>({stages,prefs:{},auto:false,status:1,decisions:{},live:{done:{}}});
export const danceTypes=['','מעורבים','בהפרדה','בהפרדה ובהמשך מעורב'];
export function build({preset,chosen,entry,slow,position,rounds,mode,parents,children,special,custom}){
  const steps=names.filter((_,i)=>i<21&&chosen.includes(i));
  const insert=(before,rows)=>{
    const at=steps.findIndex(s=>names.indexOf(s)>=before);
    steps.splice(at<0?steps.length:at,0,...rows);
  };
  if(entry===''){
    if(parents&&!steps.includes(names[1]))insert(2,[names[1]]);
    if(children)insert(2,['כניסת ילדים ושושבינים']);
  }
  if(entry!==''){
    for(const n of names.slice(1,5)) if(steps.includes(n))steps.splice(steps.indexOf(n),1);
    const rows=entrances[entry][1].map(i=>names[i]||i);
    if(parents&&!rows.includes(names[1]))rows.unshift(names[1]);
    if(children&&!rows.includes('כניסת ילדים ושושבינים'))rows.unshift('כניסת ילדים ושושבינים');
    insert(5,rows);
  }
  if(rounds!==''){
    for(const n of [10,12,13])if(steps.includes(names[n]))steps.splice(steps.indexOf(names[n]),1);
    if(+rounds>0)insert(11,[names[10]]);
    if(+rounds>1)insert(14,Array.from({length:+rounds-1},(_,i)=>i?'סבב ריקודים '+(i+2):names[12]));
  }
  const rows=steps.filter(n=>n!==names[8]);
  if(slow!=='no'&&(slow||steps.includes(names[8]))){
    const i=rows.indexOf(names[position]);
    rows.splice(i<0?rows.length:i,0,names[8]);
  }
  const slot=rows.includes(names[8])?rows.indexOf(names[8])+1:rows.length;
  for(let i=0;i<Number(special);i++)rows.splice(slot+i,0,'ריקוד מיוחד '+(i+1));
  if(custom?.trim())rows.push(custom.trim());
  const wedding=preset==='חתונה';
  if(wedding){
    const before=(index,targets)=>{
      if(!chosen.includes(index))return;
      const at=rows.findIndex(n=>targets(n));
      rows.splice(at<0?rows.length:at,0,names[index]);
    };
    before(21,n=>n!==names[0]);
    before(24,n=>n===names[19]||n===names[20]);
    for(const i of [22,23])before(i,n=>n===names[12]||n===names[24]||n===names[19]||n===names[20]||n.startsWith('סבב ריקודים ')&&n!==names[10]);
  }
  const plan=fresh(rows.map(n=>({...stage(n),pending:n===names[8]&&slow==='maybe',dance:n.startsWith('סבב ריקודים')?mode:''})));
  if(wedding){
    const set=(i,fields)=>Object.assign(plan.stages.find(s=>s.name===names[i])||{},fields);
    set(0,{notes:'מוזיקת רקע עד לתחילת החופה.'});
    if(!entry&&!parents){
      set(2,{name:'כניסת חתן + הורים'});
      set(3,{name:'כניסת כלה + הורים'});
    }
    set(5,{name:'קידושין'});
    set(7,{name:'כניסה ראשונה לאולם'});
    set(8,{name:'שיר סלואו'});
  }
  return plan;
}
const min=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
export const clock=n=>[Math.floor(n/60)%24,n%60].map(x=>String(x).padStart(2,'0')).join(':');
export function timeline(plan){
  // Day offsets support overnight ordering, never fill a missing clock value.
  let last=null;
  function absolute(time){
    const value=min(time);
    last=value+(last===null?0:Math.max(0,Math.ceil((last-value)/1440))*1440);
    return Math.floor(last/1440);
  }
  return plan.stages.filter(s=>s.enabled).map(s=>{
    const start=momentLabel(s.name)?s.start:'';
    const end=start?s.end:'';
    return {...s,start,end,day:start?absolute(start):0,endDay:end?absolute(end):0};
  });
}
export function delay(plan,start,id,by){
  let shift=false;
  for(const row of timeline(plan,start)){
    if(row.id===id)shift=true;
    if(!shift)continue;
    const target=plan.stages.find(s=>s.id===row.id);
    if(row.start)target.start=clock(min(row.start)+by);
    if(row.end)target.end=clock(min(row.end)+by);
  }
}
export const validLink=url=>!url||/^https:\/\/(?:(?:www\.|music\.)?youtube\.com|youtu\.be|open\.spotify\.com)\/[^\s]+$/i.test(url);
export const uuid=s=>typeof s==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(s);
export function valid(plan){
  const text=t=>typeof t==='string'&&t.length<=12000;
  const time=v=>text(v)&&(v===''||/^([01]\d|2[0-3]):[0-5]\d$/.test(v));
  const cue=v=>v===''||/^\d{1,4}:[0-5]\d$/.test(v);
  return !!plan&&Number.isInteger(plan.status)&&!!statuses[plan.status]&&typeof plan.auto==='boolean'&&
    plan.prefs&&typeof plan.prefs==='object'&&!Array.isArray(plan.prefs)&&Object.values(plan.prefs).every(text)&&Array.isArray(plan.stages)&&
    plan.stages.every(s=>s&&uuid(s.id)&&[s.name,s.notes,s.custom,s.dance].every(text)&&
      typeof s.enabled==='boolean'&&typeof s.pending==='boolean'&&time(s.start)&&time(s.end)&&
      (s.minutes===''||Number.isSafeInteger(s.minutes)&&s.minutes>=0&&s.minutes<=1440)&&
      Array.isArray(s.styles)&&s.styles.every(text)&&Array.isArray(s.songs)&&s.songs.every(t=>t&&
        [t.title,t.artist,t.mix,t.cue,t.out,t.url].every(text)&&cue(t.cue)&&cue(t.out)&&validLink(t.url)&&typeof t.must==='boolean'))&&
    new Set(plan.stages.map(s=>s.id)).size===plan.stages.length;
}
// Allowlist the public projection. Never spread an event or plan into a customer response.
export function publicView(event,plan){
  const {names,kind,date,venue,start,end}=event;
  return {event:{names,kind,date,venue,start,end},stages:timeline(plan,start).map(
    ({id,name,start,end,styles,custom,notes,songs})=>({
      id,name,start,styles,custom,notes,...(end?{end}:{}),
      songs:songs.map(({title,artist})=>({title,artist})).filter(t=>songText(t))
    }))};
}
export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const timing=s=>s.start||'';
export const stageTime=s=>s&&momentLabel(s.name)&&s.start?[s.start,s.end].filter(Boolean).join('–'):'';
export const songText=t=>[t.title,t.artist].map(v=>v?.trim()).filter(Boolean).join(' · ');

// Exact aliases include the spellings used in previously saved plans.
const moments=new Map([
  ['קבלת פנים','קבלת פנים'],['חופה','חופה – כניסות'],['חופה כניסות','חופה – כניסות'],
  ['חופה וקידושין','חופה – כניסות'],['אולם','כניסה ראשונה לאולם'],
  ['כניסה לאולם','כניסה ראשונה לאולם'],['כניסה חגיגית לאולם','כניסה ראשונה לאולם'],
  ['כניסה ראשונה','כניסה ראשונה לאולם'],['כניסה ראשונה לאולם','כניסה ראשונה לאולם'],
  ['כניסה שניה','כניסה שנייה'],['כניסה שנייה','כניסה שנייה'],['כניסה שלישית','כניסה שלישית'],
  ['אפטר פארטי','אפטר פארטי'],['אפטר פרטי','אפטר פארטי'],['תחילת האפטר','אפטר פארטי']
]);
export const momentLabel=name=>moments.get(name.replace(/[-–—־]/g,' ').replace(/\s+/g,' ').trim())||'';
// These groups affect exports only. Keep the source stages and live timeline intact.
export function pdfGroups(stages,kind){
  if(!kind?.includes('חתונה'))return stages.map(s=>({head:s,children:[],label:momentLabel(s.name),timed:!!momentLabel(s.name)}));
  const groups=[];
  for(const s of stages){
    const n=s.name.trim(),prev=groups.at(-1);
    const ceremony=/^(כניסת (חתן|כלה|הורים|ילדים)|חתן עם|כלה עם|כניסה משותפת|מפזרי |קידושין|שבירת כוס)/.test(n);
    if(momentLabel(n)==='חופה – כניסות'&&prev?.synthetic){
      prev.timed=true;prev.head=s;prev.label=momentLabel(n);prev.synthetic=false;
      continue;
    }
    if(ceremony&&prev?.ceremony){prev.children.push(s);continue}
    if(ceremony){
      groups.push({head:{...s,name:'חופה – כניסות'},children:[s],ceremony:true,timed:false,synthetic:true});
      continue;
    }
    if(prev&&/^(סלואו|שיר סלואו|שיר קבה|שיר לפני|סבב ריקודים|ריקודים$|סגנונות מוזיקליים|מוזיקת רקע|ריקוד מיוחד)/.test(n)){
      prev.children.push(s);continue;
    }
    const label=momentLabel(n);
    groups.push({head:s,children:[],timed:!!label,label,ceremony:label==='חופה – כניסות'});
  }
  return groups;
}
