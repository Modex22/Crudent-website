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
import {exchangeRates} from '../exchange-rates.mjs';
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
const storefront='https://store.example.test';
mountCatalog(app,db,auth,storefront);
let rateRequests=0;
app.get('/api/rates',exchangeRates(db,async()=>{
  rateRequests++;
  return Response.json(Object.entries({USD:0.0008,GBP:0.0006,EUR:0.0007,CAD:0.001,GHS:0.008})
    .map(([quote,rate])=>({quote,rate,base:'NGN',date:new Date().toISOString().slice(0,10)})));
}));
mountStudio(app,db,auth,{shipping:[],channels:['card'],serviceFee:0,maintenance:false,emailFooter:''},storefront,(_req,_res,next)=>next());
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
  const product={title:'Crudent Tee',images:['images/hero-desktop.webp'],variants:[{o:['m','Black'],p:2500000,w:null,s:5,en:true},{o:['m','Red'],p:2500000,w:null,s:5,en:true}]};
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
  // Use the actual storefront and a distinct origin, without calling Railway or GitHub.
  const localConfig=(await readFile(new URL('../../js/config.js',import.meta.url),'utf8')).replaceAll('https://tracking-api-production-c89e57af.up.railway.app',base);
  const routeStore=async route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/js/config.js')return route.fulfill({contentType:'text/javascript',body:localConfig});
    if(url.origin===base && url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/admin/')){
      const response=await route.fetch();
      return route.fulfill({response,headers:{...response.headers(),'access-control-allow-origin':'*'}});
    }
    if(url.origin===base)return route.continue();
    if(url.origin!==storefront||route.request().resourceType()==='media')return route.abort();
    const response=await route.fetch({url:base+url.pathname+url.search});
    return route.fulfill({response});
  };
  await page.route('**/*',routeStore);
  const editor=page.locator('.ve'),preview=page.frameLocator('.ve iframe');
  const openEditor=async()=>{
    await page.locator('[data-studio="Editor"]').click();
    await editor.getByRole('button',{name:/Shop all button/}).waitFor({timeout:16000});
  };
  assert.equal(await page.evaluate(()=>typeof window.createVisualEditor),'function');
  // Simulate a missed script on the first load and exercise the on-demand retry.
  await page.evaluate(()=>delete window.createVisualEditor);
  await openEditor();
  await page.screenshot({path:join(artifacts,'editor.png')});
  await editor.getByRole('button',{name:/Shop all button/}).click();
  assert.equal(await editor.getByText('Mobile',{exact:true}).getAttribute('aria-pressed'),'true');
  await editor.getByText('Sections',{exact:true}).click();
  await preview.locator('.hero-cta').click();
  const input=editor.getByLabel('Text',{exact:true});
  await input.fill('Shop the drop');
  await preview.getByText('Shop the drop',{exact:true}).waitFor();
  await editor.getByLabel('Undo',{exact:true}).click();
  assert.equal((await input.inputValue()).toLowerCase(),'shop all');
  await editor.getByLabel('Redo',{exact:true}).click();
  await editor.getByText('Sections',{exact:true}).click();
  await editor.getByLabel('Move New release up').click();
  await editor.getByText('+ Add campaign').click();
  await editor.getByLabel('Heading',{exact:true}).fill('Sample drop');
  await editor.getByText('Save draft',{exact:true}).click();
  await editor.getByText('Draft saved privately').waitFor();
  assert.equal((await (await fetch(base+'/api/storefront')).json()).content,null);
  assert.equal((await fetch(base+'/api/admin/studio/design')).status,401);
  await page.reload();await page.locator('#studioBody .metrics').waitFor();
  await openEditor();
  await editor.getByText('Mobile',{exact:true}).click();
  await preview.getByText('Sample drop',{exact:true}).waitFor();
  assert.equal(await preview.locator('main > #newRelease + #hero').count(),1);
  page.once('dialog',d=>d.accept());
  await editor.getByText('Publish',{exact:true}).click();
  await editor.getByText(/Published ·/).waitFor();
  const live=async()=>(await (await fetch(base+'/api/storefront')).json()).content;
  assert.equal((await live()).pages['index.html'].fields.heroButton.text,'Shop the drop');
  const customer=await browser.newPage();
  await customer.route('**/*',routeStore);
  await customer.setViewportSize({width:390,height:844});
  await customer.goto(storefront+'/index.html',{waitUntil:'domcontentloaded'});
  await customer.locator('.hero-cta').filter({hasText:'Shop the drop'}).waitFor({timeout:9000});
  await customer.close();
  const putDesign=content=>request('/api/admin/studio/design',{method:'PUT',body:JSON.stringify({action:'publish',version:0,content})});
  assert.equal((await putDesign(await live())).status,409);
  const invalid=await live();
  invalid.pages['index.html'].fields.heroButton.href='javascript:bad()';
  assert.equal((await putDesign(invalid)).status,400);
  await page.setViewportSize({width:375,height:812});
  await editor.getByText('Mobile',{exact:true}).click();
  await editor.getByText('History',{exact:true}).click();
  await editor.getByText('Restore backup',{exact:false}).first().click();
  await preview.locator('.hero-cta').filter({hasText:/shop all/i}).waitFor();
  assert.equal((await live()).pages['index.html'].fields.heroButton.text,'Shop the drop');
  assert.ok(await editor.evaluate(el=>el.scrollWidth<=innerWidth+1));
  await page.screenshot({path:join(artifacts,'editor-mobile.png')});
  for(const path of ['shop.html','product.html','contact.html','track.html','lookbook.html']){
    await editor.getByLabel('Page',{exact:true}).selectOption(path);
    await preview.locator('[data-studio-field="logo"]').first().waitFor({state:'attached',timeout:15000}).catch(error=>{
      throw new Error('Preview failed on '+path+' ('+page.frames().at(-1).url()+') '+errors.join(', '),{cause:error});
    });
    if(path==='product.html')await preview.locator('#addForm[data-handle="tee"]').waitFor({timeout:10000});
  }
  page.once('dialog',d=>d.accept());
  await editor.getByLabel('Exit editor').click();
  await page.locator('#studioBody .metrics').waitFor();
  assert.ok(!requests.includes('/api/admin/studio/repo'));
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
  assert.deepEqual(await page.locator('[data-field="colorway"]').evaluateAll(inputs=>inputs.map(input=>input.value)),['Black','Red']);
  assert.deepEqual(await page.locator('[data-field="color"]').evaluateAll(inputs=>inputs.map(input=>input.value)),['#000000','#ff0000']);
  assert.equal(await page.locator('[data-field="size"]').count(),1);
  const originalIds=await page.locator('.product-variant').evaluateAll(rows=>rows.map(row=>row.dataset.id));
  const colorGallery=page.locator('.color-photos').nth(1);
  const files=[1,2,3].map(n=>fileURLToPath(new URL('../../slides/'+n+'.webp',import.meta.url)));
  const chooser=page.waitForEvent('filechooser');
  await colorGallery.getByText('+ Add photos',{exact:true}).click();
  await (await chooser).setFiles(files);
  await colorGallery.getByText(/Photos added/).waitFor({timeout:10000});
  const colorSources=()=>colorGallery.locator('img').evaluateAll(imgs=>imgs.map(img=>img.getAttribute('src')));
  const [front,back]=await colorSources();
  await colorGallery.getByLabel('Remove photo 3').click();
  await colorGallery.getByLabel('Move photo 2 earlier').click();
  assert.deepEqual(await colorSources(),[back,front]);
  assert.equal(await page.locator('.color-photos').first().locator('img').count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await colorGallery.evaluate(el=>el.scrollIntoView({block:'center'}));
  await page.screenshot({path:join(artifacts,'color-photos.png')});
  await page.locator('#addProductSize').click();
  await page.locator('[data-field="size"]').nth(1).fill('l');
  assert.deepEqual(await page.locator('.product-color-group').evaluateAll(groups=>groups.map(group=>group.querySelectorAll('.product-variant').length)),[2,2]);
  await page.locator('.product-color-group').nth(1).locator('[data-field="price"]').nth(1).fill('26000');
  await page.locator('.product-color-group').nth(1).locator('[data-field="stock"]').nth(1).fill('7');
  assert.equal(await page.locator('.product-color-group').nth(1).locator('[data-field="stock"]').nth(1).inputValue(),'7');
  await page.locator('[data-field="colorway"]').nth(1).fill('Crimson');
  await page.locator('[data-field="color"]').nth(1).evaluate(input=>{input.value='#a12345';input.dispatchEvent(new Event('input',{bubbles:true}));});
  assert.equal(await page.locator('[data-field="colorway"]').nth(1).inputValue(),'Crimson');
  await page.locator('#addProductColor').click();
  await page.locator('[data-field="colorway"]').nth(2).fill('Blue');
  assert.equal(await page.locator('.product-color-group').nth(1).locator('[data-field="stock"]').nth(1).inputValue(),'7');
  assert.deepEqual(await page.locator('.product-color-group').nth(2).locator('.product-variant-size').allTextContents(),['m','l']);
  assert.equal(await page.locator('.product-color-group').nth(2).locator('[data-field="stock"]').first().inputValue(),'');
  assert.equal(await page.locator('.product-color-group').nth(2).locator('[data-field="price"]').first().inputValue(),'25000');
  await page.locator('[name="soldOut"]').check();
  await page.locator('#productForm button[value="draft"]').click();
  await page.getByText('Draft saved.',{exact:true}).waitFor();
  assert.deepEqual(await colorSources(),[back,front]);
  assert.deepEqual((await (await request('/api/catalog/products')).json()).products[0].colorwayImages,{});
  assert.equal(await page.locator('[data-field="color"]').nth(1).inputValue(),'#a12345');
  assert.equal(await page.locator('.product-color-group').nth(1).locator('[data-field="stock"]').nth(1).inputValue(),'7');
  assert.deepEqual(await page.locator('.product-color-group').evaluateAll(groups=>groups.slice(0,2).map(group=>group.querySelector('.product-variant').dataset.id)),originalIds);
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
  assert.deepEqual(published.colorwayImages,{crimson:[back,front]});
  assert.deepEqual(published.variants.filter(v=>v.o[1]==='Crimson').map(v=>[v.o[0],v.colorHex,v.s]),[['m','#a12345',5],['l','#a12345',7]]);
  assert.deepEqual(published.variants.filter(v=>v.o[1]==='Blue').map(v=>v.o[0]),['m','l']);
  await page.getByRole('button',{name:'Remove colorway Blue',exact:true}).click();
  await page.getByRole('button',{name:'Remove size l',exact:true}).click();
  assert.deepEqual(await page.locator('.product-color-group').evaluateAll(groups=>groups.map(group=>group.querySelectorAll('.product-variant').length)),[1,1]);
  await page.getByRole('button',{name:'Remove colorway Crimson',exact:true}).click();
  assert.deepEqual(await page.locator('[data-field="colorway"]').evaluateAll(inputs=>inputs.map(input=>input.value)),['Black']);
  await page.getByRole('button',{name:'Remove colorway Black',exact:true}).click();
  assert.equal(await page.locator('[data-field="colorway"]').count(),0);
  await page.getByRole('button',{name:'+ New product',exact:true}).click();
  assert.equal(await page.locator('[data-field="size"]').count(),1);
  await page.getByRole('button',{name:'Remove size s',exact:true}).click();
  assert.equal(await page.locator('[data-field="size"]').count(),1);
  await page.locator('#productList .record-button').first().click();
  assert.equal(await page.locator('[data-field="colorway"]').count(),3);
  await page.getByRole('button',{name:'Sign out',exact:true}).click();
  await page.locator('#loginPanel').waitFor({state:'visible'});
  await page.reload();await page.locator('#loginMessage').filter({hasText:'Sign in required'}).waitFor();
  assert.equal(await page.locator('#adminApp').isVisible(),false);
  const shop=await browser.newPage({viewport:{width:390,height:844}});
  // Keep this test entirely local; never contact the production API or send payments.
  await shop.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/js/config.js')return route.fulfill({contentType:'text/javascript',body:localConfig});
    if(url.pathname==='/api/catalog/products')return route.fulfill({json:{products:[published]}});
    if(url.origin!==base||route.request().resourceType()==='media')return route.abort();
    return route.continue();
  });
  await shop.goto(base+'/product.html?handle=tee');
  await shop.getByRole('radio',{name:'Crimson',exact:true}).waitFor();
  assert.equal(await shop.locator('#gal img').first().getAttribute('src'),product.images[0]);
  await shop.getByRole('radio',{name:'Crimson',exact:true}).click();
  const gallerySources=()=>shop.locator('#gal img').evaluateAll(imgs=>imgs.map(img=>img.src));
  assert.deepEqual(await gallerySources(),[base+back,base+front]);
  assert.equal(await shop.locator('#dots i').count(),2);
  await shop.getByRole('radio',{name:'Blue',exact:true}).click();
  assert.deepEqual(await gallerySources(),[base+'/'+product.images[0]]);
  await shop.getByRole('radio',{name:'Crimson',exact:true}).click();
  await shop.reload();
  await shop.locator('#gal img.img-ld').first().waitFor({timeout:8000});
  assert.deepEqual(await gallerySources(),[base+back,base+front]);
  assert.ok(await shop.locator('#gal img').first().evaluate(img=>img.naturalWidth>0));
  const red=published.variants.find(v=>v.o[1]==='Crimson'&&v.o[0]==='m');
  assert.equal(await shop.locator('#variantId').inputValue(),red.id);
  await shop.locator('#addForm [name="add"]').click();
  assert.equal(await shop.locator('.cd-pic img').first().getAttribute('src'),base+back);
  assert.equal(await shop.evaluate(()=>JSON.parse(localStorage.getItem('h8-cart'))[0].id),red.id);
  await shop.goto(base+'/checkout.html');
  assert.equal(await shop.locator('.co-line img').first().getAttribute('src'),base+back);
  await shop.goto(base+'/shop.html');
  assert.equal(rateRequests,0);
  const chooseCurrency=code=>shop.locator('#curSel').evaluate((el,value)=>{
    el.value=value;
    el.dispatchEvent(new Event('change',{bubbles:true}));
  },code);
  const price=shop.locator('.card [data-cents]').first();
  await price.waitFor();
  for(const [code,expected] of [['USD','$20.00'],['GBP','£15.00'],['EUR','€17.50'],['CAD','CA$25.00'],['GHS','GH₵200.00']]){
    await chooseCurrency(code);
    await price.filter({hasText:expected}).waitFor({timeout:5000});
  }
  await shop.reload();
  await price.filter({hasText:'GH₵200.00'}).waitFor({timeout:5000});
  assert.equal(rateRequests,1);
  await chooseCurrency('NGN');
  assert.ok((await price.innerText()).includes('25,000'));
  await shop.locator('[data-quick="add"]').click();
  await shop.getByLabel('M / Crimson',{exact:true}).check();
  assert.equal(await shop.locator('.quick-product-summary img').getAttribute('src'),base+back);
  await shop.getByLabel('M / Black',{exact:true}).check();
  assert.equal(await shop.locator('.quick-product-summary img').getAttribute('src'),product.images[0]);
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
  await shop.goto(base+'/lookbook.html');
  await shop.getByRole('heading',{name:'CRUDENT GALLERY'}).waitFor();
  assert.equal(await shop.locator('a[href="lookbook.html"]').filter({hasText:'CRUDENT GALLERY'}).count(),2);
  for(const width of [320,390,1280]){
    await shop.setViewportSize({width,height:820});
    assert.ok(await shop.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await shop.screenshot({path:join(artifacts,'gallery-'+width+'.png')});
  }
  const publishColors=colorwayImages=>request('/api/admin/products/colors-only',{method:'PUT',body:JSON.stringify({
    action:'publish',version:0,product:{...product,images:[],colorwayImages}
  })});
  assert.equal((await publishColors({black:[front]})).status,400);
  assert.equal((await publishColors({black:[front],red:['/api/catalog/images/00000000-0000-4000-8000-000000000001']})).status,400);
  assert.ok((await publishColors({black:[front],red:[back,front]})).ok);
  const colorsOnly=(await (await request('/api/catalog/products')).json()).products.find(p=>p.handle==='colors-only');
  assert.deepEqual(colorsOnly.images,[front]);
  assert.deepEqual(errors,[]);
  console.log('PASS: authenticated analytics, responsive tabs at 4 widths, local font, draft/publish, colorways, sold-out/reopen, logout, storefront color selection, quick add and sold-out controls. Screenshots: '+artifacts);
} finally {
  await browser?.close();await new Promise(resolve=>server.close(resolve));await db.close();
}
