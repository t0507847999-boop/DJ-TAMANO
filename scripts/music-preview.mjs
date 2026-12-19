// Local-only fixture. No production credentials, network services or real customers.
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {chromium,webkit,devices} from 'playwright-core';
import assert from 'node:assert/strict';
import {createMusic} from '../music-server.mjs';
import {stage,fresh,build,presets} from '../admin/music-model.mjs';
import {musicPDF} from '../music-pdf.mjs';
const output=new URL('../../music-preview/',import.meta.url);
await mkdir(output,{recursive:true});
const save=(name,data)=>writeFile(new URL(name,output),data);
const events=['נועה ואיתי','משפחת לוי','גל ומעיין','סטודיו לדוגמה'].map((names,i)=>({
  id:randomUUID(),customerId:randomUUID(),names,kind:['חתונה','בר מצווה','חתונה','אירוע חברה'][i],
  date:'2030-09-'+(12+3*i),venue:['גן התאנה, השרון','אולם החוף, נתניה','בית הזית, יפו','חלל האירועים, חיפה'][i],start:'19:30',end:'01:00',status:'מאושר'
}));
const snap={events,customers:events.map(e=>({id:e.customerId,names:e.names})),balances:[],payments:[],contracts:[],recycleAvailable:true,trash:{}};
const plan=fresh(['קבלת פנים','כניסת חתן','כניסת כלה','חופה וקידושין','שבירת כוס','כניסה לאולם','סלואו','סבב ריקודים ראשון','הפסקת אוכל','סבב ריקודים שני','שיר סיום'].map((n,i)=>{
 const s=stage(n);s.minutes=[60,5,5,25,5,10,5,60,30,120,5][i];
 const [title,artist]=[['Golden Hour','דני בר'],['בדרך אלייך','אורי לוי'],['Home','Lia'],[],['שמחה גדולה','שחר'],['Together','Moonlight'],['עד הבוקר','אור'],['On Fire','The Wave'],[],['רחבה פתוחה','טל'],['לילה טוב','גל']][i];
 if(title)Object.assign(s.songs[0],{title,artist,cue:'00:18',out:'03:15',must:i===2,mix:i===0?'Acoustic':''});
 s.styles=i===0?['ישראלית','מיינסטרים']:i===7?['מזרחית','דאנסהול']:[];
 if(i===0)s.notes='פתיחה רגועה. להנמיך לפני תחילת החופה.';
 if(i===2)s.notes='להתחיל רק לאחר סימן ממנהלת האירוע.';
 return s;
}));
plan.prefs={must:'Home · Lia',avoid:'שירים עם מילים בוטות',private:'פנימי בלבד: לבדוק מיקרופון גיבוי בעמדה.'};
plan.status=6;
if(process.argv.includes('--layout')||process.argv.includes('--iphone')){
   plan.stages.splice(9,0,{...stage('כניסה שנייה'),start:'22:55'});
   plan.stages.splice(-1,0,{...stage('אפטר פארטי'),start:'00:00'});
}
const rows=events.slice(0,2).map((e,i)=>({event_id:e.id,id:randomUUID(),version:1,content:{...structuredClone(plan),status:i?1:6},locked:false,updated_at:new Date().toISOString(),recycled_at:null}));
const tables={music_events:events,music_plans:rows,music_settings:[{days:7}],music_requests:[],music_files:[]};
const files=new Map();
const service={storage:{from:()=>({upload:async(k,b)=>{files.set(k,b);return{data:{}}},download:async k=>({data:new Blob([files.get(k)])})})},
 from(name){
 let list=tables[name],changes,one=false;
 const query={select(){return query},order(){return query},range(a,b){list=list.slice(a,b+1);return query},
 eq(k,v){list=list.filter(r=>r[k]===v);return query},is(k,v){return query.eq(k,v)},
 single(){one=true;return query},maybeSingle(){return query.single()},update(v){changes=v;return query},
 insert(v){const row={id:randomUUID(),created_at:new Date().toISOString(),updated_at:new Date().toISOString(),version:1,recycled_at:null,locked:false,...v};list.push(row);list=[row];return query},
 then(ok){if(changes)list.forEach(r=>Object.assign(r,changes));return Promise.resolve(ok({data:structuredClone(one?list[0]:list)}))}};
 return query;
 }};
