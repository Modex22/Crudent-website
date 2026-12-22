(() => {
  if (document.body?.dataset.view !== 'lookbook') return;
  const form = document.getElementById('lookSubmitForm');
  const grid = document.getElementById('lookGrid');
  const message = document.getElementById('lookSubmitMessage');
  if (!form || !grid) return;

  const photoName = document.getElementById('lookPhotoName');
  const photoAction = document.getElementById('lookPhotoAction');
  function updatePhotoChoice() {
    const file = form.elements.photo.files?.[0];
    if (photoName) photoName.textContent = file ? file.name : 'No photo selected';
    if (photoAction) photoAction.textContent = file ? 'Change photo' : 'Choose photo';
  }
  form.elements.photo.addEventListener('change', updatePhotoChoice);
  form.addEventListener('reset', () => queueMicrotask(updatePhotoChoice));
  updatePhotoChoice();

  const apiBase = String(window.CRUDENT_TRACKING_API_BASE || '').replace(/\/$/, '');
  const endpoint = path => apiBase + path;
  const setMessage = (text, kind = '') => {
    if (!message) return;
    message.textContent = text;
    message.className = 'look-submit-message' + (kind ? ' ' + kind : '');
  };

  function readFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('The photo could not be read.'));
      reader.readAsDataURL(file);
    });
  }

  async function loadApprovedPhotos() {
    try {
      const response = await fetch(endpoint('/api/lookbook'));
      if (!response.ok) return;
      const data = await response.json();
      (Array.isArray(data.photos) ? data.photos : []).forEach((photo, index) => {
        if (!photo.imageUrl || grid.querySelector(`[data-fan-photo="${CSS.escape(String(photo.id))}"]`)) return;
        const figure = document.createElement('figure');
        figure.className = 'look-i';
        figure.dataset.fanPhoto = photo.id;
        figure.style.setProperty('--i', grid.children.length + index);
        figure.style.setProperty('--ar', '1');
        const image = document.createElement('img');
        image.src = endpoint(photo.imageUrl);
        image.alt = photo.caption || 'Crudent fan gallery photo';
        image.loading = 'lazy';
        image.draggable = false;
        figure.appendChild(image);
        grid.appendChild(figure);
      });
      if (typeof enhanceLookGrid === 'function') enhanceLookGrid();
    } catch (_) {}
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const file = form.elements.photo.files?.[0];
    if (!file) return setMessage('Choose a photo first.', 'error');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return setMessage('Use a JPG, PNG, or WebP photo.', 'error');
    if (file.size > 5 * 1024 * 1024) return setMessage('Photo must be 5 MB or smaller.', 'error');
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    setMessage('Sending your photo…');
    try {
      const dataUrl = await readFile(file);
      const response = await fetch(endpoint('/api/lookbook/submissions'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.elements.name.value.trim(),
          email: form.elements.email.value.trim(),
          caption: form.elements.caption.value.trim(),
          consent: form.elements.consent.checked,
          image: { mime: file.type, data: dataUrl }
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'The photo could not be submitted.');
      form.reset();
      setMessage('Thanks — your photo is waiting for approval.', 'ok');
    } catch (error) {
      setMessage(error.message || 'The photo could not be submitted.', 'error');
    } finally {
      button.disabled = false;
    }
  });

  loadApprovedPhotos();
})();
