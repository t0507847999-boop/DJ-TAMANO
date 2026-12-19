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
  const p=create();p.stages=[stage('א'),stage('הסתר'),stage('ב')];
  p.stages[1].enabled=false;p.stages[0].minutes=35;p.stages[2].end='01:00';
  let rows=timeline(p,event.start);assert.equal(rows.length,2);assert.equal(rows[1].start,'00:15');assert.equal(rows[1].day,1);assert.equal(rows[1].minutes,45);
  delay(p,event.start,rows[1].id,10);assert.equal(p.stages[2].start,'00:25');
  p.auto=false;assert.equal(timeline(p,event.start)[0].start,'');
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
test('wedding template uses event time, separate editable cues and client metadata',async()=>{
 const p=create('',{preset:'חתונה',eventStart:'19:00',slow:'',position:10,rounds:''});
 assert(valid(p));
 const rows=timeline(p,'19:00');
 assert.deepEqual(rows.filter(s=>s.start).map(s=>[s.start,s.end]),[['19:00',''],['20:30','21:00'],['21:45','22:20'],['22:50','']]);
 assert.deepEqual(rows.slice(2,6).map(s=>s.name),['כניסת חתן + הורים','כניסת כלה + הורים','קידושין','שבירת כוס']);
 rows.find(s=>s.name==='שיר קבה').songs[0].title='Example song';
 const html=await markup({...event,names:'נועה ואיתי',start:'19:00'},p);
 for(const value of ['נועה💞איתי','11.04.2030','Example song','שיר סלואו','20:30–21:00','21:45–22:20'])assert(html.includes(value));
 assert.equal(create('',{preset:'חתונה',eventStart:'20:00'}).stages[1].start,'21:30');
});

test('legacy song fields stay intact and private across midnight',async()=>{
 const p=create();
 p.stages=[stage('first'),stage('pause'),stage('last')];
 Object.assign(p.stages[0].songs[0],{title:'Song',artist:'Artist',mix:'HiddenMix',url:'https://youtu.be/private',cue:'03:22',out:'04:55'});
 p.stages[0].minutes=45;
 p.stages[2].start='01:00';
 const original=structuredClone(p),rows=timeline(p,event.start);
 assert.deepEqual(rows.map(timing),['23:40','00:25','01:00']);
 assert.equal(rows[2].day,1);
 for(const output of [JSON.stringify(publicView(event,p)),await markup(event,p,{links:true}),await markup(event,p,{internal:true,links:true})]){
   assert(!/HiddenMix|youtu\.be|03:22|04:55|\(\+\d+\)|45 דקות/.test(output));
   assert(output.includes('Song')&&output.includes('01:00'));
 }
 assert.deepEqual(original,p);
});

test('PDF times group wedding cues and are export-only',async()=>{
 const p=create();p.stages=['קבלת פנים','חופה – כניסות','כניסת חתן','שבירת כוס','כניסה ראשונה לאולם','שיר סלואו','כניסה שנייה','אפטר פארטי'].map(stage);
 const [a,b,c,d,e,f,g,h]=p.stages;
 b.start='20:00';c.start='20:10';d.start='20:30';f.start='22:05';
 const saved=structuredClone(p);
 const html=await markup({...event,start:'19:00'},p,{phone:true,printTimes:{[b.id]:'21:00',[e.id]:'21:45',[g.id]:'22:25',[h.id]:'00:00'}});
 for(const v of ['19:00','21:00','21:45','22:25','00:00','כניסת חתן','שבירת כוס','שיר סלואו'])assert(html.includes(v));
 for(const v of ['20:00','20:10','20:30','22:05'])assert(!html.includes(v));
 assert.deepEqual(p,saved);
});
