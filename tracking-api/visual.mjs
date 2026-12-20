import { publicFeed } from './public-feed.mjs';

const pages = ['index.html','shop.html','product.html','lookbook.html','contact.html','track.html'];
const fields = ['logo','favicon','announcement','instagram','x','tiktok','homeLink','shopLink','lookbookLink','contactEmail','newsletter','heading','introduction','hero','desktopImage','heroButton','heroImage','releases','releaseTitle','releaseLink','releaseKicker','slide2','slide3','slide4','slide5','slide6','slide7'];
const isObject = v => v && typeof v==='object' && !Array.isArray(v);
function check(ok, error='Invalid storefront draft.') {
  if(!ok) throw Object.assign(new Error(error),{status:400});
}
function keys(obj,allowed) {
  check(isObject(obj) && Object.keys(obj).every(k=>allowed.includes(k)));
}
function string(value,length) {
  check(value===undefined || (typeof value==='string' && value.length<=length),'A text field is too long or invalid.');
}
function url(value,image=false) {
  string(value,2048);
  if(!value)return;
  let parsed;
  try { parsed=new URL(value,'https://store.example/'); } catch {}
  check(parsed && (['https:','http:'].includes(parsed.protocol)||(!image && parsed.protocol==='mailto:')), 'Use a website address, email link or relative file path.');
}
function validateFields(group) {
  keys(group,fields);
  for(const f of Object.values(group)){
    keys(f,['text','src','href','padding','hidden','color','backgroundColor','font']);
    string(f.text,500);
    url(f.src,true);url(f.href);
    for(const key of ['color','backgroundColor'])if(key in f)check(/^#[0-9a-f]{6}$/i.test(f[key]));
    if('font' in f)check(['Inherit','Anton','system-ui','Georgia','monospace'].includes(f.font));
    if('padding' in f)check(Number.isInteger(f.padding)&&f.padding>=0&&f.padding<=120);
    if('hidden' in f)check(typeof f.hidden==='boolean');
  }
}

export function validateDesign(value){
  keys(value,['version','global','pages']);
  check(value.version===1 && Buffer.byteLength(JSON.stringify(value))<=65536,'Keep the design under 64 KB. Use image URLs.');
  validateFields(value.global);
  keys(value.pages,pages);
  for(const [name,p] of Object.entries(value.pages)){
    keys(p,['title','description','fields','blocks','order','reverse']);
    string(p.title,160);string(p.description,400);
    if('reverse' in p)check(typeof p.reverse==='boolean');
    if('fields' in p)validateFields(p.fields);
    const ids=new Set(name==='index.html'?['hero','releases']:[]);
    const blocks=p.blocks??[];
    check(Array.isArray(blocks)&&blocks.length<=20,'Use up to 20 campaigns per page.');
    for(const b of blocks){
      keys(b,['id','title','body','label','url']);
      check(typeof b.id==='string' && /^[a-z0-9-]{8,64}$/i.test(b.id) && !ids.has(b.id));
      ids.add(b.id);string(b.title,160);string(b.body,1600);string(b.label,80);url(b.url);
    }
    if('order' in p)check(Array.isArray(p.order)&&p.order.length===ids.size&&p.order.every(id=>ids.delete(id)));
  }
}

export function mountVisual(app,pool,auth,origin){
  const route='/api/admin/studio/design';
  const live=publicFeed(async()=>{
    const {rows:[row]}=await pool.query('SELECT published FROM studio_design WHERE id=1');
    return {content:row.published};
  });
  app.get('/api/storefront',live.serve);
  app.get(route,auth,async(req,res)=>{
    const {rows:[row]}=await pool.query('SELECT draft,published,version,history FROM studio_design WHERE id=1');
    res.set('Cache-Control','no-store').json({...row,origin});
  });
  app.put(route,auth,async(req,res)=>{
    const {action,version,content}=req.body||{};
    check(['draft','publish'].includes(action)&&Number.isSafeInteger(version)&&version>=0);
    validateDesign(content);
    // Snapshot the previous live design and replace it in one version-checked write.
    const publish=action==='publish';
    const {rows:[row]}=await pool.query(
      'UPDATE studio_design SET version=version+1, draft=$1::jsonb, '+
      "history=CASE WHEN $2 THEN (jsonb_build_array(jsonb_build_object('content',published,'at',now())) || history) - 20 ELSE history END, "+
      'published=CASE WHEN $2 THEN $1::jsonb ELSE published END WHERE id=1 AND version=$3 RETURNING version,history',
      [JSON.stringify(content),publish,version]);
    if(!row)return res.status(409).json({error:'A newer draft exists. Export your changes before reopening the editor.'});
    if(publish)live.invalidate();
    res.set('Cache-Control','no-store').json({version:row.version,history:publish?row.history:undefined});
  });
}
