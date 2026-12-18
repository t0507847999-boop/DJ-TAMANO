import {createHmac,createHash} from 'node:crypto';
const hash = token => createHash('sha256').update(token).digest('hex');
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
      return json(res,200,await call('feed'));
    }
    if(path==='/admin/api/reviews' && req.method==='GET') return json(res,200,await call('list'));
    if(req.method!=='POST'||req.headers.origin!==origin) return fail();
    const {op,id,customer,token,body,consent,approved,visible,position}=await readJson(req);
    if(path==='/admin/feedback'){
      if(typeof token!=='string'||!/^[-_a-zA-Z0-9]{43}$/.test(token)||typeof body!=='string'||!body.trim()||body.length>1200||typeof consent!=='boolean') return fail();
      const event=await call('submit',{digest:hash(token),body:body.trim(),consent});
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
    if(op==='manage' && typeof approved==='boolean' && typeof visible==='boolean' && (!visible||approved) && Number.isSafeInteger(position)
      && await call(op,{id,approved,visible,position})) return json(res,200,{ok:true});
    return fail();
  };
}