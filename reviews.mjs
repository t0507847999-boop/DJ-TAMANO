import {createHmac,createHash} from 'node:crypto';
const hash = token => createHash('sha256').update(token).digest('hex');
const noticeText='בשליחת ההמלצה אתם מסכימים שניתן יהיה לשתף אותה באתר וברשתות החברתיות של DJ TAMANO';
export function safeReview(text){
  if(typeof text!=='string')return false;
  const clean=text.normalize('NFKC').replace(/\p{Cf}/gu,'');
  // Count across punctuation, spaces and line breaks, including non-ASCII digits.
  return (clean.match(/\p{N}/gu)||[]).length<6 &&
    !/(?:@|https?:|www\.|[\p{L}\d-]+\s*\.\s*(?:com|org|net|co|il|me|io|app|info|biz|dev|ישראל)\b|[a-z0-9-]+\.[a-z]{2,}\b|טלפון|נייד|כתובת|מיקוד|תיבת דואר|ליצירת קשר|צרו קשר|אינסטגרם|טלגרם|פייסבוק|מספר זהות|מספר חברה|רחוב|אימייל|דוא["״']?ל|וואטסאפ|ווטסאפ|תעודת זהות|(?:^|\s)(?:ח[.״"']פ|ת[.״"']ז|רח['׳]|טל[:׳'])|whatsapp|e-?mail|phone|instagram|telegram|facebook|mailto:|tel:|\[at\]|\(at\))/iu.test(clean);
}
export function reviews({service,origin,signaturePush,readJson,secret}) {
  async function call(op,p={}) {
    const {data,error}=await service.rpc('tamano_reviews',{op,p});
    if(error) throw error;
    return data;
  }
  async function remind(){
    for(const id of await call('due')) await signaturePush.review(id,'due');
  }
  if(service && signaturePush && process.env.RENDER) {
    const run=()=>remind().catch(()=>console.error('Review reminder check failed'));
    run();
    setInterval(run,900000).unref();
  }
  return async (req,res,path,json)=>{
    const fail=()=>json(res,409,{message:'הקישור אינו תקף או שהפעולה כבר בוצעה.'});
    if(!service) return json(res,503,{message:'השירות אינו זמין'});
    if(path==='/admin/feed'){
      if(req.method!=='GET') return json(res,405,{});
      res.setHeader('Access-Control-Allow-Origin','https://dj-tamano.vercel.app');
      res.setHeader('Cache-Control','no-store');
      return json(res,200,(await call('feed')).filter(safeReview));
    }
    if(path==='/admin/api/reviews' && req.method==='GET') return json(res,200,await call('list'));
    if(req.method!=='POST'||req.headers.origin!==origin) return fail();
    const {op,id,customer,token,body,notice,visible}=await readJson(req);
    if(path==='/admin/feedback'){
      if(typeof token!=='string'||!/^[-_a-zA-Z0-9]{43}$/.test(token)||typeof body!=='string'||!body.trim()||body.length>1200||notice!==noticeText) return fail();
      if(!safeReview(body)) return json(res,422,{});
      const event=await call('submit_notice',{digest:hash(token),body:body.trim(),notice});
      if(!event) return fail();
      await signaturePush?.review(event,'received').catch(()=>console.error('Review push failed'));
      return json(res,200,{ok:true});
    }
    if(path!=='/admin/api/reviews'||!/^[-a-f0-9]{36}$/.test(id)) return fail();
    if(op==='invite' && /^[-a-f0-9]{36}$/.test(customer)){
      const key=createHmac('sha256',secret).update('review-v1:'+id+':'+customer).digest('base64url');
      if(await call(op,{id,customer,digest:hash(key)})) return json(res,200,{url:origin+'/admin/thanks.html#'+key});
    }
    if(op==='sent' && await call(op,{id})) return json(res,200,{ok:true});
    if(op==='manage' && typeof visible==='boolean'){
      if(visible){
        const row=(await call('list')).find(r=>r.id===id);
        if(!row?.consent)return fail();
        if(!safeReview(row.body))return json(res,422,{message:'לא ניתן לפרסם המלצה עם פרטי קשר או מספרי זיהוי.'});
      }
      if(await call(op,{id,visible}))return json(res,200,{ok:true});
    }
    return fail();
  };
}