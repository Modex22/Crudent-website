window.createLookbookAdmin = function createLookbookAdmin(api, message) {
  const $ = selector => document.querySelector(selector);
  const list = $('#lookbookSubmissionList');
  const filter = $('#lookbookStatusFilter');
  const feedback = $('#lookbookAdminMessage');
  const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[character]));
  let loaded = false;

  function setMessage(text, kind = '') {
    if (!feedback) return;
    feedback.textContent = text;
    feedback.className = 'message' + (kind ? ` ${kind}` : '');
  }

  async function load() {
    if (!list) return;
    list.innerHTML = '<p class="admin-empty">Loading fan submissions…</p>';
    try {
      const data = await api(`/api/admin/lookbook?status=${encodeURIComponent(filter.value)}`);
      const submissions = data.submissions || [];
      list.innerHTML = submissions.length ? submissions.map(item => `
        <article class="fan-submission-card">
          <img src="${esc(item.imageUrl)}" alt="${esc(item.caption || 'Fan photo')}" loading="lazy">
          <div class="fan-submission-details">
            <strong>${esc(item.name || 'Anonymous fan')}</strong>
            <small>${esc(item.email)} · ${esc(new Date(item.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }))}</small>
            ${item.caption ? `<p>${esc(item.caption)}</p>` : ''}
            <span class="status-pill">${esc(item.status)}</span>
            ${item.status === 'pending' ? `<div class="fan-submission-actions"><button class="button primary" type="button" data-look-action="approve" data-look-id="${esc(item.id)}">Approve</button><button class="button quiet" type="button" data-look-action="reject" data-look-id="${esc(item.id)}">Reject</button></div>` : ''}
          </div>
        </article>`).join('') : `<p class="admin-empty">No ${esc(filter.value)} fan submissions.</p>`;
      list.querySelectorAll('[data-look-action]').forEach(button => button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await api(`/api/admin/lookbook/${encodeURIComponent(button.dataset.lookId)}`, {
            method: 'PATCH', body: JSON.stringify({ action: button.dataset.lookAction })
          });
          setMessage(button.dataset.lookAction === 'approve' ? 'Photo approved.' : 'Photo rejected.', 'success');
          await load();
        } catch (error) {
          button.disabled = false;
          setMessage(error.message, 'error');
        }
      }));
      loaded = true;
    } catch (error) {
      list.innerHTML = `<p class="admin-empty">${esc(error.message)}</p>`;
    }
  }

  filter?.addEventListener('change', load);
  const controller = { load, reset: () => { loaded = false; list && (list.innerHTML = ''); } };
  window.__fanLookbookAdmin = controller;
  return controller;
};
