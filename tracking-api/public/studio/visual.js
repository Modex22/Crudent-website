window.createVisualEditor = function(host, api, state, dirty, exit) {
  if (!state.origin) throw Error('Set APP_URL to your storefront address in Tracking API.');
  const site = new URL(state.origin).origin;
  const empty = {version:1, global:{}, pages:{}};
  let model = structuredClone(state.draft || state.published || empty);
  let saved = JSON.stringify(model), selected='', fields={}, shared=[], mode='Sections';
  let width=innerWidth<760?390:1280, ready=false, busy=false, disposed=false;
  let lastInput, lastTime, dragged, warning;
  const undo=[], redo=[];
  const names={logo:'Logo',favicon:'Browser icon',announcement:'Announcement',instagram:'Instagram',x:'X',tiktok:'TikTok',homeLink:'Home link',shopLink:'Shop link',lookbookLink:'Gallery link',contactEmail:'Contact email',newsletter:'Newsletter heading',heading:'Page heading',introduction:'Introduction',hero:'Slideshow',heroImage:'Slide 1',heroButton:'Shop all button',releases:'New release',releaseTitle:'Release heading',releaseLink:'Release link',releaseKicker:'Release subtitle'};
  for(let i=2;i<=7;i++)names['slide'+i]='Slide '+i;
  names.desktopImage='Desktop cover';
  const root=document.createElement('section');
  root.className='ve';
  root.innerHTML='<header><button data-id="exit" aria-label="Exit editor">←</button><img src="/admin/studio-assets/logo.svg" alt="Crudent"><select data-id="page" aria-label="Page"></select><div data-id="devices"></div><div data-id="actions"><button data-id="undo" aria-label="Undo" title="Undo">↶</button><button data-id="redo" aria-label="Redo" title="Redo">↷</button><button data-id="history">History</button><button data-id="save">Save draft</button><button data-id="publish">Publish</button></div></header>'+
    '<div class="ve-work"><div class="ve-canvas"><div class="ve-paper"><iframe title="Storefront preview" sandbox="allow-scripts allow-same-origin" referrerpolicy="no-referrer"></iframe></div><p role="status"></p></div>'+
    '<aside><div data-id="tabs"></div><div class="ve-panel"></div></aside></div>'+
    '<footer><button data-id="collapse">Hide panel</button><span role="status" data-id="status"></span><button data-id="export">Export draft</button></footer>';
  const $=key=>root.querySelector('[data-id="'+key+'"]');
  const page=$('page'),frame=root.querySelector('iframe'),canvas=root.querySelector('.ve-canvas'),paper=frame.parentElement;
  const panel=root.querySelector('.ve-panel'),loading=canvas.querySelector('p');
  function make(tag,text,parent=panel,cls=''){
    const el=document.createElement(tag);if(text!=null)el.textContent=text;
    if(cls)el.className=cls;parent.append(el);return el;
  }
  function button(label,fn,parent,cls){
    const b=make('button',label,parent,cls);b.type='button';b.onclick=fn;return b;
  }
  const current=()=>model.pages[page.value]||{};
  const editPage=()=>model.pages[page.value]??={};
  const blocks=()=>current().blocks||[];
  const ordered=()=>current().order||[...(page.value==='index.html'?(current().reverse?['releases','hero']:['hero','releases']):[]),...blocks().map(b=>b.id)];
  const labelOf=id=>names[id]||blocks().find(b=>b.id===id)?.title||'Campaign';
  const post=data=>frame.contentWindow?.postMessage(data,site);
  function focus(scroll=false){post({type:'studio-focus',key:selected,scroll});}
  function paint(){if(ready)post({type:'studio-draft',content:model});}
  function sync(note){
    const serialized=JSON.stringify(model),changed=saved!==serialized;
    const live=JSON.stringify(state.published||empty)===serialized;
    dirty(changed);
    $('status').textContent=note||(changed?'Unsaved changes':live?'Matches live store':'Private draft');
    $('save').disabled=busy||!changed;
    $('publish').disabled=busy||!ready||live;
    $('undo').disabled=!undo.length||busy;
    $('redo').disabled=!redo.length||busy;
  }
  function update(fn,input=null){
    if(busy)return;
    if(!input||input!==lastInput||Date.now()-lastTime>750){
      undo.push(JSON.stringify(model));if(undo.length>60)undo.shift();
    }
    lastInput=input;lastTime=Date.now();redo.length=0;
    fn();paint();sync();
  }
  function step(from,to){
    if(busy||!from.length)return;
    lastInput=null;to.push(JSON.stringify(model));model=JSON.parse(from.pop());
    paint();render();sync();
  }
  function showPanel(show){
    root.classList.toggle('ve-closed',!show);
    $('collapse').textContent=show?'Hide panel':'Show panel';
    $('collapse').setAttribute('aria-expanded',String(show));
  }
  function tab(name){mode=name;showPanel(true);render();panel.scrollTop=0;}
  function pick(id,scroll=true){
    if(width===1280 && /^(heroButton|heroImage|slide[2-7])$/.test(id))width=390;
    if(id==='desktopImage')width=1280;
    selected=id;tab('Edit');fit();focus(scroll);
  }
  function field(name,value,fn,{type='text',limit=500,options,placeholder=''}={}){
    const l=make('label',name);
    const i=make(options?'select':type==='textarea'?'textarea':'input',null,l);
    if(options)for(const [key,text] of Object.entries(options))i.add(new Option(text,key));
    else if(type!=='textarea')i.type=type;
    if(type==='number'){i.min=0;i.max=120;}
    i.value=value??'';i.placeholder=placeholder;
    if(!options&&type!=='number')i.maxLength=limit;
    i[options?'onchange':'oninput']=()=>{
      if(type==='number'&&!i.validity.valid)return;
      fn(i.value,i);
    };
  }
  function move(id,target){
    const ids=ordered().slice(),index=ids.indexOf(id);
    if(index<0||target===index||target<0||target>=ids.length)return;
    ids.splice(index,1);ids.splice(target,0,id);
    update(()=>{editPage().order=ids;});render();selected=id;focus(true);
  }
  function sectionList(){
    make('h2','Page sections');
    const ids=ordered();
    ids.forEach((id,index)=>{
      const row=make('div',null,panel,'ve-row');
      row.draggable=true;
      row.ondragstart=e=>{dragged=id;e.dataTransfer.setData('text/plain',id);};
      row.ondragover=e=>{e.preventDefault();row.classList.add('ve-drop');};
      row.ondragleave=row.ondragend=()=>row.classList.remove('ve-drop');
      row.ondrop=e=>{e.preventDefault();row.classList.remove('ve-drop');move(dragged,index);dragged=null;};
      make('span','⠿',row).setAttribute('aria-hidden','true');
      button(labelOf(id),()=>pick(id),row);
      for(const [symbol,delta] of [['↑',-1],['↓',1]]){
        const b=button(symbol,()=>move(id,index+delta),row);
        b.disabled=index+delta<0||index+delta>=ids.length;
        b.setAttribute('aria-label','Move '+labelOf(id)+(delta<0?' up':' down'));
      }
    });
    if(!ids.length)make('p','Campaigns appear below the main page content.');
    button('+ Add campaign',()=>{
      if(blocks().length>=20)return sync('This page has 20 campaigns already.');
      const id=crypto.randomUUID();
      update(()=>{
        (editPage().blocks??=[]).push({id,title:'New campaign',body:'',label:'Shop all',url:'shop.html'});
        editPage().order=[...ids,id];
      });
      pick(id);
    },panel,'ve-add');
    for(const [title,keys] of [['On this page',Object.keys(fields).filter(k=>!shared.includes(k)&&!ids.includes(k))],['Storewide',shared.filter(k=>k in fields)]]){
      if(keys.length)make('h2',title);
      for(const key of keys)make('span','›',button(labelOf(key),()=>pick(key),panel,'ve-link'));
    }
  }
  function edit(){
    const block=blocks().find(b=>b.id===selected);
    if(block){
      make('h2','Campaign');
      for(const [k,name,limit] of [['title','Heading',160],['body','Message',1600],['label','Button label',80],['url','Button link',2048]]){
        field(name,block[k],(v,i)=>update(()=>block[k]=v,i),{type:k==='body'?'textarea':'text',limit});
      }
      button('Remove campaign',()=>{
        const ids=ordered().filter(id=>id!==selected);
        update(()=>{editPage().blocks=blocks().filter(b=>b!==block);editPage().order=ids;});
        selected='';tab('Sections');
      },panel,'ve-danger');
      return;
    }
    if(!Object.hasOwn(fields,selected)){
      make('h2','Select an element');
      make('p','Click the preview or choose an item in Sections to start editing.');return;
    }
    const global=shared.includes(selected);
    make('h2',labelOf(selected));
    make('p',global?'Changes apply across your store.':'Changes apply to this page.');
    const attrs=fields[selected], values=(global?model.global:current().fields)?.[selected]||{};
    function set(key,v,i){
      update(()=>{
        const group=global?model.global:(editPage().fields??={});
        const item=group[selected]??={};
        if(v==null)delete item[key];else item[key]=v;
      },i);
    }
    for(const [key,label] of [['text','Text'],['href','Link'],['src','Image URL']]){
      if(key in attrs)field(label,values[key]??attrs[key],(v,i)=>set(key,v,i),{limit:key==='text'?500:2048});
    }
    if('src' in attrs || selected==='favicon'){
      button('Choose from Media',async e=>{
        const b=e.currentTarget;b.disabled=true;
        try{
          const media=await api('/api/admin/studio/media');
          if(!b.isConnected)return;
          const gallery=make('div',null,panel,'ve-gallery');b.after(gallery);
          for(const item of media.filter(m=>m.mime.startsWith('image/'))){
            const image=button('',()=>{set(selected==='favicon'?'href':'src',new URL(item.url,location.origin).href);render();},gallery);
            const img=make('img',null,image);img.src=item.url;img.alt=item.name;img.loading='lazy';
          }
          if(!gallery.children.length)make('p','Upload images in Media first.',gallery);
        }catch(error){b.disabled=false;sync(error.message);}
      });
    }
    if(selected!=='favicon'){
      if(!('src' in attrs)){
        for(const [key,label,color] of [['color','Text colour','#ffffff'],['backgroundColor','Background','#080808']]){
          field(label,values[key]||color,(v,i)=>set(key,v,i),{type:'color'});
        }
        field('Font',values.font||'Inherit',v=>set('font',v==='Inherit'?null:v),{options:{Inherit:'Store default',Anton:'Anton','system-ui':'System',Georgia:'Georgia',monospace:'Monospace'}});
        field('Padding (px)',values.padding,(v,i)=>set('padding',v===''?null:Number(v),i),{type:'number',placeholder:'Default'});
      }
      field('Visibility',values.hidden?'hidden':'visible',v=>set('hidden',v==='hidden'?true:null),{options:{visible:'Visible',hidden:'Hidden'}});
    }
    button('Reset element',()=>{
      update(()=>{const group=global?model.global:current().fields;if(group)delete group[selected];});render();
    });
  }
  function history(){
    make('h2','Version history');
    make('p','Restore a backup as a draft, then publish when ready.');
    function restore(content){
      update(()=>{model=structuredClone(content||empty);});
      selected='';tab('Sections');sync('Version loaded for review');
    }
    button('Restore current live design',()=>restore(state.published));
    for(const item of state.history){
      const b=button('Restore backup',()=>restore(item.content),panel,'ve-version');
      make('span',new Date(item.at).toLocaleString(),b);
    }
    if(!state.history.length)make('p','A backup is saved each time you publish.');
  }
  function render(){
    panel.replaceChildren();
    for(const b of $('tabs').children)b.setAttribute('aria-pressed',String(b.textContent===mode));
    if(mode==='History')history();
    else if(mode==='Sections')sectionList();
    else if(mode==='Edit')edit();
    else{
      make('h2','Page details');
      field('Page title',current().title,(v,i)=>update(()=>editPage().title=v,i),{limit:160,placeholder:'Store default'});
      field('Page description',current().description,(v,i)=>update(()=>editPage().description=v,i),{type:'textarea',limit:400});
    }
  }
  async function save(action){
    if(busy)return;
    const publish=action==='publish';
    if(publish&&!confirm('Publish all draft changes to the live storefront? The previous design will be backed up.'))return;
    busy=true;root.querySelector('.ve-work').inert=true;sync(publish?'Publishing…':'Saving…');
    let note;
    try{
      const result=await api('/api/admin/studio/design',{method:'PUT',body:JSON.stringify({action,content:model,version:state.version})});
      if(disposed)return;
      state.version=result.version;saved=JSON.stringify(model);
      if(publish){
        state.published=structuredClone(model);state.history=result.history;
        if(mode==='History')render();
      }
      note=publish?'Published · refresh the store in 15 seconds':'Draft saved privately';
    }catch(error){note=error.message;}
    finally{busy=false;root.querySelector('.ve-work').inert=false;if(!disposed)sync(note);}
  }
  function fit(){
    // Keep phone and tablet previews in portrait even when the panel is open.
    const minHeight=width===390?650:width===768?900:0;
    const scale=Math.min(1,canvas.clientWidth/width,minHeight?canvas.clientHeight/minHeight:1);
    if(!scale)return;
    frame.style.width=width+'px';
    frame.style.height=Math.ceil(canvas.clientHeight/scale)+'px';
    frame.style.transform='scale('+scale+')';
    paper.style.width=width*scale+'px';
    for(const b of $('devices').children)b.setAttribute('aria-pressed',String(+b.dataset.width===width));
  }
  function receive(event){
    const data=event.data;
    if(event.source!==frame.contentWindow||event.origin!==site||data?.page!==page.value)return;
    if(data.type==='studio-ready'){
      ready=true;paint();
    }else if(data.type==='studio-fields'){
      const first=!Object.keys(fields).length;
      clearTimeout(warning);loading.hidden=true;
      fields=data.available;shared=data.global;
      if(first){render();sync();fit();}
    }else if(data.type==='studio-select'&&(Object.hasOwn(fields,data.key)||blocks().some(b=>b.id===data.key))){
      pick(data.key,false);
    }
  }
  function navigate(){
    ready=false;fields={};shared=[];selected='';mode='Sections';
    clearTimeout(warning);
    loading.hidden=false;loading.textContent='Opening storefront…';
    warning=setTimeout(()=>{loading.textContent='Preview unavailable. Check APP_URL and deploy both the storefront and Tracking API.';},12000);
    const url=new URL(page.value,site);
    url.searchParams.set('studio','1');
    frame.src=url.href;
    render();sync();
  }
  for(const [value,label] of Object.entries({'index.html':'Home','shop.html':'Shop all','lookbook.html':'CRUDENT GALLERY','product.html':'Product','contact.html':'Contact','track.html':'Order tracking'}))page.add(new Option(label,value));
  page.onchange=navigate;
  for(const [label,size] of [['Mobile',390],['Tablet',768],['Desktop',1280]]){
    const b=button(label,()=>{width=size;fit();},$('devices'));b.dataset.width=size;
  }
  for(const label of ['Sections','Edit','Page'])button(label,()=>tab(label),$('tabs'));
  $('history').onclick=()=>tab('History');
  $('undo').onclick=()=>step(undo,redo);
  $('redo').onclick=()=>step(redo,undo);
  $('save').onclick=()=>save('draft');
  $('publish').onclick=()=>save('publish');
  $('exit').onclick=()=>{if(!busy)exit();};
  $('export').onclick=()=>{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(model,null,2)],{type:'application/json'}));
    a.download='crudent-draft.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  $('collapse').onclick=()=>showPanel(root.classList.contains('ve-closed'));
  const resize=new ResizeObserver(fit);
  document.body.classList.add('ve-open');
  host.append(root);
  resize.observe(canvas);
  addEventListener('message',receive);
  showPanel(innerWidth>=760);navigate();fit();
  $('exit').focus();
  return {destroy(){
    disposed=true;clearTimeout(warning);resize.disconnect();removeEventListener('message',receive);
    document.body.classList.remove('ve-open');root.remove();
  }};
};
