import {createHmac,timingSafeEqual} from 'node:crypto';
import {read,ready,app,secret,version,headers} from '../_lib/instagram.mjs';

const scope='instagram_content_publish';
const validId=/^[0-9a-f-]{36}$/;
const numeric=/^\d{1,30}$/;
const mediaURL=/^https:\/\/crm\.djtamano\.co\.il\/admin\/review-story-media\/[a-f0-9]{64}\.jpg$/;
export function verifiedBody(body,sig,key,now=Date.now()){
 if(!key||key.length<32||!body||typeof body!=='object'||Array.isArray(body)||typeof sig!=='string'||! /^[a-f0-9]{64}$/.test(sig))return null;
 const {action,id,value,timestamp,nonce}=body;
 if(Object.keys(body).length!==5||!validId.test(id||'')||typeof value!=='string'||
  !Number.isSafeInteger(timestamp)||Math.abs(now-timestamp)>60000||! /^[a-f0-9]{32}$/.test(nonce||''))return null;
 if(!(['check','create','status','publish'].includes(action)))return null;
 if(action==='check'&&value!==''||action==='create'&&!mediaURL.test(value)||['status','publish'].includes(action)&&!numeric.test(value))return null;
 const payload={action,id,value,timestamp,nonce};
 const expected=createHmac('sha256',key).update(JSON.stringify(payload)).digest();
 return timingSafeEqual(expected,Buffer.from(sig,'hex'))?payload:null;
}
const fail=reason=>Object.assign(Error(reason),{reason});
async function graph(path,params,token,method='GET',fetchImpl=fetch){
 const url=new URL('https://graph.facebook.com/'+version+'/'+path);
 const body=new URLSearchParams(params);
 if(method==='GET')url.search=body;
 const response=await fetchImpl(url,{method,redirect:'error',signal:AbortSignal.timeout(8000),
  headers:{Authorization:'Bearer '+token,...(method==='POST'?{'Content-Type':'application/x-www-form-urlencoded'}:{})},
  ...(method==='POST'?{body}:{})});
 const result=await response.json().catch(()=>({}));
 const code=result.error?.code;
 if(code===190)throw fail('account_not_connected');
 if(code===10||code>=200&&code<300)throw fail('permission_required');
 if(!response.ok||result.error)throw fail('api_error');
 return result;
}
export async function performStory(payload,record,{fetchImpl=fetch}={}){
 if(!record||!numeric.test(record.id||'')||!record.token||record.expires&&record.expires<Date.now())throw fail('account_not_connected');
 const {action,value}=payload;
 if(action==='check'){
  const {data}=await graph('debug_token',{input_token:record.token},app+'|'+secret,'GET',fetchImpl);
  if(!data?.is_valid||String(data.app_id)!==String(app))throw fail('account_not_connected');
  if(!Array.isArray(data.scopes)||!data.scopes.includes(scope))throw fail('permission_required');
  const result=await graph(record.id,{fields:'username'},record.token,'GET',fetchImpl);
  if(result.username?.toLowerCase()!=='dj_tamano1')throw fail('account_not_connected');
  return {ok:true};
 }
 if(action==='create'){
  const result=await graph(record.id+'/media',{media_type:'STORIES',image_url:value},record.token,'POST',fetchImpl);
  if(!numeric.test(result.id||''))throw fail('api_error');
  return {ok:true,container:result.id};
 }
 if(action==='status'){
  const result=await graph(value,{fields:'status_code'},record.token,'GET',fetchImpl);
  if(!['IN_PROGRESS','FINISHED','ERROR','EXPIRED','PUBLISHED'].includes(result.status_code))throw fail('api_error');
  return {ok:true,status:result.status_code};
 }
 const result=await graph(record.id+'/media_publish',{creation_id:value},record.token,'POST',fetchImpl);
 if(!numeric.test(result.id||''))throw fail('api_error');
 return {ok:true,mediaId:result.id};
}
export default async function handler(req,res){
 headers(res);
 if(req.method!=='POST')return res.status(405).json({ok:false});
 const key=process.env.REVIEW_STORY_BRIDGE_SECRET?.trim();
 if(!ready||!key||key.length<32)return res.status(503).json({ok:false,reason:'not_configured'});
 let body=req.body;
 if(typeof body==='string'){if(body.length>2048)return res.status(400).json({ok:false});try{body=JSON.parse(body)}catch{return res.status(400).json({ok:false})}}
 const payload=verifiedBody(body,req.headers['x-review-story-signature'],key);
 if(!payload)return res.status(403).json({ok:false});
 try{return res.status(200).json(await performStory(payload,await read()))}
 catch(e){return res.status(409).json({ok:false,reason:['permission_required','account_not_connected','api_error'].includes(e.reason)?e.reason:'api_error'})}
}
