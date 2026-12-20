(() => {
  const $ = (q) => document.querySelector(q);
  const loginPanel = $('#loginPanel'), app = $('#adminApp'), tokenKey = 'crudent-tracking-admin';
  const statuses = ['Order Confirmed','Processing','Preparing for Dispatch','Ready for Pickup','Picked Up','In Transit','Arrived at Destination','Out for Delivery','Delivered','Delivery Failed','Cancelled'];
  const providers = ['Uber','Independent Dispatch Rider','GIG Logistics','DHL','FedEx','Other'];
  let token = sessionStorage.getItem(tokenKey) || '', records = [], selectedId = null, searchTimer;
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[c]);
  const api = async (path, options = {}) => {
    const headers = { 'Content-Type':'application/json', ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(path, { ...options, headers, credentials:'same-origin', cache:'no-store' });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401 && path !== '/api/admin/login') signOut();
    if (!response.ok) throw new Error(data.error || 'Request failed. Try again.');
    return data;
  };
  const message = (el, text, kind='') => { el.textContent=text; el.className=`message${kind ? ` ${kind}` : ''}`; };
  const dateTime = (value) => value ? new Date(value).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'}) : '—';
  const productAdmin = window.createProductAdmin?.(api, message);
  const lookbookAdmin = window.createLookbookAdmin?.(api, message);
  const studio = window.createStudio?.(api);
  function signOut() { token='';sessionStorage.removeItem(tokenKey);loginPanel.hidden=false;app.hidden=true;$('#loginPassword').value='';productAdmin?.reset();studio?.reset(); }
  function fillOptions(select, items, value) { select.innerHTML=items.map(x=>`<option${x===value?' selected':''}>${esc(x)}</option>`).join(''); }
  async function loadRecords(q='') {
    const list=$('#recordList'); list.innerHTML='<p class="admin-empty">Loading tracking records…</p>';
    try {
      const data=await api(`/api/admin/tracking?summary=1&q=${encodeURIComponent(q)}`); records=data.records||[];
      $('#recordCount').textContent=`${records.length} tracking record${records.length===1?'':'s'}`;
      list.innerHTML=records.length?records.map(r=>`<button class="record-button${String(r.id)===String(selectedId)?' active':''}" type="button" data-id="${esc(r.id)}"><strong>${esc(r.orderReference)}</strong><small>${esc(r.trackingNumber||'Tracking number not generated')} · ${esc(r.customerEmail)}</small><span class="mini-status">${esc(r.status)}</span></button>`).join(''):'<div class="admin-empty">No synced orders or tracking records found.</div>';
      list.querySelectorAll('[data-id]').forEach(b=>b.addEventListener('click',()=>{
        list.querySelector('.active')?.classList.remove('active');
        b.classList.add('active');
        selectRecord(b.dataset.id,false);
      }));
    } catch(e) { list.innerHTML=`<p class="admin-empty">${esc(e.message)}</p>`; }
  }
  async function selectRecord(id,refreshList=true) {
    selectedId=id; $('#emptyState').hidden=true;$('#createPanel').hidden=true;$('#recordPanel').hidden=false;
    try {
      const data=await api(`/api/admin/tracking/${encodeURIComponent(id)}`); const r=data.record;
      $('#recordTitle').textContent=r.orderReference;$('#statusPill').textContent=r.status;
      const generate=$('#generateTracking');generate.hidden=!!r.trackingNumber;generate.onclick=async()=>{generate.disabled=true;try{await api(`/api/admin/tracking/${encodeURIComponent(id)}/generate`,{method:'POST',body:JSON.stringify({notify:$('#updateForm').elements.notify.checked})});await selectRecord(id);}catch(e){alert(e.message);generate.disabled=false;}};
      $('#summary').innerHTML=[['Tracking number',r.trackingNumber],['Customer',r.customerName||'—'],['Email',r.customerEmail],['Order date',r.orderDate?new Date(r.orderDate).toLocaleDateString('en-GB'):'—']].map(([k,v])=>`<div><small>${esc(k)}</small><strong>${esc(v)}</strong></div>`).join('');
      const f=$('#updateForm');fillOptions($('#statusSelect'),statuses,r.status);fillOptions($('#providerSelect'),providers,r.provider);
      f.elements.riderName.value=r.riderName||'';f.elements.riderPhone.value=r.riderPhone||'';f.elements.location.value=r.location||'';f.elements.estimatedDelivery.value=r.estimatedDelivery?String(r.estimatedDelivery).slice(0,10):'';f.elements.latitude.value=r.latitude??'';f.elements.longitude.value=r.longitude??'';f.elements.note.value=r.note||'';f.elements.notify.checked=true;
      $('#historyList').innerHTML=(r.history||[]).length?r.history.map(h=>{const changes=Object.entries(h.change_data||{}).map(([key,v])=>`${key}: ${v.from??'—'} → ${v.to??'—'}`).join(' · ');return `<li><strong>${esc(h.status)}</strong><small>${esc(dateTime(h.created_at))} · by ${esc(h.admin_email)}</small>${h.location?`<p>${esc(h.location)}</p>`:''}${h.note?`<p>${esc(h.note)}</p>`:''}${h.estimated_delivery?`<p>ETA ${esc(String(h.estimated_delivery).slice(0,10))}</p>`:''}${changes?`<p>${esc(changes)}</p>`:''}</li>`;}).join(''):'<li class="muted">No updates yet.</li>';
      const mails=data.notifications||[], attempts=data.attempts||[];
      $('#mailList').innerHTML=mails.length?mails.map(n=>{const history=attempts.filter(a=>String(a.notification_id)===String(n.id));return `<div class="mail-item"><strong>${esc(n.event)}</strong><small>${esc(n.recipient)} · ${esc(dateTime(n.created_at))}</small><small class="${esc(n.status)}">Latest: ${esc(n.status)}${n.error?`: ${esc(n.error)}`:''}</small>${history.map(a=>`<small>Attempt ${esc(a.attempt_number)}: <span class="${esc(a.status)}">${esc(a.status)}</span>${a.error?` — ${esc(a.error)}`:''} · ${esc(dateTime(a.created_at))}</small>`).join('')}${['failed','bounced'].includes(n.status)?`<button type="button" data-retry="${esc(n.id)}">Retry email</button>`:''}</div>`;}).join(''):'<div class="admin-empty">No customer emails sent.</div>';
      $('#mailList').querySelectorAll('[data-retry]').forEach(b=>b.addEventListener('click',async()=>{b.disabled=true;try{await api(`/api/admin/notifications/${b.dataset.retry}/retry`,{method:'POST',body:'{}'});await selectRecord(id);}catch(e){b.disabled=false;alert(e.message);}}));
      if(refreshList)await refreshTracking();
    } catch(e) { $('#recordPanel').hidden=true;$('#emptyState').hidden=false;$('#emptyState').innerHTML=`<h2>Could not load shipment</h2><p class="muted">${esc(e.message)}</p>`; }
  }
  $('#loginForm').addEventListener('submit',async e=>{
    e.preventDefault();const msg=$('#loginMessage');message(msg,'Signing in…');
    try {await api('/api/admin/login',{method:'POST',body:JSON.stringify({email:$('#loginEmail').value,password:$('#loginPassword').value,remember:true})});token='';sessionStorage.removeItem(tokenKey);$('#loginPassword').value='';await showApp();}
    catch(error){message(msg,error.message,'error');}
  });
  function refreshTracking(){
    clearTimeout(searchTimer);
    return loadRecords($('#searchInput').value.trim());
  }
  $('#trackingTab').addEventListener('click',refreshTracking);
  async function showApp(){
    try{
      const me=await api('/api/admin/me');
      const missing=me.missingEmailSettings||[];
      $('#emailSetupMessage').hidden=!missing.length;
      $('#emailSetupMessage').textContent=missing.length?'Email setup needed: add '+missing.join(', ')+' in Railway → Tracking API → Variables, redeploy, then retry the failed email.':'';
      loginPanel.hidden=true;app.hidden=false;
      fillOptions($('#statusSelect'),statuses,statuses[0]);
      fillOptions($('#providerSelect'),providers,providers[0]);
      if(studio)await studio.home();
      else await refreshTracking();
    }catch(error){message($('#loginMessage'),error.message,'error');}
  }
  $('#logoutButton').addEventListener('click',async()=>{try{await api('/api/admin/logout',{method:'POST',body:'{}'});signOut();}catch(error){alert('Could not sign out: '+error.message);}});
  $('#newButton').addEventListener('click',()=>{selectedId=null;$('#emptyState').hidden=true;$('#recordPanel').hidden=true;$('#createPanel').hidden=false;$('#createMessage').textContent='';$('#createForm').reset();$('#createForm').elements.notify.checked=true;});
  document.querySelectorAll('[data-close-create]').forEach(b=>b.addEventListener('click',()=>{$('#createPanel').hidden=true;$('#emptyState').hidden=false;}));
  $('#searchInput').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>loadRecords($('#searchInput').value.trim()),220);});
  $('#createForm').addEventListener('submit',async e=>{
    e.preventDefault();const f=e.currentTarget, msg=$('#createMessage'), d=Object.fromEntries(new FormData(f));
    const products=String(d.products||'').split(/\r?\n/).map(title=>title.trim()).filter(Boolean).map(title=>({title,quantity:1}));
    message(msg,'Creating tracking number…');
    try{const data=await api('/api/admin/tracking',{method:'POST',body:JSON.stringify({...d,products,notify:f.elements.notify.checked})});message(msg,`Created ${data.record.trackingNumber}.`,'success');await selectRecord(data.record.id);}
    catch(error){message(msg,error.message,'error');}
  });
  $('#updateForm').addEventListener('submit',async e=>{
    e.preventDefault();if(!selectedId)return;const f=e.currentTarget,d=Object.fromEntries(new FormData(f));d.notify=f.elements.notify.checked;
    const msg=$('#updateMessage');message(msg,'Publishing update…');
    try{await api(`/api/admin/tracking/${encodeURIComponent(selectedId)}`,{method:'PATCH',body:JSON.stringify(d)});message(msg,'Tracking details updated.','success');await selectRecord(selectedId);}
    catch(error){message(msg,error.message,'error');}
  });
  showApp();
})();
