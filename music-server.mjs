import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {valid,uuid,publicView,fresh} from './admin/music-model.mjs';
import {musicPDF,filename,previewPages} from './music-pdf.mjs';
const hash=value=>createHash('sha256').update(value).digest('hex');
const now=()=>new Date().toISOString();
const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem'}).format(new Date());
const table='music_plans';
export function createMusic({service,redis,signaturePush,origin,HttpError,readJson}){
  const fail=(code=400,msg='יש לבדוק את נתוני הלו״ז.')=>{throw new HttpError(code,msg)};
  async function get(query){
    const {data,error}=await query;
    if(error?.code==='23505')fail(409,'כבר קיימת רשומה מתאימה. בדקו את הלו״ז הפעיל או את שם התבנית.');
    if(error)throw error;
    return data;
  }
  const db=name=>service.from(name);
  async function all(name,fields='*'){
    const rows=[];
    for(let i=0;;i+=200){
      const page=await get(db(name).select(fields).order('id').range(i,i+199));
      rows.push(...page);
      if(page.length<200)return rows;
    }
  }
  async function limit(key,max){
    if(!redis)fail(503,'שירות הגבלת הבקשות אינו זמין.');
    const k='music:'+hash(String(origin)+key)+':'+Math.floor(Date.now()/60000);
    const n=await redis('INCR',k);
    if(+n===1)await redis('EXPIRE',k,120);
    if(+n>max)fail(429,'יותר מדי בקשות. נסו שוב בעוד דקה.');
  }
  const activeEvent=id=>get(db('music_events').select('*').eq('id',id).maybeSingle());
  const pending=(p,r)=>r.filter(x=>x.plan_id===p.id&&!p.content.decisions?.[x.id]);
  const safe=p=>{const {link_hash,...rest}=p;return {...rest,shared:!!link_hash}};
  async function update(row,patch){
    const saved=await get(db(table).update({...patch,updated_at:now(),version:row.version+1})
      .eq('id',row.id).eq('version',row.version).select().maybeSingle());
    if(!saved)fail(409,'הלו״ז השתנה במכשיר אחר. טענו מחדש לפני שמירה.');
    return safe(saved);
  }
  async function publicApi(req,res,json){
    if(!service||req.method!=='POST')fail(404);
    const body=await readJson(req);
    const send=body.message!==undefined;
    await limit('public:'+String(req.socket.remoteAddress),150);
    if(!/^[a-f0-9]{64}$/.test(typeof body.token==='string'?body.token:''))fail(404,'הקישור אינו פעיל.');
    const digest=hash(body.token);
    await limit(digest+(send?'send':'view'),send?5:60);
    const row=await get(db(table).select('*').eq('link_hash',digest).is('recycled_at',null).maybeSingle());
    const event=row&&await activeEvent(row.event_id);
    if(!event)fail(404,'הקישור אינו פעיל.');
    const view=publicView(event,row.content);
    const accepts=row.accepts&&!row.locked;
    if(!send)return json(res,200,{...view,accepts});
    if(!accepts)fail(403,'הלו״ז סגור לעדכונים.');
    const message=typeof body.message==='string'&&body.message.trim();
    if(!message||message.length>2000||body.stage&&!view.stages.some(s=>s.id===body.stage))fail();
    const fingerprint=hash(JSON.stringify([row.id,body.stage||null,message]));
    const request=await get(db('music_requests').insert({plan_id:row.id,source_hash:digest,message,stage_id:body.stage||null,fingerprint}).select('id').single());
    await signaturePush.music(row.event_id,request.id,false).catch(()=>{});
    return json(res,200,{ok:true});
  }
  const days=async()=>(await get(db('music_settings').select('days').single())).days;
  async function reminders(){
    if(!service||!redis)return;
    const today=day(),through=new Date(Date.parse(today)+(await days())*86400000).toISOString().slice(0,10);
    const events=await get(db('music_events').select('id,date').gte('date',today).lte('date',through));
    if(!events.length)return;
    const rows=await get(db(table).select('event_id,content').is('recycled_at',null).in('event_id',events.map(e=>e.id)));
    for(const e of events){
      const p=rows.find(r=>r.event_id===e.id)?.content;
      if(!p||p.status<6||p.status===6&&p.stages.some(s=>s.enabled&&s.pending))
        await signaturePush.music(e.id,e.date,true);
    }
  }
  if(service&&redis&&process.env.RENDER==='true'){
    const tick=()=>reminders().catch(()=>console.warn('Music reminder check unavailable'));
    setInterval(tick,3600000).unref();
    setTimeout(tick,15000).unref();
  }
  async function admin(req,res,json,actor){
    if(!service)fail(503,'חיבור השרת אינו זמין.');
    if(req.method==='GET'){
      const [plans,requests,files,lead]=await Promise.all([all(table),all('music_requests','id,plan_id,message,stage_id,created_at'),all('music_files'),days()]);
      return json(res,200,{days:lead,plans:plans.map(p=>({...safe(p),inbox:pending(p,requests),files:files.filter(f=>f.plan_id===p.id)}))});
    }
    if(req.method!=='POST')fail(405);
    const b=await readJson(req,{limit:2097152});
    const answer=v=>json(res,200,v);
    if(b.action==='days'){
      if(!Number.isInteger(b.days)||b.days<0||b.days>365)fail();
      await get(db('music_settings').update({days:b.days}).eq('id',true));
      return answer({ok:true});
    }
    if(b.action==='create'){
      const template=typeof b.template==='string'?b.template.trim():null;
      if(!uuid(b.id)||!valid(b.content)||template&&template.length>120)fail();
      if(!template&&(!uuid(b.event)||!await activeEvent(b.event)))fail(404,'אירוע לא זמין.');
      const content=fresh(b.content.stages);
      content.auto=b.content.auto;
      if(!template)content.prefs=b.content.prefs;
      const row=await get(db(table).insert({id:b.id,content,template_name:template||null,event_id:template?null:b.event}).select().single());
      return answer(safe(row));
    }
    if(!uuid(b.id))fail();
    if(b.action==='sync'){
      const meta=await get(db(table).select('id,version,recycled_at').eq('id',b.id).maybeSingle());
      if(!meta||meta.recycled_at)return answer({removed:true});
      if(meta.version===b.version)return answer({unchanged:true});
      const next=await get(db(table).select('*').eq('id',b.id).maybeSingle());
      if(!next||next.recycled_at)return answer({removed:true});
      return answer({row:safe(next)});
    }
    const row=await get(db(table).select('*').eq('id',b.id).maybeSingle());
    if(!row)fail(404);
    if(b.version!==row.version)fail(409,'גרסה חדשה נשמרה. טענו מחדש כדי למנוע דריסה.');
    if(b.action==='trash')return answer(await update(row,{recycled_at:now(),link_hash:null,accepts:false}));
    const event=row.event_id&&await activeEvent(row.event_id);
    if(row.event_id&&!event)fail(409,'שחזרו תחילה את האירוע והלקוח.');
    if(b.action==='restore')return answer(await update(row,{recycled_at:null}));
    if(row.recycled_at)fail(409);
    if(b.action==='save'){
      if(row.locked||!valid(b.content))fail(409,'בדקו נעילה, קישורים, משך וזמני שירים.');
      return answer(await update(row,{content:{...b.content,decisions:row.content.decisions,live:row.content.live}}));
    }
    if(!event)fail();
    if(b.action==='live'){
      if(!b.live||typeof b.live.done!=='object'||!b.live.done||!Number.isSafeInteger(b.live.since)||
        !row.content.stages.some(s=>s.enabled&&s.id===b.live.id)||
        !Object.values(b.live.done).every(x=>['skip','done'].includes(x)))fail();
      const content={...row.content,live:b.live,status:b.live.finished?8:7};
      if(b.stages&&!row.locked){
        content.stages=b.stages;
        if(!valid(content))fail();
      }
      return answer(await update(row,{content}));
    }
    if(b.action==='lock')return answer(await update(row,{locked:!row.locked,accepts:false,
      content:{...row.content,status:row.locked?1:6}}));
    if(b.action==='revoke')return answer(await update(row,{link_hash:null,accepts:false}));
    if(b.action==='share'){
      const token=randomBytes(32).toString('hex');
      const result=await update(row,{link_hash:hash(token),accepts:!row.locked&&b.accepts===true,
        content:{...row.content,status:row.content.status<=3?(b.accepts?3:2):row.content.status}});
      return answer({...result,url:origin+'/admin/music-share.html#'+token});
    }
    if(b.action==='decision'){
      if(row.locked||!uuid(b.request)||row.content.decisions?.[b.request])fail(409);
      const item=await get(db('music_requests').select('*').eq('plan_id',row.id).eq('id',b.request).single());
      const content=row.content;
      if(b.approve){
        const stage=content.stages.find(s=>s.enabled&&s.id===item.stage_id);
        if(stage)stage.notes=[stage.notes,item.message].filter(Boolean).join('\n');
        else content.prefs.requests=[content.prefs.requests,item.message].filter(Boolean).join('\n');
      }
      content.decisions[item.id]=b.approve?'approved':'rejected';
      content.status=5;
      return answer(await update(row,{content}));
    }
    const bucket=service.storage.from('tamano-music');
    if(b.action==='pdf'||b.action==='file'){
      let bytes;
      if(b.action==='file'){
        if(!uuid(b.file))fail();
        const f=await get(db('music_files').select('*').eq('id',b.file).eq('plan_id',row.id).single());
        bytes=Buffer.from(await (await get(bucket.download(row.id+'/'+f.id+'.pdf'))).arrayBuffer());
        if(hash(bytes)!==f.digest)fail(500);
      }else{
        await limit('pdf:'+actor,12);
        const o=b.options||{};
        if(!row.content.stages.some(s=>s.enabled&&(!o.ids||o.ids.includes(s.id))))fail(400,'בחרו לפחות שלב אחד.');
        bytes=await musicPDF(event,row.content,o);
        if(b.preview===true&&!b.archive){
          const pages=await previewPages(bytes).catch(()=>[]);
          return answer({pages,pdf:bytes.toString('base64')});
        }
        if(b.archive){
          const id=randomUUID();
          await get(bucket.upload(row.id+'/'+id+'.pdf',bytes,{contentType:'application/pdf',upsert:false}));
          await get(db('music_files').insert({id,plan_id:row.id,version:row.version,internal:o.internal===true,
            filename:filename(event,o.internal===true),digest:hash(bytes)}));
        }
      }
      res.writeHead(200,{'Content-Type':'application/pdf','Cache-Control':'private, no-store'});
      return res.end(bytes);
    }
    fail();
  }
  return {admin,publicApi,reminders};
}