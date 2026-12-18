(() => {
  const page = () => location.pathname.split('/').pop() || 'index.html';
  const admin = new URL(window.CRUDENT_TRACKING_API_BASE || location.origin).origin;
  const preview = parent !== window && new URLSearchParams(location.search).has('studio');
  const fields = {
    logo:'.brand img', favicon:'link[rel=icon]', announcement:'.announcement-track > span',
    instagram:'.menu-socials a[aria-label=Instagram]', x:'.menu-socials a[aria-label=X]', tiktok:'.menu-socials a[aria-label=TikTok]',
    homeLink:'.hdr-nav a:nth-child(1)', shopLink:'.hdr-nav a:nth-child(2)', lookbookLink:'.hdr-nav a:nth-child(3)',
    heading:'main h1', introduction:'.track-intro', hero:'#hero', heroButton:'.hero-cta', heroImage:'.hero-slide:first-child',
    releases:'#newRelease', releaseTitle:'#newReleaseTitle', releaseLink:'.new-release-all', contactEmail:'.foot-contact[data-h8-contact=email]'
  };
  const globalKeys=new Set(['logo','favicon','announcement','instagram','x','tiktok','homeLink','shopLink','lookbookLink','contactEmail']);
  let content={global:{},pages:{}}, draft=null;
  const original=new WeakMap();
  const url=value=>{try{const u=new URL(value,location.href);return ['https:','http:','mailto:'].includes(u.protocol)?u.href:null;}catch{return null;}};
  function nodes(key){return [...document.querySelectorAll(fields[key])];}
  function describe(key,el){
    const props={};
    if(el.matches('a,h1,h2,p,.announcement-track > span') && !el.querySelector('svg,img')) props.text=el.firstChild?.textContent?.trim()||'';
    for(const attr of ['src','href']) if(el.hasAttribute(attr))props[attr]=el.getAttribute(attr);
    return props;
  }
  function paint(){
    const doc=draft||content, data=doc.pages?.[page()]||{}, available={};
    for(const [key,selector] of Object.entries(fields)){
      for(const el of document.querySelectorAll(selector)){
        if(!original.has(el))original.set(el,describe(key,el));
        const base=original.get(el),value=(globalKeys.has(key)?doc.global:data.fields)?.[key]||{};
        available[key]={...base,...value};
        if(preview)el.dataset.studioField=key;
        if('text' in base && typeof value.text==='string'){
          const child=[...el.childNodes].find(n=>n.nodeType===3);
          if(child)child.textContent=value.text;
        }
        for(const attr of ['href','src'])if(attr in base && value[attr] && url(value[attr]))el.setAttribute(attr,url(value[attr]));
        if(typeof value.hidden==='boolean')el.hidden=value.hidden;
        for(const prop of ['color','backgroundColor'])if(/^#[0-9a-f]{6}$/i.test(value[prop]))el.style[prop]=value[prop];
        if(['system-ui','Georgia','monospace','Anton'].includes(value.font))el.style.setProperty('font-family',value.font,'important');
        if(Number.isInteger(value.padding)&&value.padding>=0&&value.padding<=120)el.style.padding=value.padding+'px';
      }
    }
    if(data.title)document.title=data.title;
    if(data.description)document.querySelector('meta[name=description]')?.setAttribute('content',data.description);
    const main=document.querySelector('main');
    if(main){
      for(const old of main.querySelectorAll('[data-studio-block]'))old.remove();
      if(data.reverse && page()==='index.html'){
        const hero=main.querySelector('#hero'), release=main.querySelector('#newRelease');
        if(hero?.parentElement===main && release?.parentElement===main)main.insertBefore(release,hero);
      }
      for(const block of (Array.isArray(data.blocks)?data.blocks:[])){
        const section=document.createElement('section');section.className='gutter page-wrap';section.dataset.studioBlock=block.id;
        const h=document.createElement('h2');h.textContent=block.title||'';section.append(h);
        if(block.body){const p=document.createElement('p');p.textContent=block.body;section.append(p);}
        if(block.label && url(block.url)){const a=document.createElement('a');a.className='btn';a.href=url(block.url);a.textContent=block.label;section.append(a);}
        main.append(section);
      }
    }
    if(preview)parent.postMessage({type:'studio-fields',available,global:[...globalKeys]},admin);
  }
  if(preview){
    document.addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation();const el=e.target.closest('[data-studio-field]');if(el)parent.postMessage({type:'studio-select',key:el.dataset.studioField},admin);},true);
    document.addEventListener('submit',e=>e.preventDefault(),true);
    addEventListener('message',e=>{if(e.origin===admin && e.source===parent && e.data?.type==='studio-draft'){draft=e.data.content;paint();}});
  }
  addEventListener('studio-navigation',paint);
  fetch('content/site.json',{cache:'no-cache'}).then(r=>r.ok?r.json():null).then(data=>{if(data?.version===1)content=data;paint();}).catch(paint);
})();
