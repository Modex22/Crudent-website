import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {productDraft} from '../catalog.mjs';
import {analyticsSQL} from '../analytics.mjs';

const variant = (size='m',color='') => ({o:[size,color],p:2500000,w:null,s:4,en:true});
const input = variants => ({title:'Crudent Tee',images:['images/tee.webp'],variants});

test('size-only products stay compatible; colorways can share a size', () => {
  const legacy=productDraft(input([variant()]),'tee');
  assert.deepEqual(legacy.options,['Size']);
  assert.deepEqual(legacy.variants[0].o,['m']);
  const colors=productDraft(input([variant('m','Black'),variant('m','Red')]),'tee');
  assert.deepEqual(colors.options,['Size','Colorway']);
  assert.equal(new Set(colors.variants.map(v=>v.id)).size,2);
  assert.equal(colors.available,true);
  assert.throws(()=>productDraft(input([variant('M','Black'),variant('m','black')]),'tee'),/unique size and colorway/);
  assert.throws(()=>productDraft(input([variant('m','Black'),variant('l')]),'tee'),/Fill every colorway/);
});

test('custom color picker values persist for named colorways and must agree across sizes', () => {
  const colors = productDraft(input([
    {...variant('m','Midnight'),colorHex:'#123ABC'},
    {...variant('l','Midnight'),colorHex:'#123abc'},
    variant('m','Red')
  ]),'tee');
  assert.deepEqual(colors.variants.map(v=>v.colorHex),['#123abc','#123abc',undefined]);
  assert.throws(()=>productDraft(input([{...variant('m','Midnight'),colorHex:'bad'}]),'tee'),/valid color/);
  assert.throws(()=>productDraft(input([{...variant('m','Midnight'),colorHex:'#123456'},{...variant('l','Midnight'),colorHex:'#654321'}]),'tee'),/same color picker/);
  const inherited = productDraft(input([variant('m','Midnight'),{...variant('l','Midnight'),colorHex:'#123abc'}]),'tee');
  assert.deepEqual(inherited.variants.map(v=>v.colorHex),['#123abc','#123abc']);
});

test('colorway galleries are ordered, scoped to a named color and independent of size', () => {
  const item = input([variant('m','Red'),variant('l','Red'),variant('m','Blue')]);
  const photos = ['images/red-back.webp','images/red-front.webp'];
  const draft = productDraft({...item,colorwayImages:{Red:[...photos,photos[0]]}},'tee');
  assert.deepEqual(draft.colorwayImages,{red:photos});
  assert.deepEqual(draft.images,item.images);
  assert.deepEqual(productDraft(item,'tee',draft).colorwayImages,{red:photos});
  assert.deepEqual(productDraft({...item,colorwayImages:{}},'tee',draft).colorwayImages,{});
  assert.deepEqual(productDraft(input([variant('m','Blue')]),'tee',draft).colorwayImages,{});
  for(const colorwayImages of [{Green:photos},{Red:['https://outside.test/photo.jpg']},{Red:Array(13).fill(photos[0])},{Red:'bad'},null]){
    assert.throws(()=>productDraft({...item,colorwayImages},'tee'),{status:400});
  }
});

test('sold-out toggle preserves stock and IDs, and reopening respects individual availability', () => {
  const original=productDraft(input([variant('m','Black'),{...variant('l','Black'),s:0},{...variant('xl','Black'),en:false}]),'tee');
  const edit=p=>({...p,variants:p.variants.map(v=>({...v,w:v.w??null}))});
  const sold=productDraft({...edit(original),soldOut:true},'tee',original);
  assert.equal(sold.available,false);
  assert.ok(sold.variants.every(v=>!v.a));
  assert.equal(sold.variants[0].s,4);
  assert.equal(sold.variants[0].id,original.variants[0].id);
  const reopened=productDraft({...edit(sold),soldOut:false},'tee',sold);
  assert.deepEqual(reopened.variants.map(v=>v.a),[true,false,false]);
  const {soldOut,...legacyEdit}=edit(sold);
  assert.equal(productDraft(legacyEdit,'tee',sold).soldOut,true);
});

test('analytics runs against PostgreSQL: empty periods, totals, units, exclusions and Lagos boundaries', async () => {
  const db=new PGlite();
  try {
    await db.exec(await readFile(new URL('../schema.sql',import.meta.url),'utf8'));
    const report=async days=>(await db.query(analyticsSQL,[days])).rows[0].analytics;
    const empty=await report(7);
    assert.equal(empty.orders,0);assert.equal(empty.revenue,0);assert.equal(empty.daily.length,7);
    assert.deepEqual(empty.topProducts,[]);
    async function order(reference,status,total,units,age=0,currency='NGN') {
      await db.query(`INSERT INTO checkout_orders(id,reference,email,items,subtotal,total,status,currency,created_at,paid_at)
        VALUES($1,$2,'test@example.test',$3,$4,$5,$6,$7,now()-$8::int*interval '1 day',now()-$8::int*interval '1 day')`,
        [randomUUID(),reference,JSON.stringify([{handle:'tee',title:'Crudent Tee',q:units,total:total-10000}]),total-10000,total,status,currency,age]);
    }
    await order('one','success',500000,2);
    await order('two','success',300000,1);
    await order('unpaid','pending',900000,6);
    await order('reversed','reversed',900000,6);
    await order('foreign','success',900000,6,0,'USD');
    await order('old','success',200000,1,10);
    const week=await report(7);
    assert.equal(week.revenue,800000);assert.equal(week.productSales,780000);
    assert.equal(week.orders,2);assert.equal(week.averageOrder,400000);assert.equal(week.units,3);
    assert.equal(week.topProducts[0].units,3);assert.equal(week.daily.at(-1).revenue,800000);
    assert.equal(week.payments.find(p=>p.status==='pending').count,1);
    assert.equal((await report(30)).orders,3);assert.equal((await report(90)).daily.length,90);
    // Lagos midnight, which is still the previous UTC date, belongs to day one.
    await db.query(`UPDATE checkout_orders SET paid_at=(($1::date)::timestamp AT TIME ZONE 'Africa/Lagos') WHERE reference='old'`,[week.from]);
    const boundary=await report(7);assert.equal(boundary.daily[0].revenue,200000);
    await db.query(`UPDATE checkout_orders SET paid_at=paid_at-interval '1 second' WHERE reference='old'`);
    assert.equal((await report(7)).orders,2);
  } finally {await db.close();}
});
