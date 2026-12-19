import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createHandler} from '../request-handler.mjs';

test('CRM music routes enforce authentication and same-origin writes', async t=>{
  for(const name of ['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SECRET_KEY']) delete process.env[name];
  const server=http.createServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  server.on('request',createHandler({origin}));
  for(const path of ['music-share.html','music-offline.html','music.mjs']){
    const r=await fetch(origin+'/admin/'+path);
    assert.equal(r.status,200,path);
    await r.text();
  }
  for(const path of ['music','snapshot','receipts/report','quotes']){
    const r=await fetch(origin+'/admin/api/'+path);
    assert.equal(r.status,401,path);
    await r.text();
  }
  const r=await fetch(origin+'/admin/api/music',{method:'POST',headers:{Origin:'https://other.invalid','Content-Type':'application/json'},body:'{}'});
  assert.equal(r.status,403);
});