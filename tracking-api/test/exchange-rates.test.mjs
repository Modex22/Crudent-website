import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {exchangeRates, fetchRates} from '../exchange-rates.mjs';

const day = 86400000;
const start = Date.UTC(2026,11,20,10);
const rows = Object.entries({USD:0.00071,GBP:0.00056,EUR:0.00067,CAD:0.00104,GHS:0.0085})
  .map(([quote,rate])=>({quote,rate,base:'NGN',date:'2026-12-20'}));

test('rates reject partial, invalid or expired provider responses', async()=>{
  for(const data of [rows.slice(1),rows.map(r=>({...r,rate:0})),rows.map(r=>({...r,base:'USD'})),rows.map(r=>({...r,date:'2026-11-01'}))]){
    await assert.rejects(fetchRates(async()=>Response.json(data),start));
  }
});

test('shared daily rate cache survives restarts, retries outages and expires old quotes',async()=>{
  const db=new PGlite();
  let now=start,calls=0,offline=false;
  const request=async url=>{
    calls++;
    assert.equal(new URL(url).searchParams.get('base'),'NGN');
    if(offline)return new Response('',{status:503});
    return Response.json(rows.map(r=>({...r,date:new Date(now).toISOString().slice(0,10)})));
  };
  let serve=exchangeRates(db,request,()=>now);
  async function read(){
    const res={code:200,status(n){this.code=n;return this;},set(k,v){this[k]=v;return this;},json(body){this.body=body;}};
    await serve({},res);
    return res;
  }
  try {
    await db.exec(await readFile(new URL('../schema.sql',import.meta.url),'utf8'));
    const results=await Promise.all([read(),read(),read()]);
    assert.equal(calls,1);
    assert.equal(results[0].body.rates.GHS,0.0085);
    assert.match(results[0]['Cache-Control'],/max-age=86400/);
    serve=exchangeRates(db,request,()=>now);
    now+=day-1000;
    assert.equal((await read()).body.asOf,'2026-12-20');
    assert.equal(calls,1);
    now+=1000;
    assert.equal((await read()).body.asOf,'2026-12-21');
    assert.equal(calls,2);
    offline=true;
    now+=day;
    assert.equal((await read()).body.asOf,'2026-12-21');
    assert.match((await read())['Cache-Control'],/max-age=900/);
    assert.equal(calls,3);
    now+=day*7;
    assert.equal((await read()).code,503);
    offline=false;
    now+=900000;
    assert.equal((await read()).code,200);
    assert.equal(calls,5);
  } finally {await db.close();}
});
