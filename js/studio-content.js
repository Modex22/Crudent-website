(() => {
  const page = () => location.pathname.split('/').pop() || 'index.html';
  const admin = new URL(window.CRUDENT_TRACKING_API_BASE || location.origin).origin;
  const preview = parent !== window && new URLSearchParams(location.search).has('studio');
  const shared = {
    logo:'.brand img', favicon:'link[rel=icon]', announcement:'.announcement-track > span, .announcement .sr-only',
    instagram:'.menu-socials a[aria-label=Instagram]', x:'.menu-socials a[aria-label=X]', tiktok:'.menu-socials a[aria-label=TikTok]',
    homeLink:'.hdr-nav a:nth-child(1)', shopLink:'.hdr-nav a:nth-child(2)', lookbookLink:'.hdr-nav a:nth-child(3)',
    contactEmail:'.foot-contact[data-h8-contact=email]', newsletter:'.foot-news h2'
  };
  const fields = {...shared, heading:'main h1:not(.seo-h1):not(.pdp-info h1)', introduction:'.track-intro',
    hero:'#hero', desktopImage:'.hero-desktop-image', heroButton:'.hero-cta', heroImage:'.hero-slide:first-child, .hero-slide:last-child',
    releases:'#newRelease', releaseTitle:'#newReleaseTitle', releaseLink:'.new-release-all',releaseKicker:'.new-release-kicker'};
  for(let i=2;i<=7;i++)fields['slide'+i]='.hero-slide:nth-child('+i+')';
  let design,selected,baseline;
  const original=new WeakMap();
  const send=payload=>parent.postMessage({...payload,page:page()},admin);
  function url(value,image=false){
    if(!value)return null;
    try{
      const u=new URL(value,location.href);
      if(['https:','http:'].includes(u.protocol)||(!image&&u.protocol==='mailto:'))return u.href;
    }catch{}
    return null;
  }
  const styles={color:'color',backgroundColor:'background-color',padding:'padding',font:'font-family',hidden:'display'};
  function bind(el,key,value,available){
    if(!original.has(el)){
      const attrs={},text=[...el.childNodes].find(n=>n.nodeType===3&&n.textContent.trim());
      if(text&&el.matches('a,h1,h2,p,.announcement-track > span,.announcement .sr-only')&&!el.querySelector('svg,img'))attrs.text=text.textContent;
      for(const k of ['src','href'])if(el.hasAttribute(k))attrs[k]=el.getAttribute(k);
      const before={};
      for(const prop of Object.values(styles))before[prop]=[el.style.getPropertyValue(prop),el.style.getPropertyPriority(prop)];
      original.set(el,{attrs,text,before,applied:{}});
    }
    const {attrs,text,before,applied}=original.get(el);
    if(preview){
      available[key]??=attrs;
      el.dataset.studioField=key;
    }
    if('text' in attrs&&('text' in value||applied.text)){
      text.textContent=value.text??attrs.text;
      applied.text='text' in value;
    }
    for(const k of ['src','href'])if(k in attrs&&(k in value||applied[k])){
      const target=url(value[k],k==='src')||attrs[k];
      if(el.getAttribute(k)!==target)el.setAttribute(k,target);
      applied[k]=k in value;
    }
    for(const [k,prop] of Object.entries(styles)){
      let v=value[k];
      if(k==='padding')v=Number.isInteger(v)?v+'px':null;
      else if(k==='hidden')v=v?'none':null;
      else if(k==='font')v=['Anton','system-ui','Georgia','monospace'].includes(v)?v:null;
      else if(!/^#[0-9a-f]{6}$/i.test(v))v=null;
      if(v)el.style.setProperty(prop,v,'important');
      else if(applied[k])el.style.setProperty(prop,...before[prop]);
      applied[k]=!!v;
    }
  }
  function highlight(scroll){
    document.querySelectorAll('[data-studio-selected]').forEach(el=>el.removeAttribute('data-studio-selected'));
    const matches=[...document.querySelectorAll('[data-studio-field]')].filter(el=>el.dataset.studioField===selected);
    matches.forEach(el=>el.dataset.studioSelected='');
    if(!scroll)return;
    const el=matches[0];
    if(el?.matches('.hero-slide')){
      const track=el.parentElement;
      track.style.animation='none';
      track.style.transform='translateX(-'+100*[...track.children].indexOf(el)/track.children.length+'%)';
    }
    el?.scrollIntoView({block:'center',inline:'nearest'});
  }
  function paint(){
    if(!design)return;
    const data=design.pages?.[page()]||{}, available={};
    for(const [key,selector] of Object.entries(fields)){
      const value=(key in shared?design.global:data.fields)?.[key]||{};
      for(const node of document.querySelectorAll(selector))bind(node,key,value,available);
    }
    const main=document.querySelector('main');
    if(!baseline||baseline.main!==main)baseline={main,title:document.title,description:document.querySelector('meta[name=description]')?.content};
    if(preview||data.title)document.title=data.title||baseline.title;
    const desc=document.querySelector('meta[name=description]');
    if(desc&&(preview||data.description))desc.content=data.description||baseline.description||'';
    if(main){
      for(const old of main.querySelectorAll('[data-studio-block]'))old.remove();
      const sections=new Map();
      const hero=main.querySelector('#hero'), releases=main.querySelector('#newRelease');
      if(hero?.parentElement===main&&releases?.parentElement===main){
        sections.set('hero',hero);sections.set('releases',releases);
      }
      for(const block of data.blocks||[]){
        const section=document.createElement('section');section.className='gutter page-wrap';section.dataset.studioBlock=block.id;
        if(preview)section.dataset.studioField=block.id;
        const h=document.createElement('h2');h.textContent=block.title||'';section.append(h);
        if(block.body){const p=document.createElement('p');p.textContent=block.body;p.style.whiteSpace='pre-line';section.append(p);}
        if(block.label && url(block.url)){const a=document.createElement('a');a.className='btn';a.href=url(block.url);a.textContent=block.label;section.append(a);}
        sections.set(block.id,section);
      }
      const order=data.order||(data.reverse?['releases','hero']:[]);
      if(preview||order.length||data.blocks?.length){
        const desired=[...new Set([...order,...sections.keys()])].map(id=>sections.get(id)).filter(Boolean);
        let next=null;
        for(const node of desired.reverse()){
          if(node.parentNode!==main || node.nextElementSibling!==next)main.insertBefore(node,next);
          next=node;
        }
      }
    }
    if(preview){
      highlight(false);
      send({type:'studio-fields',available,global:Object.keys(shared)});
    }
  }
  addEventListener('studio-navigation',paint);
  if(preview){
    const style=document.createElement('style');
    style.textContent='[data-studio-field]{cursor:crosshair!important} [data-studio-field]:hover{outline:2px dashed white;outline-offset:-3px} [data-studio-selected]{outline:2px solid #ff2525!important;outline-offset:-3px} .hero-track{animation-play-state:paused!important}';
    document.head.append(style);
    const audio=document.getElementById('bgm');
    if(audio){audio.muted=true;audio.pause();}
    window.addEventListener('click',e=>{
      e.preventDefault();e.stopImmediatePropagation();
      const el=e.target.closest('[data-studio-field]');
      if(el)send({type:'studio-select',key:el.dataset.studioField});
    },true);
    window.addEventListener('submit',e=>{e.preventDefault();e.stopImmediatePropagation();},true);
    addEventListener('message',e=>{
      if(e.origin!==admin||e.source!==parent)return;
      if(e.data?.type==='studio-draft'){design=e.data.content;paint();}
      if(e.data?.type==='studio-focus'){selected=e.data.key;highlight(e.data.scroll);}
    });
    send({type:'studio-ready'});
    return;
  }
  async function load(){
    if(window.CRUDENT_TRACKING_API_BASE){
      try{
        const res=await fetch(admin+'/api/storefront',{signal:AbortSignal.timeout(4500)});
        if(res.ok){
          const {content}=await res.json();
          if(content?.version===1)return content;
        }
      }catch{}
    }
    const fallback=await fetch('content/site.json',{cache:'no-cache'});
    if(fallback.ok)return fallback.json();
  }
  load().then(value=>{if(value?.version===1){design=value;paint();}}).catch(()=>{});
})();
