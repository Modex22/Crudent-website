// Run from the repository: node tracking-api/test/cms-browser.mjs
// Requires the root Playwright dev dependency and its Chromium browser.
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {chromium} from 'playwright';
import {mountCatalog} from '../catalog.mjs';
import {mountStudio} from '../studio.mjs';
import {adminSessions} from '../admin-sessions.mjs';

const db=new PGlite(),app=express();
const publicDir=fileURLToPath(new URL('../public/',import.meta.url));
await db.exec(await readFile(new URL('../schema.sql',import.meta.url),'utf8'));
await db.exec(await readFile(new URL('../catalog.sql',import.meta.url),'utf8'));
app.use(express.json());
const sessions=adminSessions(db,{email:'owner@example.test',passwordHash:'test',secret:'test'});
const auth=async(req,res,next)=>(req.get('Authorization')==='Bearer browser-test'||await sessions.authenticate(req))?next():res.status(401).json({error:'Sign in required'});
app.post('/api/admin/login',async(req,res)=>{await sessions.issue(req,res);res.json({email:'owner@example.test'});});
app.post('/api/admin/logout',auth,async(req,res)=>{await sessions.revoke(req,res);res.json({ok:true});});
app.get('/api/admin/me',auth,(_req,res)=>res.json({email:'owner@example.test'}));
app.get('/api/admin/tracking',auth,(_req,res)=>res.json({records:[]}));
app.get('/api/admin/lookbook',auth,(_req,res)=>res.json({submissions:[]}));
for(const [url,file] of Object.entries({'tracking':'admin.html','tracking.js':'admin.js','tracking.css':'admin.css','lookbook.js':'lookbook.js','sw.js':'studio/sw.js'}))app.get('/admin/'+url,(_req,res)=>res.sendFile(join(publicDir,file)));
app.use('/admin/studio-assets',express.static(join(publicDir,'studio')));
app.use('/admin/ace',express.static(fileURLToPath(new URL('../node_modules/ace-builds/src-min-noconflict/',import.meta.url))));
mountCatalog(app,db,auth,'http://localhost');
mountStudio(app,db,auth,{shipping:[],channels:['card'],serviceFee:0,maintenance:false,emailFooter:''},'http://localhost',(_req,_res,next)=>next());
app.use(express.static(fileURLToPath(new URL('../../',import.meta.url))));
app.use((err,_req,res,_next)=>res.status(err.status||500).json({error:err.message}));
const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
const base='http://127.0.0.1:'+server.address().port;
const request=(url,options={})=>fetch(base+url,{...options,headers:{Authorization:'Bearer browser-test','Content-Type':'application/json',...options.headers}});
const artifacts=join(tmpdir(),'crudent-cms-checks');await mkdir(artifacts,{recursive:true});
let browser;
try {
  assert.equal((await fetch(base+'/api/admin/studio/analytics')).status,401);
  assert.equal((await request('/api/admin/studio/analytics?days=1')).status,400);
  await db.query(`INSERT INTO checkout_orders(id,reference,email,items,subtotal,total,status,paid_at)
    VALUES('00000000-0000-4000-8000-000000000001','demo-order','test@example.test',
    '[{"handle":"tee","title":"Crudent Tee","q":2,"total":5000000}]',5000000,5200000,'success',now())`);
  const product={title:'Crudent Tee',images:['images/tee.webp'],variants:[{o:['m','Black'],p:2500000,w:null,s:5,en:true},{o:['m','Red'],p:2500000,w:null,s:5,en:true}]};
  let saved=await (await request('/api/admin/products/tee',{method:'PUT',body:JSON.stringify({version:0,action:'publish',product})})).json();
  assert.ok(saved.published);
  browser=await chromium.launch();
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const requests=[];
  page.on('request',r=>requests.push(new URL(r.url()).pathname));
  await page.goto(base+'/admin/tracking');
  await page.locator('#loginEmail').fill('owner@example.test');await page.locator('#loginPassword').fill('test-password-only');
  await page.locator('#loginForm button').click();await page.locator('#studioBody .metrics').waitFor();
  assert.deepEqual(requests.filter(url=>url.startsWith('/api/admin/') && !['/api/admin/me','/api/admin/login','/api/admin/studio/overview'].includes(url)),[]);
  assert.ok(!requests.includes('/admin/ace/ace.js'));
  await page.locator('#trackingTab').click();
  await page.locator('#recordCount').filter({hasText:'0 tracking records'}).waitFor();
  assert.equal(requests.filter(url=>url==='/api/admin/tracking').length,1);
  const state=await page.context().storageState();
  const remembered=state.cookies.find(cookie=>cookie.name==='crudent_admin_session');
  assert.ok(remembered.httpOnly && remembered.expires>Date.now()/1000+29*86400);
  assert.equal(remembered.sameSite,'Strict');
  const reopenedContext=await browser.newContext({storageState:state});
  const reopened=await reopenedContext.newPage();await reopened.goto(base+'/admin/tracking');
  await reopened.locator('#studioBody .metrics').waitFor();await reopenedContext.close();
  await page.evaluate(()=>document.fonts.ready);
  assert.ok(await page.evaluate(()=>document.fonts.check('16px Anton')));
  for(const width of [375,390,768,1440]){
    await page.setViewportSize({width,height:900});
    for(const tab of ['Overview','Analytics','Products','Tracking','Fan lookbook','Media','Settings']){
      await page.getByRole('button',{name:tab,exact:true}).click();
      if(tab==='Products')await page.locator('#productList .record-button').first().click();
      if(tab==='Analytics')await page.locator('.sales-chart').waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),width+'px overflow on '+tab);
    }
    await page.getByRole('button',{name:'Analytics',exact:true}).click();await page.locator('.sales-chart').waitFor();
    await page.screenshot({path:join(artifacts,'analytics-'+width+'.png'),fullPage:true});
  }
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Products',exact:true}).click();await page.locator('#productList .record-button').first().click();
  assert.equal(await page.locator('[data-field="colorway"]').first().inputValue(),'Black');
  await page.locator('[name="soldOut"]').check();
  await page.locator('#productForm button[value="draft"]').click();
  await page.getByText('Draft saved.',{exact:true}).waitFor();
  assert.equal((await (await request('/api/catalog/products')).json()).products[0].available,true);
  await page.locator('#productForm button[value="publish"]').click();
  await page.getByText('Product published.',{exact:true}).waitFor();
  let published=(await (await request('/api/catalog/products')).json()).products[0];
  assert.equal(published.available,false);assert.ok(published.variants.every(v=>!v.a));
  assert.equal(published.variants[0].s,5);
  await page.screenshot({path:join(artifacts,'product-390.png'),fullPage:true});
  await page.locator('[name="soldOut"]').uncheck();
  await page.locator('#productForm button[value="publish"]').click();await page.getByText('Product published.',{exact:true}).waitFor();
  published=(await (await request('/api/catalog/products')).json()).products[0];
  assert.equal(published.available,true);assert.deepEqual(published.options,['Size','Colorway']);
  await page.getByRole('button',{name:'Sign out',exact:true}).click();
  await page.locator('#loginPanel').waitFor({state:'visible'});
  await page.reload();await page.locator('#loginMessage').filter({hasText:'Sign in required'}).waitFor();
  assert.equal(await page.locator('#adminApp').isVisible(),false);
  const shop=await browser.newPage({viewport:{width:390,height:844}});
  // Keep this test entirely local; never contact the production API or send payments.
  await shop.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/api/catalog/products')return route.fulfill({json:{products:[published]}});
    if(url.origin!==base||route.request().resourceType()==='media')return route.abort();
    return route.continue();
  });
  await shop.goto(base+'/product.html?handle=tee');
  await shop.getByRole('radio',{name:'Red',exact:true}).click();
  const red=published.variants.find(v=>v.o[1]==='Red');
  assert.equal(await shop.locator('#variantId').inputValue(),red.id);
  await shop.locator('#addForm [name="add"]').click();
  assert.equal(await shop.evaluate(()=>JSON.parse(localStorage.getItem('h8-cart'))[0].id),red.id);
  await shop.goto(base+'/shop.html');
  await shop.locator('[data-quick="add"]').click();
  await shop.getByLabel('M / Black',{exact:true}).check();
  await shop.locator('.quick-product-submit').click();
  assert.equal(await shop.evaluate(()=>JSON.parse(localStorage.getItem('h8-cart')).length),2);
  published={...published,soldOut:true,available:false,variants:published.variants.map(v=>({...v,a:false}))};
  await shop.goto(base+'/shop.html');
  await shop.locator('[data-quick="add"][disabled]').waitFor();
  assert.equal(await shop.locator('.sold').count(),1);
  assert.equal(await shop.evaluate(()=>JSON.parse(localStorage.getItem('h8-cart')).length),0);
  await shop.goto(base+'/product.html?handle=tee');
  await shop.locator('#addForm [name="add"][disabled]').waitFor();
  assert.equal(await shop.locator('#scarce').isVisible(),false);
  assert.deepEqual(errors,[]);
  console.log('PASS: authenticated analytics, responsive tabs at 4 widths, local font, draft/publish, colorways, sold-out/reopen, logout, storefront color selection, quick add and sold-out controls. Screenshots: '+artifacts);
} finally {
  await browser?.close();await new Promise(resolve=>server.close(resolve));await db.close();
}
