import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {audioFormat,builtinMusic} from '../music.mjs';
import {mountStudio} from '../studio.mjs';

const m4a=Buffer.from([0,0,0,28,102,116,121,112,77,52,65,32,0,0,2,0,77,52,65,32,105,115,111,109,105,115,111,50]);
const mp3=Buffer.from([73,68,51,4,0,0,0,0,0,0,255,251,144,100,0,0,0,0]);

test('music selects bundled or uploaded audio and streams uploaded files safely',async()=>{
  const db=new PGlite();
  let server;
  try{
    await db.exec(await readFile(new URL('../schema.sql',import.meta.url),'utf8'));
    await db.exec(await readFile(new URL('../catalog.sql',import.meta.url),'utf8'));
    const app=express();
    app.use(express.json());
    const auth=(req,res,next)=>req.get('authorization')==='Bearer test'?next():res.status(401).json({error:'Sign in'});
    mountStudio(app,db,auth,{shipping:[],channels:['card'],serviceFee:0,maintenance:false,emailFooter:''},'',(_req,_res,next)=>next());
    app.use((error,_req,res,_next)=>res.status(error.status||500).json({error:error.message}));
    server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
    const base='http://127.0.0.1:'+server.address().port;
    const request=(url,options={})=>fetch(base+url,options);
    const admin=(url,options={})=>request(url,{...options,headers:{Authorization:'Bearer test',...options.headers}});
    const selected=async()=>(await request('/api/music')).json();
    assert.deepEqual(await selected(),builtinMusic[0]);
    assert.equal((await request('/api/admin/studio/music')).status,401);
    assert.equal((await request('/api/admin/studio/media',{method:'POST',headers:{'Content-Type':'audio/mp4'},body:m4a})).status,401);
    assert.deepEqual((await (await admin('/api/admin/studio/music')).json()).options,builtinMusic);
    assert.equal((await admin('/api/admin/studio/music',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:'missing'})})).status,400);
    assert.equal((await admin('/api/admin/studio/media?name=bad.mp3',{method:'POST',headers:{'Content-Type':'audio/mpeg'},body:m4a})).status,400);
    assert.equal((await admin('/api/admin/studio/media?name=bad.m4a',{method:'POST',headers:{'Content-Type':'audio/mp4'},body:Buffer.alloc(24)})).status,400);
    assert.equal((await admin('/api/admin/studio/media?name=sample.m4a&folder=Music',{method:'POST',headers:{'Content-Type':'audio/x-m4a'},body:m4a})).status,201);
    assert.equal((await admin('/api/admin/studio/media?name=other.mp3',{method:'POST',headers:{'Content-Type':'audio/mpeg'},body:mp3})).status,201);
    const library=await (await admin('/api/admin/studio/music')).json();
    assert.equal(library.options.length,4);
    const track=library.options.find(track=>track.title==='sample.m4a');
    assert.equal(track.mime,'audio/mp4');
    assert.equal((await (await admin('/api/admin/studio/media')).json()).find(item=>item.id===track.id).folder,'Music');
    assert.equal((await admin('/api/admin/studio/music',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:track.id})})).status,200);
    assert.deepEqual(await selected(),track);
    assert.equal((await (await admin('/api/admin/studio/music')).json()).selected,track.id);
    const bytes=await request(track.url);
    assert.deepEqual(Buffer.from(await bytes.arrayBuffer()),m4a);
    assert.equal(bytes.headers.get('accept-ranges'),'bytes');
    assert.equal(bytes.headers.get('content-type'),'audio/mp4');
    const range=await request(track.url,{headers:{Range:'bytes=4-9'}});
    assert.equal(range.status,206);
    assert.equal(range.headers.get('content-range'),`bytes 4-9/${m4a.length}`);
    assert.deepEqual(Buffer.from(await range.arrayBuffer()),m4a.subarray(4,10));
    assert.equal((await request(track.url,{headers:{Range:'bytes=-4'}})).status,206);
    assert.equal((await request(track.url,{headers:{Range:'bytes=999-'}})).status,416);
    await admin('/api/admin/studio/music',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:'trapjump'})});
    assert.deepEqual(await selected(),builtinMusic[1]);
    assert.equal((await request('/api/media/00000000-0000-4000-8000-000000000000')).status,404);
  }finally{if(server)await new Promise(resolve=>server.close(resolve));await db.close();}
});

test('the bundled AUX MAN file and all storefront audio tags agree',async()=>{
  const file=await readFile(new URL('../../'+builtinMusic[0].url,import.meta.url));
  assert.equal(audioFormat(file,'audio/mpeg'),'audio/mpeg');
  assert.equal(audioFormat(await readFile(new URL('../../media/Osime, Luwa.Mp4 - AUX MAN.m4a',import.meta.url)),'audio/x-m4a'),'audio/mp4');
  assert.equal(audioFormat(mp3,'audio/mpeg'),'audio/mpeg');
  assert.throws(()=>audioFormat(Buffer.alloc(24),'audio/mp4'),/valid/);
  for(const name of ['index','shop','lookbook','contact','track','product','product-h8te-tee','product-h8te-tee-1','product-h8te-tee-2','product-h8te-tee-copy','product-m-g-h-g-tee','product-m-g-h-g-tee-2','product-m-g-h-g-tee-copy','product-m-g-h-g-tee-copy-1','product-m-g-h-g-tee-copy-2','product-m-g-h-g-tee-copy-3']){
    const html=await readFile(new URL('../../'+name+'.html',import.meta.url),'utf8');
    assert.ok(html.includes('src="'+builtinMusic[0].url+'"'),name);
    assert.ok(html.includes('class="np-t">AUX MAN'),name);
  }
});
