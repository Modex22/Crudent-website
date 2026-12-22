import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {mountSubscribers} from '../subscribers.mjs';

test('subscriber storage validates, persists, deduplicates, and protects the admin list', async t => {
  const directory=await mkdtemp(join(tmpdir(),'crudent-subscribers-'));
  let db=new PGlite(directory),server;
  try {
    const schema=await readFile(new URL('../schema.sql',import.meta.url),'utf8');
    await db.exec(schema);await db.exec(schema);
    const app=express();app.use(express.json());
    const admin=(req,res,next)=>req.get('Authorization')==='Bearer test-admin'?next():res.status(401).json({error:'Sign in required'});
    // The production module receives the existing database-backed IP limiter.
    const limit=(req,res,next)=>req.get('X-Test-Limited')?res.status(429).json({error:'Too many attempts'}):next();
    mountSubscribers(app,db,admin,limit);
    app.use((error,_req,res,_next)=>res.status(500).json({error:'Storage unavailable'}));
    server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
    const base='http://127.0.0.1:'+server.address().port;
    const post=(body,headers={})=>fetch(base+'/api/newsletter/subscribe',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
    const list=async(query='')=>(await fetch(base+'/api/admin/subscribers'+query,{headers:{Authorization:'Bearer test-admin'}})).json();
    await t.test('invalid inputs, absent consent, honeypots and limited requests cannot create subscribers',async()=>{
      for(const email of ['',null,[], 'bad@', 'a'.repeat(250)+'@example.test'])assert.equal((await post({email,consent:true})).status,400);
      for(const consent of [undefined,false,'true'])assert.equal((await post({email:'valid@example.test',consent})).status,400);
      assert.equal((await post({email:'bot@example.test',consent:true,website:'bot'})).status,200);
      assert.equal((await post({email:'limited@example.test',consent:true},{'X-Test-Limited':'1'})).status,429);
      assert.equal((await list()).total,0);
    });
    await t.test('signup without email configuration normalizes and deduplicates concurrently',async()=>{
      const responses=await Promise.all(Array.from({length:4},()=>post({email:' Owner@Example.test ',consent:true,page:'/index.html'})));
      for(const response of responses)assert.deepEqual(await response.json(),{ok:true});
      const result=await list();assert.equal(result.total,1);assert.equal(result.subscribed,1);
      const row=result.subscribers[0];assert.equal(row.email,'owner@example.test');assert.equal(row.source_page,'/index.html');assert.ok(row.created_at);
      assert.equal((await db.query('SELECT consent_text FROM newsletter_subscribers')).rows[0].consent_text,'Sign up for CRUDENT email updates.');
    });
    await t.test('private list and unsubscribe require authentication; search treats SQL characters literally',async()=>{
      assert.equal((await fetch(base+'/api/admin/subscribers')).status,401);
      const id=(await list()).subscribers[0].id;
      assert.equal((await fetch(base+'/api/admin/subscribers/'+id+'/unsubscribe',{method:'POST'})).status,401);
      assert.equal((await list('?q=OWNER')).matching,1);
      assert.equal((await list('?q='+encodeURIComponent("%' OR 1=1 --"))).matching,0);
      const unsubscribe=key=>fetch(base+'/api/admin/subscribers/'+key+'/unsubscribe',{method:'POST',headers:{Authorization:'Bearer test-admin'}});
      assert.equal((await unsubscribe('invalid')).status,400);assert.equal((await unsubscribe('9999')).status,404);
      assert.equal((await unsubscribe(id)).status,200);
      const before=(await list()).subscribers[0].unsubscribed_at;
      await post({email:'owner@example.test',consent:true,page:'/shop.html'});
      assert.equal((await unsubscribe(id)).status,200);
      const after=await list();assert.equal(after.subscribed,0);assert.equal(after.subscribers[0].unsubscribed_at,before);
      assert.equal(after.subscribers[0].source_page,'/index.html');
    });
    await t.test('pagination covers the full list and storage survives reopening the database',async()=>{
      await db.query(`INSERT INTO newsletter_subscribers(email,consent_text) SELECT 'person'||n||'@example.test','test consent' FROM generate_series(1,52) n`);
      const first=await list(),second=await list('?page=2');
      assert.equal(first.total,53);assert.equal(first.subscribers.length,50);assert.equal(second.subscribers.length,3);
      assert.equal(new Set([...first.subscribers,...second.subscribers].map(row=>row.id)).size,53);
      for(const page of ['0','-1','NaN','1.5','1000001'])assert.equal((await fetch(base+'/api/admin/subscribers?page='+page,{headers:{Authorization:'Bearer test-admin'}})).status,400);
      await db.close();db=new PGlite(directory);await db.exec(schema);
      assert.equal((await db.query('SELECT count(*)::int AS count FROM newsletter_subscribers')).rows[0].count,53);
    });
    await t.test('a database failure is an error, never a successful signup',async()=>{
      // The mounted handler retains the closed connection from before reopening.
      assert.equal((await post({email:'failure@example.test',consent:true})).status,500);
    });
  } finally {
    if(server)await new Promise(resolve=>server.close(resolve));
    await db.close();await rm(directory,{recursive:true,force:true});
  }
});
