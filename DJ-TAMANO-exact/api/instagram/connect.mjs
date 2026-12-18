import { randomBytes } from 'node:crypto';
import { headers,ready,redirect,app,config,version } from '../_lib/instagram.mjs';
export default function handler(req,res) {
  headers(res);
  if(req.method !== 'GET') return res.status(405).end();
  if(!ready) return res.status(503).send('Instagram configuration pending');
  const state = randomBytes(32).toString('hex');
  res.setHeader('Set-Cookie','__Host-igstate='+state+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600');
  const params = new URLSearchParams({client_id:app,config_id:config,redirect_uri:redirect,response_type:'code',state});
  res.redirect(302,'https://www.facebook.com/'+version+'/dialog/oauth?'+params);
}