class ErrorHTTP extends Error{constructor(code,text){super(text);this.status=code}}
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data))};
let music;
const server=createServer(async(req,res)=>{
 try{
 const url=req.url.split('?')[0];
 if(url==='/admin/api/snapshot')return json(res,200,snap);
 if(url==='/admin/api/music')return await music.admin(req,res,json,'admin');
 if(url==='/admin/api/music-public')return await music.publicApi(req,res,json);
 if(!/^\/admin\/[a-zA-Z0-9./_-]*$/.test(url)||url.includes('..'))return json(res,404,{});
 const file=url==='/admin/'?'index.html':url.slice(7);
 const data=await readFile(new URL('../admin/'+file,import.meta.url));
 res.writeHead(200,{'Content-Type':({'mjs':'text/javascript','css':'text/css','html':'text/html','webp':'image/webp'})[file.split('.').at(-1)]||'application/octet-stream'});
 res.end(data)
 }catch(e){if(!e.status&&e.code!=='ENOENT')console.error(e.message);json(res,e.status||500,{message:e.message})}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
let pushes=0;
music=createMusic({origin,service,redis:async()=>1,signaturePush:{music:async()=>pushes++},HttpError:ErrorHTTP,readJson:async req=>{let s='';for await(const chunk of req)s+=chunk;return JSON.parse(s)}});
if(process.platform==='win32')process.env.TAMANO_QUOTE_CHROMIUM='C:/Program Files/Google/Chrome/Application/chrome.exe';
const iphone=process.argv.includes('--iphone');
const browser=iphone?await webkit.launch():await chromium.launch({executablePath:process.env.TAMANO_QUOTE_CHROMIUM});
const context=await browser.newContext({...(iphone?devices['iPhone 13']: {viewport:{width:1440,height:1000}}),locale:'he-IL'});
await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
if(process.argv.includes('--standalone'))await context.addInitScript(()=>{
 Object.defineProperty(navigator,'standalone',{value:true});
 Object.defineProperty(navigator,'canShare',{value:({files})=>files[0].type==='application/pdf'});
 Object.defineProperty(navigator,'share',{value:async({files})=>{window.sharedPDF=await files[0].slice(0,4).text()}});
});
const p=await context.newPage();
p.setDefaultTimeout(5200);
p.on('pageerror',err=>console.error('page',err.message));
const go=async(route,selector)=>{await p.goto(origin+'/admin/#'+route);await p.waitForSelector(selector)};
const op=k=>p.locator('[data-op="'+k+'"]:visible').first().click();
const shot=async(name,page=p)=>{await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(220);await save(name+'.png',await page.screenshot())};
const first='music/'+events[0].id;
preview:try{
 if(process.argv.includes('--offline')){
   await go(first,'.mplan');
   await p.evaluate(()=>navigator.serviceWorker.ready);
   await p.reload();await p.waitForSelector('.mplan');
   p.once('dialog',d=>d.accept('example-passphrase'));
   await op('offline');await p.waitForSelector('[href="music-offline.html"]');
   const cached=await p.evaluate(async()=>Array.from(await (await caches.open('music-shell-v2')).keys(),r=>r.url));
   assert.equal(cached.length,6);assert(!cached.some(u=>/api|pdf|snapshot/.test(u)));
   const local=await context.newPage();local.setDefaultTimeout(10000);
   await context.setOffline(true);
   await local.goto(origin+'/admin/');
   await local.waitForSelector('input[type=password]');
   await local.fill('input','example-passphrase');await local.click('button.primary');
   await local.waitForSelector('.mlive');
   const version=rows[0].version;
   await local.click('[data-act=next]');await local.waitForTimeout(400);
   assert.equal(rows[0].version,version);
   await local.reload();await local.fill('input','example-passphrase');await local.click('button.primary');
   await local.waitForSelector('.mlive');
   await context.setOffline(false);
   await local.waitForFunction(()=>document.querySelector('[data-sync]').textContent.includes('סונכרנה'));
   assert.equal(rows[0].content.live.id,plan.stages[1].id);
   await context.setOffline(true);
   await local.click('[data-act=next]');await local.waitForTimeout(400);
   rows[0].version++;
   await context.setOffline(false);
   await local.waitForFunction(()=>document.querySelector('[data-sync]').textContent.includes('גרסה אחרת'));
   assert.equal(rows[0].content.live.id,plan.stages[1].id);
   console.log('PASS cold offline launch, cache isolation, encrypted reload, reconnect, version conflict');
   break preview;
 }
 if(process.argv.includes('--sync')){
   const second=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
   try{
    const phone=await second.newPage();
    phone.setDefaultTimeout(9000);
    await go(first,'.mplan');
    await phone.goto(origin+'/admin/#'+first);await phone.waitForSelector('.mplan');
    await p.locator('.mstage summary').first().click();
    await p.locator('.mstage [name=notes]').first().fill('מחשב אל מכשיר');
    await p.waitForTimeout(1000);
    await phone.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await phone.waitForFunction(()=>document.querySelector('.mstage [name=notes]').value==='מחשב אל מכשיר');
    await phone.locator('.mstage summary').first().click();
    await phone.locator('.mstage [name=notes]').first().fill('מכשיר אל מחשב');
    await phone.waitForTimeout(1100);
    await p.bringToFront();
    await p.evaluate(()=>{document.activeElement.blur();window.dispatchEvent(new Event('focus'))});
    await p.waitForFunction(()=>document.querySelector('.mstage [name=notes]').value==='מכשיר אל מחשב');
    console.log('PASS two independent sessions, both directions');
    await op('live');await p.waitForSelector('.mlive');await p.waitForTimeout(500);
    await phone.goto(origin+'/admin/#'+first+'/live');await phone.waitForSelector('.mlive');
    await phone.click('[data-act=next]');await phone.waitForTimeout(500);
    await p.bringToFront();await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await p.waitForFunction(()=>document.querySelector('.mlive h1')?.innerText.includes('כניסת חתן'));
    console.log('PASS Live progress across devices');
   }finally{await second.close()}
   break preview;
 }
 if(process.argv.includes('--documents')){
   for(const phone of [true,false]){
     for(const internal of [true,false]){
       await save((internal?'dj':'client')+(phone?'-mobile':'')+'.pdf',await musicPDF(events[0],plan,{phone,internal}));
     }
   }
   break preview;
 }
 if(iphone||process.argv.includes('--layout')){
   const checkWidth=async()=>{
     const overflow=await p.evaluate(()=>[...document.querySelectorAll('.mstage input,.mstage textarea,.mstep input,.mstep textarea')].filter(el=>{
       const rect=el.getBoundingClientRect(),panel=el.closest('.panel').getBoundingClientRect();
       return rect.width&&(rect.left<panel.left-1||rect.right>panel.right+1)
     }).map(el=>el.name));
     assert.deepEqual(overflow,[]);
     assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   };
   const capture=async(name,selector)=>{
     await p.locator(selector).first().evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
     await p.waitForTimeout(400);await checkWidth();
     await save((iphone?'iphone-':'desktop-')+name+'.png',await p.screenshot({scale:'css'}));
   };
   await go('music/'+events[2].id,'.mwizard');
   await p.check('[name=s14]');await p.uncheck('[name=s14]');
   await capture('wizard','[name=s2-title]');
   const times=await p.locator('.mstep.open input[type=time]').evaluateAll(nodes=>nodes.map(n=>n.value));
   assert.deepEqual(times,Array(12).fill(''));
   await p.fill('[name=s7-start]','21:45');await p.fill('[name=s7-end]','22:05');
   await capture('clock','[name=s7-start]');
   await go(first,'.mstage');
   await p.locator('.mstage summary').first().click();
   await capture('editor','.mstage[open]');
   await op('pdf');
   assert.equal(await p.inputValue('[name=layout]'),iphone?'phone':'a4');
   await p.fill('.printTimes input >> nth=2','20:45');
   await p.uncheck('[name=times]');await p.check('[name=times]');
   assert.equal(await p.inputValue('.printTimes input >> nth=2'),'20:45');
   assert.equal(await p.locator('.printTimes input').count(),10);
   assert.deepEqual(await p.locator('.printTimes input').evaluateAll(nodes=>nodes.map(n=>n.value)),['','','20:45','','','','22:55','','00:00','']);
   await p.fill('.printTimes input >> nth=2','21:00');
   await capture('export','.printTimes');
   if(process.argv.includes('--standalone')){
     p.setDefaultTimeout(18000);
     assert(await p.evaluate(()=>navigator.standalone));
     await op('preview');
     await p.waitForFunction(()=>document.querySelector('[data-preview] img')?.naturalWidth>0);
     await capture('preview','[data-preview] img');
     await p.click('[data-preview] button');
     await p.waitForFunction(()=>window.sharedPDF==='%PDF');
     const [download]=await Promise.all([p.waitForEvent('download'),p.click('[data-preview] [download]')]);
     assert(download.suggestedFilename().endsWith('.pdf'));
     assert.equal(await download.failure(),null);
     console.log('PASS in-app PDF preview, download, simulated file share');
     await go(first,'.mplan');
     await op('live');await p.waitForSelector('.mlive');
     assert(!await p.locator('.mlive').innerText().then(v=>/Acoustic|03:15|00:18|\(\+1\)/.test(v)));
     await shot('iphone-live');
   }
   for(const width of [320,375,390,430,768,1440]){
     await p.setViewportSize({width,height:844});await checkWidth();
     assert(await p.evaluate(()=>[...document.querySelectorAll('.mlive,.mplan,.mmoments,.mwizard')].every(el=>el.scrollWidth<=el.clientWidth+1)));
   }
   console.log('PASS responsive layout');break preview;
 }
 await go('music','.mrow');await shot('overview');
 await p.setViewportSize({width:375,height:812});await shot('mobile-overview');
 await p.setViewportSize({width:1440,height:1000});
 await p.fill('[name=q]','נועה');assert.equal(await p.locator('.mrow').count(),1);
 await go('music/'+events[2].id,'.mwizard');await shot('wizard');
 await p.setViewportSize({width:375,height:812});
 await shot('wizard-mobile');
 await p.check('[name=s14]');await p.fill('[name=s14-notes]','בדיקה');
 await p.check('[name=s15]');await p.waitForTimeout(300);
 assert.equal(await p.locator('[name=s14-title]').count(),0);
 assert(await p.isEnabled('[name=s15-notes]'));
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await p.uncheck('[name=s14]');assert(await p.isDisabled('[name=s14-notes]'));
 await p.check('[name=s14]');assert.equal(await p.inputValue('[name=s14-notes]'),'בדיקה');
 await p.uncheck('[name=s14]');await p.uncheck('[name=s15]');
 await p.setViewportSize({width:1440,height:1000});
 await p.selectOption('[name=entry]','3');
 await p.selectOption('[name=entry]','0');await p.fill('[name=s4-title]','Together');
 await p.selectOption('[name=entry]','3');await p.selectOption('[name=slow]','no');
 await p.fill('[name=s6-title]','Glass Song');
 await p.uncheck('[name=s6]');await p.check('[name=s6]');
 assert.equal(await p.inputValue('[name=s6-title]'),'Glass Song');
 await p.fill('[name=s0-start]','18:45');
 await p.fill('[name=s19-start]','23:55');await p.fill('[name=s19-end]','00:25');
 await op('build');
 await p.waitForSelector('.mstage');
 assert(!rows[2].content.stages.some(s=>s.name==='ברכות ונאומים'||s.name==='הקרנת סרטון'||s.name==='שיר סלואו'));
 assert.equal(rows[2].content.stages.find(s=>s.name==='שבירת כוס').songs[0].title,'Glass Song');
 assert.equal(await p.locator('.mstage input[type=time]').count(),12);
 assert.equal(await p.locator('.mstage [data-time]').evaluateAll(nodes=>nodes.filter(n=>n.textContent).length),2);
 await save('steps.pdf',await musicPDF(events[2],rows[2].content,{}));
 console.log('PASS inline stages and export');
 if(process.argv.includes('--steps-only'))break preview;
 await p.locator('.mstage [name=name]').first().fill('ברוכים הבאים');
 await p.waitForTimeout(1000);assert.equal(rows[2].content.stages[0].name,'ברוכים הבאים');
 await op('copy');await op('up');
 await p.locator('[data-stage="0"] .mhandle').first().dragTo(p.locator('[data-stage="1"] summary').first());
 await p.waitForTimeout(800);await op('add');await op('save');
 await go(first,'[data-op=live]');await p.waitForFunction(()=>document.querySelector('#music')?.textContent.includes('נועה'));
 await p.locator('.mstage summary').first().click();await shot('editor');
 await p.setViewportSize({width:390,height:844});await shot('mobile');
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await p.setViewportSize({width:1440,height:1000});
 await op('share');await p.check('[name=accepts]');await op('issue');
 const url=await p.inputValue('[data-url] input');const client=await context.newPage();client.setDefaultTimeout(5000);
 await client.goto(url);await client.waitForSelector('form');assert(!(await client.locator('body').innerText()).includes('פנימי בלבד'));
 await shot('client',client);await client.fill('textarea','שיר לדוגמה');await client.click('button');await client.waitForSelector('[role=status]:not(:empty)');assert.equal(pushes,1);
 await p.reload();await op('approve');await p.waitForTimeout(300);assert.equal(rows[0].content.prefs.requests,'שיר לדוגמה');
 await client.fill('textarea','בקשה נוספת');await client.click('button');await p.waitForTimeout(250);await p.reload();await op('reject');await p.waitForTimeout(250);
 assert(!JSON.stringify(rows[0].content.prefs).includes('בקשה נוספת'));
 await op('share');await op('revoke');await p.waitForTimeout(250);await client.reload();await client.waitForFunction(()=>document.body.innerText.includes('אינו פעיל'));
 await op('live');await p.waitForSelector('.mlive');await p.click('[data-act=done]');await p.click('[data-act=next]');await shot('live');
 await p.waitForTimeout(200);assert.equal(rows[0].content.live.id,plan.stages[2].id);
 await p.setViewportSize({width:768,height:1024});await shot('tablet');
 assert(await p.evaluate(()=>document.querySelector('.mlive').scrollWidth<=innerWidth));
 await p.setViewportSize({width:1440,height:1000});
 await p.reload();await p.waitForSelector('.mlive');assert((await p.locator('.mlive h1').innerText()).includes('כניסת כלה'));
 await p.click('[data-act=skip]');await p.click('[data-act=prev]');await p.click('[data-act=undo]');
 p.once('dialog',d=>d.accept('15'));await p.click('[data-act=delay]');await p.waitForTimeout(400);
 assert.equal(rows[0].content.stages[2].start,'');
 await p.click('[data-act=close]');await p.waitForSelector('.mplan');
 await op('pdf');await op('archive');await p.waitForSelector('[data-op^="file:"]');assert.equal(files.size,1);
 await p.reload();await p.waitForSelector('.mplan');
 await op('lock');await p.waitForSelector('.mplan:disabled');await op('lock');await p.waitForSelector('.mplan:enabled');
 p.once('dialog',d=>d.accept('תבנית בדיקה'));await op('template');
 await p.waitForTimeout(240);assert.equal(rows.at(-1).template_name,'תבנית בדיקה');
 await go('music/'+events[3].id,'.mwizard');await p.selectOption('[name=preset]',rows.at(-1).id);await op('build');
 await p.waitForSelector('.mplan');assert.equal(rows.at(-1).content.stages.length,plan.stages.length);
 await go('music','.mrow');
 p.once('dialog',d=>d.accept());await p.locator('[data-op=trash]').last().click();await p.waitForTimeout(500);
 assert(rows.at(-1).recycled_at);
 await go('recycle','.music button');await p.locator('.music button').first().click();await p.waitForTimeout(500);assert.equal(rows.at(-1).recycled_at,null);
 console.log('PASS templates, lock and recycle');
 await go('music','.mrow');p.once('dialog',d=>d.accept());await p.locator('[data-op=trash]').last().click();await p.waitForTimeout(500);
 await op('duplicate');await op('pick');await p.waitForSelector('.mplan');assert.equal(rows.at(-1).event_id,events[3].id);
 console.log('PASS duplication');
 await go(first,'.mplan');await p.evaluate(()=>navigator.serviceWorker.ready);await p.reload();await p.waitForSelector('.mplan');
 p.once('dialog',d=>d.accept('example-passphrase'));await op('offline');await p.waitForSelector('[href="music-offline.html"]');
 assert(!await p.evaluate(()=>localStorage.getItem('music-encrypted').includes('פנימי')));
 const local=await context.newPage();local.setDefaultTimeout(6500);
 await context.setOffline(true);
 await local.goto(origin+'/admin/music-offline.html');await local.fill('input','example-passphrase');await local.click('button.primary');await local.waitForSelector('.mlive');
 await local.click('[data-act=next]');await local.waitForTimeout(200);const title=await local.locator('h1').innerText();
 await local.reload();await local.fill('input','example-passphrase');await local.click('button.primary');await local.waitForSelector('.mlive');assert.equal(await local.locator('h1').innerText(),title);
 await context.setOffline(false);await local.close();console.log('PASS encrypted offline, refresh');
 for(const route of ['dashboard','events','customers','contracts','archive','payments','calendar','settings','recycle']){
   await go(route,'.workspace');await p.waitForTimeout(260);assert.equal(await p.locator('.workspace').count(),1);
   if(route==='events')assert(await p.locator('[data-music-card]').count()>0);
 }
 console.log('PASS navigation smoke tests');
 console.log('PASS browser, API, share, live, PDF archive');
 for(const internal of [false,true])await save(internal?'dj.pdf':'client.pdf',await musicPDF(events[0],plan,{internal,links:true}));
 const wedding=build({preset:'חתונה',chosen:presets['חתונה'],eventStart:'19:00',entry:'',slow:'',position:10,rounds:'',mode:''});
 await save('wedding.pdf',await musicPDF({...events[0],start:'19:00'},wedding,{}));
 console.log('PASS documents');
} catch(e){console.error(e.message,await p.locator('body').innerText().then(t=>t.slice(-350)));process.exitCode=1}
finally{await browser.close();server.closeAllConnections();server.close()}
