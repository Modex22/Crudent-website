import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {readFile} from 'node:fs/promises';
import {once} from 'node:events';
import {publicFeed} from '../public-feed.mjs';
import {mountCatalog} from '../catalog.mjs';

async function listen(t,app){
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const base='http://127.0.0.1:'+server.address().port;
  return (path,options)=>fetch(base+path,options);
}

test('repeated catalog reads share one query, compress and revalidate with an ETag',async t=>{
  const seed=JSON.parse(await readFile(new URL('../catalog-seed.json',import.meta.url),'utf8'));
  const app=express();
  let reads=0;
  mountCatalog(app,{async query(){
    reads++;
    return {rows:seed.map(published=>({published}))};
  }},()=>{},'');
  const request=await listen(t,app);
  const path='/api/catalog/products';
  const responses=await Promise.all(Array.from({length:10},()=>request(path)));
  assert.equal(reads,1);
  const first=responses[0];
  assert.match(first.headers.get('cache-control'),/^public, max-age=1[0-5], must-revalidate$/);
  assert.equal(first.headers.get('content-encoding'),'gzip');
  assert.match(first.headers.get('vary'),/Accept-Encoding/);
  for(const response of responses)assert.deepEqual((await response.json()).products,seed);
  const unchanged=await request(path,{cache:'default',headers:{'if-none-match':first.headers.get('etag'),'cache-control':'max-age=0'}});
  assert.equal(unchanged.status,304);
  assert.equal(await unchanged.text(),'');
  const plain=await request(path,{headers:{'accept-encoding':'identity'}});
  assert.equal(plain.headers.get('content-encoding'),null);
  assert.deepEqual((await plain.json()).products,seed);
  assert.equal(reads,1);
});

test('a failed read can retry, and moderation during a pending read discards old data',async t=>{
  let calls=0,finish,started;
  const pending=new Promise(resolve=>{started=resolve;});
  const feed=publicFeed(async()=>{
    calls++;
    if(calls===1)throw new Error('unavailable');
    if(calls===2)return new Promise(resolve=>{finish=resolve;started();});
    return {photos:[]};
  });
  const app=express();
  app.get('/photos',feed.serve);
  app.use((_err,_req,res,_next)=>res.sendStatus(503));
  const request=await listen(t,app);
  assert.equal((await request('/photos')).status,503);
  const reading=request('/photos');
  await pending;
  feed.invalidate();
  finish({photos:['removed']});
  assert.deepEqual(await (await reading).json(),{photos:[]});
  assert.equal(calls,3);
});
