import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {test} from 'node:test';
import assert from 'node:assert/strict';

const source=await readFile(new URL('../admin/sw.mjs',import.meta.url),'utf8');
const id='55c40933-d934-4b58-9d95-8ac968640f20';
function worker(fail=false){
  const listeners={},notifications=[],windows=[],deleted=[],staticUrls=[];
  const self={location:new URL('https://crm.example/admin/sw.mjs'),
    addEventListener:(name,fn)=>listeners[name]=fn,skipWaiting:async()=>{},
    registration:{showNotification:async(title,options)=>notifications.push(options)},
    clients:{claim:async()=>{},openWindow:async url=>windows.push(url)}};
  const caches={keys:async()=>['other-cache','music-shell-v1'],
    open:async name=>({addAll:async requests=>{
      assert.equal(name,'music-shell-v2');
      if(fail)throw Error('network');
      for(const r of requests){assert.equal(r.cache,'no-store');staticUrls.push(r.url)}
    }}),delete:async name=>deleted.push(name)};
  runInNewContext(source,{self,caches,URL,Request,Response});
  async function emit(name,values={}){
    const tasks=[];
    listeners[name]({...values,waitUntil:t=>tasks.push(t)});
    await Promise.all(tasks);
  }
  return {emit,notifications,windows,deleted,staticUrls};
}
test('music cache update keeps other caches and falls back on failure',async()=>{
  const sw=worker();
  await sw.emit('install');await sw.emit('activate');
  assert.deepEqual(sw.deleted,['music-shell-v1']);
  assert.equal(sw.staticUrls.length,6);
  assert(sw.staticUrls.every(url=>!url.includes('/api/')&&!url.includes('.pdf')));
  const interrupted=worker(true);
  await interrupted.emit('activate');assert.deepEqual(interrupted.deleted,[]);
  await sw.emit('fetch',{request:new Request('https://crm.example/admin/api/music'),respondWith:()=>assert.fail()});
});
for(const [kind,payload,path] of [
  ['music',{music:id},'#music/'+id],['quote',{quoteId:id},'?quote='+id],
  ['contract',{contractId:id,version:1},'sign/?contract='+id],
  ['review',{review:id,kind:'due'},'#events/'+id],
  ['feedback',{review:id},'#reviews']
])test('notification and click: '+kind,async()=>{
  const sw=worker();
  await sw.emit('push',{data:{json:()=>payload}});
  assert.equal(sw.notifications.length,1);
  await sw.emit('notificationclick',{notification:{close(){},data:sw.notifications[0].data}});
  assert.deepEqual(sw.windows,['/admin/'+path]);
});
