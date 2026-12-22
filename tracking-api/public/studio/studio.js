window.createStudio = function(api) {
  const $=id=>document.getElementById(id), body=$('studioBody'), nav=document.querySelector('.admin-nav');
  const root='/api/admin/studio', say=s=>$('studioMessage').textContent=s;
  let generation=0,dirty=false,editor=null,origin='',visualEditor=null;
  function el(tag,text,parent=body){const e=document.createElement(tag);if(text!=null)e.textContent=text;parent.append(e);return e;}
  function action(label,fn,parent=body){const b=el('button',label,parent);b.className='button';b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){say(e.message);}finally{b.disabled=false;}};return b;}
  function field(label,value,parent=body,type='text'){const l=el('label',label,parent),i=el('input',null,l);i.type=type;i.value=value??'';return i;}
  function select(label,options,parent=body){const l=el('label',label,parent),s=el('select',null,l);for(const v of options)s.add(new Option(v,v));return s;}
  function reset(){generation++;dirty=false;editor?.destroy();editor=null;visualEditor?.destroy();visualEditor=null;body.replaceChildren();say('');}
  function date(d){return new Date(d).toLocaleString();}
  function money(n){return new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(Number(n)/100);}
  async function subscribers(n){
    el('p','People who signed up for CRUDENT email updates. Sending campaigns is not enabled yet.');
    const controls=el('form');controls.className='actions';
    const search=field('Search email','',controls,'search');search.maxLength=254;
    const submit=el('button','Search',controls);submit.className='button';submit.type='submit';
    const summary=el('p');summary.setAttribute('role','status');
    const list=el('div');list.className='subscriber-list';
    const pagination=el('div');pagination.className='actions';
    let page=1,query='',sequence=0;
    const previous=el('button','Previous',pagination);previous.type='button';previous.className='button';
    const position=el('span','',pagination);
    const next=el('button','Next',pagination);next.type='button';next.className='button';
    async function load(){
      const request=++sequence;list.replaceChildren();summary.textContent='Loading subscribers…';
      previous.disabled=next.disabled=true;
      try{
        const d=await api('/api/admin/subscribers?'+new URLSearchParams({q:query,page}));
        if(n!==generation||request!==sequence)return;
        summary.textContent=d.total+' total · '+d.subscribed+' subscribed · '+d.matching+' matching';
        if(!d.subscribers.length)el('p','No subscribers found.',list);
        for(const subscriber of d.subscribers){
          const row=el('article',null,list);row.className='subscriber-card';
          el('strong',subscriber.email,row);
          el('p','Signed up '+date(subscriber.created_at)+(subscriber.source_page?' · '+subscriber.source_page:''),row);
          el('p',subscriber.unsubscribed_at?'Unsubscribed · '+date(subscriber.unsubscribed_at):'Subscribed',row);
          if(!subscriber.unsubscribed_at)action('Unsubscribe',async()=>{
            if(!confirm('Unsubscribe '+subscriber.email+' from email updates?'))return;
            await api('/api/admin/subscribers/'+subscriber.id+'/unsubscribe',{method:'POST',body:'{}'});
            if(n===generation)await load();
          },row);
        }
        position.textContent='Page '+page+' of '+Math.max(1,Math.ceil(d.matching/d.pageSize));
        previous.disabled=page<=1;next.disabled=page*d.pageSize>=d.matching;
      }catch(error){if(n===generation&&request===sequence){summary.textContent=error.message;position.textContent='';}}
    }
    previous.onclick=()=>{page--;return load();};next.onclick=()=>{page++;return load();};
    controls.onsubmit=e=>{e.preventDefault();query=search.value.trim();page=1;load();};
    await load();
  }
  async function home(n){
    const d=await api(root+'/overview');if(n!==generation)return;origin=d.origin;
    const metrics=el('dl');metrics.className='metrics';
    for(const [key,label] of Object.entries({revenue:'Verified payments · NGN',paid:'Paid orders',pending_payment:'Awaiting payment',pending_delivery:'Open shipments',delivered:'Delivered',products:'Published products',stock:'Tracked units'})){
      const item=el('div',null,metrics);el('dt',label,item);el('dd',key==='revenue'?money(d.stats[key]):d.stats[key],item);
    }
    const row=el('div');row.className='actions';
    action('New product',()=>{$('productsTab').click();$('newProduct').click();},row);
    action('Manage shipments',()=>$('trackingTab').click(),row);
    el('h2','Recent activity');if(!d.activity.length)el('p','No recorded activity yet.');
    for(const a of d.activity)el('p',date(a.at)+' · '+a.label);
    el('h2','Publishing');el('p',d.apiDeployment?'Running API deployment · '+d.apiDeployment:'API is responding. No Railway deployment ID reported.');
    action('View sales analytics',()=>open('Analytics'));
    if(!d.git.connected){el('p','Connect GitHub using STUDIO_GITHUB_TOKEN in Railway.');return;}
    const commits=el('div');
    const show=action('Show recent commits',async()=>{
      const repo=await api(root+'/repo');if(n!==generation)return;
      for(const c of repo.commits)el('p',c.sha.slice(0,7)+' · '+c.message.split('\n')[0],commits);
      show.remove();
    },commits);
  }
  async function analytics(n){
    const controls=el('div');controls.className='actions';
    const range=select('Reporting period',['Last 7 days','Last 30 days','Last 90 days'],controls);range.value='Last 30 days';
    const report=el('div');report.className='analytics-report';let sequence=0;
    async function load(){
      const request=++sequence;report.setAttribute('aria-busy','true');say('Loading sales analytics…');
      try {
        const d=await api(root+'/analytics?days='+[7,30,90][range.selectedIndex]);
        if(n!==generation||request!==sequence)return;
        report.replaceChildren();say('');
        el('p',d.from+' — '+d.to+' · Lagos time · NGN',report);
        const metrics=el('dl',null,report);metrics.className='metrics analytics-metrics';
        for(const [key,label,currency] of [['revenue','Verified payments',true],['orders','Paid orders'],['averageOrder','Average order',true],['units','Items sold']]){
          const card=el('div',null,metrics);el('dt',label,card);el('dd',currency?money(d[key]):d[key],card);
        }
        el('p','Successful NGN payments, including delivery and service fees. Product sales: '+money(d.productSales)+'. Recorded test payments are included.',report);
        const chart=el('section',null,report);chart.className='analytics-card';el('h2','Daily sales',chart);
        if(!Number(d.orders))el('p','No successful payments in this period. Your sales will appear here after payment verification.',chart);
        const bars=el('div',null,chart);bars.className='sales-chart';bars.setAttribute('role','img');bars.setAttribute('aria-label','Daily verified payments. Exact values are available in Daily breakdown below.');
        const max=Math.max(1,...d.daily.map(day=>Number(day.revenue)));
        for(const day of d.daily){const bar=el('span',null,bars);bar.style.height=Math.max(1,Number(day.revenue)/max*100)+'%';bar.title=day.day+': '+money(day.revenue)+' / '+day.orders+' orders';}
        const endpoints=el('div',null,chart);endpoints.className='chart-dates';el('span',d.from,endpoints);el('span',d.to,endpoints);
        const detail=el('details',null,chart);el('summary','Daily breakdown',detail);
        table(['Date','Payments','Orders'],d.daily.map(day=>[day.day,money(day.revenue),day.orders]),detail);
        const split=el('div',null,report);split.className='analytics-columns';
        const top=el('section',null,split);top.className='analytics-card';el('h2','Best sellers',top);
        if(!d.topProducts.length)el('p','No product sales yet.',top);
        else table(['Product','Units','Product sales'],d.topProducts.map(p=>[p.title,p.units,money(p.revenue)]),top);
        const payments=el('section',null,split);payments.className='analytics-card';el('h2','Checkout payments',payments);
        el('p','Current payment status of checkouts created in this period.',payments);
        if(!d.payments.length)el('p','No checkouts yet.',payments);
        else table(['Status','Checkouts'],d.payments.map(p=>[p.status,p.count]),payments);
      } finally {if(n===generation&&request===sequence)report.removeAttribute('aria-busy');}
    }
    range.onchange=()=>load().catch(e=>say(e.message));
    action('Refresh',load,controls);await load();
  }
  function table(headers,rows,parent){
    const wrap=el('div',null,parent);wrap.className='table-scroll';
    const table=el('table',null,wrap),head=el('tr',null,el('thead',null,table));
    headers.forEach(text=>{const th=el('th',text,head);th.scope='col';});
    const tbody=el('tbody',null,table);rows.forEach(values=>{const row=el('tr',null,tbody);values.forEach(value=>el('td',value,row));});
  }
  async function orders(n){
    const input=field('Find order or email',''),list=el('div');let seq=0;
    async function load(){const id=++seq;const rows=await api(root+'/orders?q='+encodeURIComponent(input.value));if(n!==generation||id!==seq)return;list.replaceChildren();
      if(!rows.length)el('p','No matching checkout orders.',list);
      for(const r of rows){const d=el('details',null,list);el('summary',r.reference+' · '+money(r.total)+' · '+r.status,d);el('p',[r.customer.name,r.customer.email,r.customer.phone,r.customer.address,r.customer.city,r.customer.state,r.customer.country].filter(Boolean).join(' · '),d);for(const i of r.items)el('p',i.q+' × '+i.title+' '+i.options.map(x=>x.value).join(' / '),d);el('p',r.tracking_number||'Tracking number pending',d);}
    }
    let timer;input.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>load().catch(e=>say(e.message)),250);};await load();
  }
  async function settings(n){
    let s=await api(root+'/settings');if(n!==generation)return;
    const form=el('div');form.className='settings-grid';
    const rates=s.shipping.map(r=>field(r.label+' · ₦',r.kobo/100,form,'number'));
    const fee=field('Service fee · ₦',s.serviceFee/100,form,'number');
    const channels=select('Paystack methods',['Card and transfer','Card','Transfer'],form);
    channels.selectedIndex=s.channels.length===2?0:s.channels[0]==='card'?1:2;
    const maintenance=select('Checkout',['Open','Paused for maintenance'],form);maintenance.selectedIndex=Number(s.maintenance);
    const footer=field('Delivery email footer',s.emailFooter,form);form.oninput=()=>{dirty=true;};
    action('Save store settings',async()=>{const data={...s,shipping:s.shipping.map((r,i)=>({...r,kobo:Math.round(Number(rates[i].value)*100)})),serviceFee:Math.round(Number(fee.value)*100),channels:[['card','bank_transfer'],['card'],['bank_transfer']][channels.selectedIndex],maintenance:!!maintenance.selectedIndex,emailFooter:footer.value};s=await api(root+'/settings',{method:'PUT',body:JSON.stringify(data)});dirty=false;say('Settings saved.');});
  }
  async function music(n){
    let data=await api(root+'/music');if(n!==generation)return;
    el('p','Choose the song that plays across the storefront. Uploaded audio appears here and in Media.');
    const picker=el('label','Storefront song'),songs=el('select',null,picker);songs.id='musicSong';
    const preview=el('audio');preview.controls=true;preview.preload='none';preview.className='music-preview';
    const label=track=>track.artist?track.artist+' - '+track.title:track.title;
    function fill(){
      songs.replaceChildren();
      for(const track of data.options)songs.add(new Option(label(track),track.id));
      if(data.options.some(track=>track.id===data.selected))songs.value=data.selected;
      draw();
    }
    function draw(){
      const track=data.options.find(track=>track.id===songs.value);
      if(!track){preview.hidden=true;return;}
      preview.hidden=false;preview.pause();
      preview.src=track.url.startsWith('media/')&&origin?new URL(track.url,origin).href:track.url;
    }
    songs.onchange=()=>{dirty=true;draw();};fill();
    action('Save song',async()=>{
      const saved=await api(root+'/music',{method:'PUT',body:JSON.stringify({id:songs.value})});
      data.selected=saved.id;dirty=false;say('Storefront song saved: '+label(saved)+'.');
    });
    const upload=field('Upload audio','',body,'file');upload.multiple=true;upload.accept='audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/ogg,audio/aac,.mp3,.m4a,.wav,.ogg,.aac';
    el('p','MP3, M4A, WAV, OGG or AAC; up to 20 MB each. Uploads are saved immediately and can be selected above.');
    upload.onchange=async()=>{
      upload.disabled=true;
      try{
        let count=0;
        for(const file of upload.files){
          const type=file.type||({mp3:'audio/mpeg',m4a:'audio/mp4',wav:'audio/wav',ogg:'audio/ogg',aac:'audio/aac'})[file.name.split('.').pop().toLowerCase()]||'application/octet-stream';
          await api(root+'/media?'+new URLSearchParams({folder:'Music',name:file.name}),{method:'POST',headers:{'Content-Type':type},body:file});count++;
          if(n!==generation)return;
          const previous=songs.value;data=await api(root+'/music');data.selected=previous;fill();
        }
        if(n===generation){say(count+' audio file'+(count===1?'':'s')+' uploaded. Select a song and save to play it.');upload.value='';}
      }catch(error){if(n===generation)say(error.message);}
      finally{upload.disabled=false;}
    };
  }
  async function media(n){
    const folder=field('Folder','Library'),search=field('Search library',''),upload=field('Upload images, MP4 or audio','',body,'file');upload.multiple=true;upload.accept='image/jpeg,image/png,image/webp,video/mp4,audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/ogg,audio/aac,.mp3,.m4a,.wav,.ogg,.aac';
    const list=el('div');list.className='media-grid';let rows=[];
    function draw(){list.replaceChildren();for(const r of rows.filter(r=>(r.folder+' '+r.name).toLowerCase().includes(search.value.toLowerCase()))){const card=el('article',null,list),asset=el(r.mime.startsWith('audio/')?'audio':r.mime==='video/mp4'?'video':'img',null,card);asset.src=r.url;asset.controls=true;asset.loading='lazy';el('p',r.folder+' / '+r.name,card);action('Copy URL',()=>navigator.clipboard.writeText(new URL(r.url,location.origin).href),card);}}
    async function refresh(){rows=await api(root+'/media');if(n===generation)draw();}
    async function add(files){for(const file of files){let blob=file;
      if(file.type.startsWith('image/') && file.size>512000){const bitmap=await createImageBitmap(file);const c=document.createElement('canvas'),scale=Math.min(1,2000/Math.max(bitmap.width,bitmap.height));c.width=bitmap.width*scale;c.height=bitmap.height*scale;c.getContext('2d').drawImage(bitmap,0,0,c.width,c.height);bitmap.close();const smaller=await new Promise(resolve=>c.toBlob(resolve,'image/webp',.86));if(smaller&&smaller.size<file.size)blob=smaller;}
      const type=blob.type||({mp3:'audio/mpeg',m4a:'audio/mp4',wav:'audio/wav',ogg:'audio/ogg',aac:'audio/aac'})[file.name.split('.').pop().toLowerCase()]||'application/octet-stream';
      await api(root+'/media?'+new URLSearchParams({folder:folder.value,name:file.name}),{method:'POST',headers:{'Content-Type':type},body:blob});
    }await refresh();say('Uploads saved.');}
    upload.onchange=()=>add(upload.files).catch(e=>say(e.message));list.ondragover=e=>e.preventDefault();list.ondrop=e=>{e.preventDefault();add(e.dataTransfer.files).catch(err=>say(err.message));};search.oninput=draw;await refresh();
  }
  let aceReady;
  function loadAce(){
    return aceReady ??= new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='/admin/ace/ace.js';
      script.onload=resolve;
      script.onerror=()=>{aceReady=null;script.remove();reject(new Error('Could not load the code editor. Try again.'));};
      document.head.append(script);
    });
  }
  async function workspace(n){
    const repo=await api(root+'/repo');if(n!==generation)return;
    await loadAce();
    if(!origin)origin=(await api(root+'/overview')).origin;
    if(n!==generation)return;
    let head=repo.head,path=repo.files[0],base='',source='',creating=false,previousPath='',loadSeq=0;
    const controls=el('div');controls.className='actions';
    const file=select('Repository file',repo.files,controls);
    const history=select('Revision',[head,...repo.commits.map(c=>c.sha).filter(s=>s!==head)],controls);
    const panel=el('div'),review=el('details'),diff=el('pre',null,review);review.prepend(Object.assign(document.createElement('summary'),{textContent:'Compare with published source'}));
    const key=()=> 'studio-draft:'+repo.repo+':'+repo.branch+':'+path;
    const change=value=>{source=value;dirty=value!==base||creating||!!previousPath;say(dirty?'Unpublished changes':'Matches repository');};
    review.ontoggle=()=>{if(review.open){const a=base.split('\n'),b=source.split('\n');let i=0,j=0;while(i<a.length&&i<b.length&&a[i]===b[i])i++;while(j<a.length-i&&j<b.length-i&&a[a.length-1-j]===b[b.length-1-j])j++;diff.textContent=[...a.slice(i,a.length-j).map(l=>'- '+l),...b.slice(i,b.length-j).map(l=>'+ '+l)].join('\n')||'No changes';}};
    async function show(value){
      editor?.destroy();editor=null;panel.replaceChildren();
      const host=el('div',null,panel);host.className='code-host';
      editor=ace.edit(host);editor.session.setUseWorker(false);editor.setOptions({fontSize:15,wrap:true,showPrintMargin:false});
      editor.session.setMode('ace/mode/'+({html:'html',css:'css',js:'javascript',json:'json'}[path.split('.').pop()]));
      editor.setValue(value,-1);editor.session.on('change',()=>change(editor.getValue()));
      if(path.endsWith('.html'))action('Preview HTML draft',()=>{const f=el('iframe',null,panel);f.title='Isolated HTML preview';f.sandbox='';f.srcdoc='<meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; style-src &apos;unsafe-inline&apos; https:; img-src https: data:; form-action &apos;none&apos;"><base href="'+new URL(origin).origin+'/">'+source;},panel);
    }
    async function load(ref,restore=false){const seq=++loadSeq;const r=await api(root+'/file?'+new URLSearchParams({path,ref}));if(n!==generation||seq!==loadSeq)return;
      if(!restore)base=r.source;change(r.source);await show(source);}
    if(file)file.onchange=async()=>{if(dirty&&!confirm('Discard unsaved edits?')){file.value=path;return;}path=file.value;creating=false;previousPath='';history.value=head;await load(head).catch(e=>say(e.message));};
    history.onchange=()=>{if(confirm('Load this revision as a draft?'))load(history.value,true).catch(e=>say(e.message));};
    action('Save draft on this device',()=>{localStorage.setItem(key(),JSON.stringify({head,source,base,previousPath,creating}));dirty=false;say('Draft saved on this device.');},controls);
    action('Open saved draft',async()=>{const saved=JSON.parse(localStorage.getItem(key())||'null');if(!saved)return say('No saved draft for this file.');if(saved.head!==head)return say('The branch has changed. Open your saved text using Export draft and merge it with the latest file.');creating=saved.creating;previousPath=saved.previousPath;change(saved.source);await show(source);},controls);
    action('Export draft',()=>{const saved=JSON.parse(localStorage.getItem(key())||'null');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([saved?.source??source]));a.download=path.split('/').pop();a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);},controls);
    action('Pull latest',()=>{if(!dirty||confirm('Discard unsaved edits and pull latest?'))open('Code');},controls);
    {
      for(const rename of [false,true])action(rename?'Rename file':'New file',async()=>{const target=prompt('New storefront file path',rename?path:'content/new.json');if(!target||repo.files.includes(target))return;if(rename&&!confirm('Rename '+path+' to '+target+' on the next commit?'))return;
        previousPath=rename?path:'';creating=!rename;path=target;file.add(new Option(path,path));file.value=path;if(!rename)base='';change(rename?source:'');await show(source);},controls);
      const query=field('Search repository text','',controls),results=el('div',null,panel.parentElement);
      action('Search files',async()=>{const term=query.value.trim();if(!term)return;results.replaceChildren();for(const p of repo.files){if(n!==generation)return;const r=await api(root+'/file?'+new URLSearchParams({path:p,ref:head}));if(r.source.toLowerCase().includes(term.toLowerCase()))action(p,()=>{file.value=p;return file.onchange();},results);}},controls);
    }
    action('Publish commit',async()=>{if(source===base&&!creating&&!previousPath)return say('No changes to publish.');const message=prompt('Commit message','Update '+path);if(!message)return;
      const result=await api(root+'/commit',{method:'POST',body:JSON.stringify({head,path,source,previousPath,create:creating,message})});head=result.head;base=source;creating=false;previousPath='';dirty=false;localStorage.removeItem(key());history.add(new Option(head,head),0);history.value=head;say('Committed '+head.slice(0,8)+'. Storefront updates after deployment.');},controls);
    await load(head);
  }
  async function visual(n){
    if(typeof window.createVisualEditor!=='function'){
      try{await import('/admin/studio-assets/visual.js?retry='+Date.now());}catch{}
      if(typeof window.createVisualEditor!=='function')throw Error('The editor could not load. Retry Editor or redeploy the Tracking API with visual.js and visual.css.');
    }
    const design=await api(root+'/design');
    if(n!==generation)return;
    visualEditor=window.createVisualEditor(body,api,design,changed=>{dirty=changed;},()=>{
      if(!dirty||confirm('Leave without saving these changes?'))open('Overview');
    });
  }
  async function open(name){reset();const n=generation;$('studioTitle').textContent=name;
    for(const id of ['trackingWorkspace','productsWorkspace','lookbookWorkspace'])$(id).hidden=true;$('studioWorkspace').hidden=false;
    nav.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.studio===name)));
    try{await ({Overview:home,Analytics:analytics,Subscribers:subscribers,Orders:orders,Settings:settings,Media:media,Music:music,Editor:visual,Code:workspace})[name](n);}catch(e){if(n===generation)say(e.message);}
  }
  nav.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
    if(dirty&&!confirm('Leave this workspace and discard unsaved changes?')){e.stopImmediatePropagation();return;}
    if(b.dataset.studio)open(b.dataset.studio);else{reset();$('studioWorkspace').hidden=true;nav.querySelectorAll('[data-studio]').forEach(x=>x.setAttribute('aria-pressed','false'));}},true);
  addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
  document.documentElement.dataset.theme='dark';
  if('serviceWorker' in navigator)navigator.serviceWorker.register('/admin/sw.js',{scope:'/admin/'}).catch(()=>{});
  return {home:()=>open('Overview'),reset};
};
