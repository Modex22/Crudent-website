import express from 'express';
import {randomUUID,createHash} from 'node:crypto';
import {gitState} from './studio-git.mjs';
import {mountVisual} from './visual.mjs';
import {mountAnalytics} from './analytics.mjs';
import {audioType,mountMusic,musicTypes,saveAudio,serveMedia} from './music.mjs';
const invalid=message=>Object.assign(new Error(message),{status:400});
export async function storeSettings(pool,defaults){
  const {rows:[row]}=await pool.query('SELECT value,version FROM studio_settings WHERE id=1');
  const saved=row?.value||{};
  const savedShipping=Array.isArray(saved.shipping)?saved.shipping:[];
  const migrateZeroRates=saved.shippingRatesVersion!==1;
  return {
    ...defaults,
    ...saved,
    shipping:defaults.shipping.map(rate=>{
      const current=savedShipping.find(item=>item.key===rate.key);
      const useDefault=migrateZeroRates&&current?.kobo===0;
      return {...rate,kobo:useDefault?rate.kobo:Number.isSafeInteger(current?.kobo)&&current.kobo>=0?current.kobo:rate.kobo};
    }),
    shippingRatesVersion:1,
    version:row?.version||0
  };
}
export function mountStudio(app,pool,auth,defaults,origin,limit){
  mountVisual(app,pool,auth,origin);
  mountAnalytics(app,pool,auth);
  mountMusic(app,pool,auth);
  const root='/api/admin/studio';
  app.get(root+'/overview',auth,async(req,res)=>{
    const {rows:[stats]}=await pool.query(`SELECT
      (SELECT coalesce(sum(total),0) FROM checkout_orders WHERE status='success') revenue,
      (SELECT count(*) FROM checkout_orders WHERE status='success') paid,
      (SELECT count(*) FROM checkout_orders WHERE status IN ('initialized','pending')) pending_payment,
      (SELECT count(*) FROM tracking_records WHERE status NOT IN ('Delivered','Cancelled')) pending_delivery,
      (SELECT count(*) FROM tracking_records WHERE status='Delivered') delivered,
      (SELECT count(*) FROM catalog_products WHERE published IS NOT NULL) products,
      (SELECT coalesce(sum((v->>'s')::bigint),0) FROM catalog_products CROSS JOIN LATERAL jsonb_array_elements(published->'variants') v WHERE (v->>'en')::boolean) stock`);
    const {rows:activity}=await pool.query(`SELECT * FROM (
      SELECT updated_at AS at, 'Product · ' || (draft->>'title') AS label FROM catalog_products
      UNION ALL SELECT created_at, 'Shipment · ' || status FROM tracking_history
      UNION ALL SELECT received_at, 'GitHub push · ' || left(sha,8) FROM studio_pushes
      UNION ALL SELECT updated_at, 'Fan photo · ' || status FROM lookbook_submissions
    ) a ORDER BY at DESC LIMIT 10`);
    res.json({stats,activity,git:gitState(),origin,apiDeployment:process.env.RAILWAY_DEPLOYMENT_ID||null});
  });
  app.get(root+'/orders',auth,async(req,res)=>{
    const q=String(req.query.q||'').slice(0,160);
    const {rows}=await pool.query(`SELECT o.reference,o.status,o.total,o.currency,o.created_at,o.items,o.customer,t.tracking_number FROM checkout_orders o LEFT JOIN tracking_records t ON t.order_reference=o.reference
    WHERE o.reference ILIKE '%'||$1||'%' OR o.email ILIKE '%'||$1||'%' ORDER BY o.created_at DESC LIMIT 100`,[q]);
    res.json(rows);
  });
  app.get(root+'/settings',auth,async(req,res)=>res.json(await storeSettings(pool,defaults)));
  app.put(root+'/settings',auth,async(req,res)=>{
    const {shipping,channels,serviceFee,maintenance,emailFooter,version}=req.body;
    if(!Array.isArray(shipping)||!Array.isArray(channels)||!channels.length||channels.some(v=>!['card','bank_transfer'].includes(v))||typeof maintenance!=='boolean'||typeof emailFooter!=='string'||emailFooter.length>1000) throw invalid('Invalid store settings.');
    const amount=v=>Number.isSafeInteger(v)&&v>=0&&v<=100000000;
    const rates=defaults.shipping.map(r=>({...r,kobo:shipping.find(x=>x.key===r.key)?.kobo}));
    if(!amount(serviceFee)||rates.some(r=>!amount(r.kobo))) throw invalid('Fees must be whole amounts in kobo.');
    const data=JSON.stringify({shipping:rates,serviceFee,maintenance,emailFooter,channels,shippingRatesVersion:1});
    const result=version===0?await pool.query('INSERT INTO studio_settings VALUES(1,$1,1) ON CONFLICT DO NOTHING',[data]):
      await pool.query('UPDATE studio_settings SET value=$1,version=version+1 WHERE id=1 AND version=$2',[data,version]);
    if(!result.rowCount)return res.status(409).json({error:'Settings changed. Reload before saving.'});
    res.json(await storeSettings(pool,defaults));
  });
  app.get(root+'/media',auth,async(req,res)=>{
    const {rows}=await pool.query(`SELECT id,name,folder,mime,coalesce('/api/catalog/images/'||image_id,'/api/media/'||id) AS url FROM studio_media ORDER BY created_at DESC`);
    res.json(rows);
  });
  app.post(root+'/media',auth,limit,express.raw({type:['image/jpeg','image/png','image/webp','video/mp4','application/octet-stream',...Object.keys(musicTypes)],limit:'20mb'}),async(req,res)=>{
    const b=req.body,rawMime=req.get('content-type'),name=String(req.query.name||'Upload').slice(0,120),folder=String(req.query.folder||'Library').slice(0,80);
    const mime=audioType(name,rawMime);
    if(mime.startsWith('audio/')){
      await saveAudio(pool,b,mime,name,folder);
      return res.sendStatus(201);
    }
    if(!Buffer.isBuffer(b)||b.length<16)throw invalid('Choose a JPG, PNG, WebP, MP4 or audio file.');
    const signatures={'image/png':b.subarray(0,8).toString('hex')==='89504e470d0a1a0a','image/jpeg':b.subarray(0,3).toString('hex')==='ffd8ff','image/webp':b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP','video/mp4':b.toString('ascii',4,8)==='ftyp'};
    if(!signatures[mime]) throw invalid('File format does not match its contents.');
    let image=null;
    if(mime.startsWith('image/')){
      if(b.length>5242880)throw invalid('Images must be under 5 MB.');
      const r=await pool.query('INSERT INTO catalog_images(id,digest,mime,bytes) VALUES($1,$2,$3,$4) ON CONFLICT(digest) DO UPDATE SET digest=excluded.digest RETURNING id',[randomUUID(),createHash('sha256').update(b).digest('hex'),mime,b]);
      image=r.rows[0].id;
    }
    await pool.query('INSERT INTO studio_media(id,name,folder,mime,bytes,image_id) VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),name,folder,mime,image?null:b,image]);
    res.sendStatus(201);
  });
  app.get('/api/media/:id',async(req,res)=>{
    if(!/^[\da-f-]{36}$/i.test(req.params.id))return res.sendStatus(404);
    const {rows:[file]}=await pool.query('SELECT mime,bytes FROM studio_media WHERE id=$1 AND bytes IS NOT NULL',[req.params.id]);
    if(!file)return res.sendStatus(404);
    if(file.mime.startsWith('audio/'))return serveMedia(file,req,res);
    res.set('Cache-Control','public, max-age=31536000, immutable').type(file.mime).send(file.bytes);
  });
}
