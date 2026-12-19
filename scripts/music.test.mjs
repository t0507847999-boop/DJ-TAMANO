import test from 'node:test';
import assert from 'node:assert/strict';
import {build,stage,valid,timeline,timing,publicView,delay,entrances,presets,validLink} from '../admin/music-model.mjs';
import {markup} from '../music-pdf.mjs';

const event={names:'דוגמה',date:'2030-04-11',start:'23:40',kind:'חתונה',venue:'אולם',total:1234};
const create=(entry='',extra={})=>build({chosen:presets['חתונה'],entry,slow:'no',special:0,rounds:'3',mode:'מעורבים',...extra});
for(const [i,[option,steps]] of entrances.entries())test(option,()=>{
  const p=create(String(i));assert.ok(valid(p));assert.equal(p.stages.filter(s=>s.name.startsWith('סבב')).length,3);
  const first=p.stages.findIndex(s=>s.name==='חופה וקידושין');
  assert.equal(first,steps.length+1);assert(!p.stages.some(s=>s.name==='סלואו'));
});
test('timing, hidden, manual and day rollover',()=>{
  const p=create();p.stages=[stage('קבלת פנים'),stage('הסתר'),stage('אפטר פארטי')];
  p.stages[1].enabled=false;p.stages[0].minutes=35;p.auto=true;
  assert.deepEqual(timeline(p,event.start).map(timing),['','']);
  Object.assign(p.stages[0],{start:'23:40',end:'00:15'});
  p.stages[2].start='01:00';
  const rows=timeline(p,event.start);
  assert.equal(rows[0].endDay,1);assert.equal(rows[1].day,1);
  delay(p,event.start,rows[1].id,10);assert.equal(p.stages[2].start,'01:10');
});
test('public projection and documents',async()=>{
 const p=create();p.prefs.private='hidden-internal';p.stages.push({...stage('not-for-client'),enabled:false});
 p.stages[0].songs[0].title='Example';assert(!validLink('javascript:alert(1)'));
 const view=JSON.stringify(publicView(event,p));assert(!/hidden-internal|not-for-client|total/.test(view));
 assert(!/hidden-internal|not-for-client|Example/.test(await markup(event,p,{songs:false})));
 assert((await markup(event,p,{internal:true})).includes('hidden-internal'));
});
test('all defaults and optional empty plan',()=>{
 for(const chosen of Object.values(presets))assert(valid(create('',{chosen,rounds:'',slow:'',position:10})));
});
test('wedding template leaves all times blank, separate editable cues and client metadata',async()=>{
 const p=create('',{preset:'חתונה',eventStart:'19:00',slow:'',position:10,rounds:''});
 assert(valid(p));
 const rows=timeline(p,'19:00');
 assert(rows.every(s=>!s.start&&!s.end));
 assert.deepEqual(rows.slice(2,6).map(s=>s.name),['כניסת חתן + הורים','כניסת כלה + הורים','קידושין','שבירת כוס']);
 rows.find(s=>s.name==='שיר קבה').songs[0].title='Example song';
 const html=await markup({...event,names:'נועה ואיתי',start:'19:00'},p);
 for(const value of ['נועה💞איתי','11.04.2030','Example song','שיר סלואו'])assert(html.includes(value));
 assert.equal(create('',{preset:'חתונה',eventStart:'20:00'}).stages[1].start,'');
});

test('legacy song fields stay intact and private across midnight',async()=>{
 const p=create();
 p.stages=[stage('first'),stage('pause'),stage('last')];
 Object.assign(p.stages[0].songs[0],{title:'Song',artist:'Artist',mix:'HiddenMix',url:'https://youtu.be/private',cue:'03:22',out:'04:55'});
 p.stages[0].minutes=45;
 p.stages[2].start='01:00';
 const original=structuredClone(p),rows=timeline(p,event.start);
 assert.deepEqual(rows.map(timing),['','','']);
 for(const output of [JSON.stringify(publicView(event,p)),await markup(event,p,{links:true}),await markup(event,p,{internal:true,links:true})]){
   assert(!/HiddenMix|youtu\.be|03:22|04:55|\(\+\d+\)|45 דקות/.test(output));
   assert(output.includes('Song'));
   if(output.startsWith('<'))assert(!output.includes('01:00'));
 }
 assert.deepEqual(original,p);
});

test('PDF times group wedding cues and are export-only',async()=>{
 const p=create();p.stages=['קבלת פנים','חופה – כניסות','כניסת חתן','שבירת כוס','כניסה ראשונה לאולם','שיר סלואו','כניסה שנייה','אפטר פארטי'].map(stage);
 const [a,b,c,d,e,f,g,h]=p.stages;
 a.start='19:00';b.start='20:00';c.start='20:10';d.start='20:30';f.start='22:07';
 const saved=structuredClone(p);
 const html=await markup({...event,start:'19:00'},p,{phone:true,printTimes:{[b.id]:'21:00',[e.id]:'21:45',[g.id]:'22:25',[h.id]:'00:00'}});
 for(const v of ['19:00','21:00','21:45','22:25','00:00','כניסת חתן','שבירת כוס','שיר סלואו'])assert(html.includes(v));
 for(const v of ['20:00','20:10','20:30','22:07'])assert(!html.includes(v));
 assert.deepEqual(p,saved);
});

test('wedding export defaults and editable ranges never modify source',async()=>{
 const p=create();p.stages=['קבלת פנים','חופה','כניסה ראשונה','כניסה שניה','כניסה שלישית','אפטר פארטי'].map(stage);
 const original=structuredClone(p);
 const source=await markup(event,p);
 assert(!source.includes('dir="ltr"'));
 for(const s of p.stages){
   const id=s.id;
   for(const phone of [true,false]){
     const range=await markup(event,p,{phone,printTimes:{[id]:'23:50',[id+'-end']:'00:20'}});
     assert(range.includes('23:50–00:20</bdi> – '));
     const single=await markup(event,p,{phone,printTimes:{[id]:'00:00'}});
     assert(single.includes('00:00</bdi> – '));
   }
 }
 const id=p.stages[2].id;
 const edited=await markup(event,p,{phone:true,printTimes:{[id]:'23:50',[id+'-end']:'00:20'}});
 assert(edited.includes('23:50–00:20'));
 assert(!(await markup(event,p,{times:false})).includes('21:45'));
 assert.deepEqual(p,original);
});

test('untimed stages omit stored hours from PDF and customer view for all event types',async()=>{
 const p=create();
 p.stages=['כניסת חתן','כניסת כלה','קידושין','שבירת כוס','סלואו','הפסקת אוכל','שיר סיום','חופה אחרת'].map(n=>({...stage(n),start:'13:17',end:'15:29',minutes:132}));
 for(const kind of ['חתונה','אירוע פרטי']){
   const e={...event,kind};
   assert(publicView(e,p).stages.every(s=>!s.start&&!s.end));
   const html=await markup(e,p,{internal:true,printTimes:{[p.stages[0].id]:'19:38'}});
   assert(!/13:17|15:29|19:38|זמנים משוערים/.test(html));
 }
 assert(p.stages.every(s=>s.start==='13:17'&&s.end==='15:29'));
});
