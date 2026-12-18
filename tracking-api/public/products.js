window.createProductAdmin = function createProductAdmin(api, message) {
  const $ = selector => document.querySelector(selector);
  const form = $('#productForm');
  const list = $('#productList');
  const photos = $('#productPhotos');
  const variants = $('#productVariants');
  const feedback = $('#productMessage');
  const fields = form.elements;
  const trackingTab = $('#trackingTab');
  const productsTab = $('#productsTab');
  const lookbookTab = $('#lookbookTab');
  const lookbookWorkspace = $('#lookbookWorkspace');
  let storeOrigin = '';
  let catalog = [];
  let current = null;
  let images = [];
  let busy = false;
  let session = 0;

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function button(text, label, handler) {
    const element = node('button', text, 'button');
    element.type = 'button';
    if (label) element.setAttribute('aria-label', label);
    element.addEventListener('click', handler);
    return element;
  }

  function status(record) {
    if (!record?.published) return 'Draft';
    return record.hasDraft ? 'Published · draft changes' : 'Published';
  }

  function renderList() {
    const query = $('#productSearch').value.trim().toLowerCase();
    const matches = catalog.filter(({ product }) => (product.title + ' ' + product.handle).toLowerCase().includes(query));
    $('#productCount').textContent = matches.length + (matches.length === 1 ? ' product' : ' products');
    list.replaceChildren(...matches.map(record => {
      const { title, handle } = record.product;
      const active = handle === current?.product.handle;
      const item = button('', null, () => open(record));
      item.className = 'record-button' + (active ? ' active' : '');
      item.setAttribute('aria-pressed', String(active));
      item.append(node('strong', title), node('small', status(record)));
      return item;
    }));
    if (!matches.length) list.append(node('p', 'No products match your search.', 'admin-empty'));
  }

  async function loadProducts() {
    const activeSession = session;
    try {
      const data = await api('/api/admin/products');
      if (activeSession !== session) return;
      catalog = data.products;
      storeOrigin = data.storefrontOrigin;
      renderList();
    } catch (error) {
      if (activeSession === session) list.replaceChildren(node('p', error.message, 'admin-empty'));
    }
  }

  function renderPhotos() {
    photos.replaceChildren(...images.map((src, index) => {
      const item = node('li', '', 'product-photo');
      const image = node('img');
      image.alt = 'Product photo ' + (index + 1);
      image.loading = 'lazy';
      image.src = src.startsWith('/') ? src : storeOrigin + '/' + src;
      const controls = node('div', '', 'photo-controls');
      function move(to) {
        [images[index], images[to]] = [images[to], images[index]];
        renderPhotos();
        photos.children[to].querySelector('button:not([disabled])')?.focus();
      }
      const up = button('↑', 'Move photo ' + (index + 1) + ' earlier', () => move(index - 1));
      const down = button('↓', 'Move photo ' + (index + 1) + ' later', () => move(index + 1));
      up.disabled = index === 0;
      down.disabled = index === images.length - 1;
      controls.append(up, down, button('Remove', 'Remove photo ' + (index + 1), () => {
        images.splice(index, 1);
        renderPhotos();
        $('#productUpload').focus();
      }));
      item.append(image, node('span', index === 0 ? 'Cover photo' : 'Photo ' + (index + 1), 'small'), controls);
      return item;
    }));
  }

  function inputField(label, key, value, attributes) {
    const container = node('label', label);
    const input = node('input');
    Object.assign(input, attributes);
    input.dataset.field = key;
    if (input.type === 'checkbox') input.checked = Boolean(value);
    else input.value = value ?? '';
    container.append(input);
    return container;
  }

  function addSize(variant = {}, focus = false) {
    const row = node('div', '', 'product-variant');
    row.dataset.id = variant.id || '';
    row.append(
      inputField('Size', 'size', variant.o?.[0], { required: true, maxLength: 30, placeholder: 'e.g. XL' }),
      inputField('Colorway', 'colorway', variant.o?.[1], { maxLength: 40, placeholder: 'e.g. Black / Red' }),
      inputField('Selling price (₦)', 'price', variant.p ? variant.p / 100 : '', { type: 'number', required: true, min: '0.01', step: '0.01' }),
      inputField('Original price (₦)', 'original', variant.w ? variant.w / 100 : '', { type: 'number', min: '0.01', step: '0.01' }),
      inputField('Stock', 'stock', variant.s, { type: 'number', min: '0', max: '100000', step: '1' }),
      inputField('Available', 'enabled', variant.en !== false, { type: 'checkbox' }),
      button('Remove variant', null, () => {
        if (variants.childElementCount < 2) return message(feedback, 'Keep at least one variant.', 'error');
        row.remove();
        $('#addProductSize').focus();
      })
    );
    variants.append(row);
    if (focus) row.querySelector('input').focus();
  }

  function paintStatus() {
    $('#productStatus').textContent = status(current);
    $('#unpublishProduct').hidden = !current?.published;
  }

  function open(record, shouldFocus = true) {
    if (busy) return;
    current = record || null;
    const product = record?.product;
    $('#productEmpty').hidden = true;
    form.hidden = false;
    form.reset();
    fields.title.value = product?.title || '';
    fields.handle.value = product?.handle || '';
    fields.handle.readOnly = Boolean(record);
    fields.handle.dataset.custom = '';
    fields.text.value = product?.text || '';
    fields.soldOut.checked = product?.soldOut === true;
    $('#productTitle').textContent = product ? 'Edit product' : 'New product';
    paintStatus();
    message(feedback, '');
    images = [...(product?.images || [])];
    renderPhotos();
    variants.replaceChildren();
    (product?.variants || [{ o: ['s'] }]).forEach(variant => addSize(variant));
    renderList();
    if (shouldFocus) fields.title.focus();
  }

  function setBusy(value) {
    busy = value;
    form.querySelectorAll('button, input, textarea').forEach(control => {
      if (!value && photos.contains(control)) return;
      control.disabled = value;
    });
    if (!value) renderPhotos();
  }

  function toMinorUnits(value) {
    return value === '' ? null : Math.round(Number(value) * 100);
  }

  function serialize() {
    return {
      title: fields.title.value,
      text: fields.text.value,
      soldOut: fields.soldOut.checked,
      images,
      variants: Array.from(variants.children, row => {
        const field = key => row.querySelector('[data-field="' + key + '"]');
        return {
          id: row.dataset.id,
          o: [field('size').value, field('colorway').value.trim()],
          p: toMinorUnits(field('price').value),
          w: toMinorUnits(field('original').value),
          s: field('stock').value === '' ? null : Number(field('stock').value),
          en: field('enabled').checked
        };
      })
    };
  }

  async function save(action) {
    if (busy) return;
    const activeSession = session;
    const handle = fields.handle.value;
    const body = JSON.stringify({ action, version: current?.version || 0, product: serialize() });
    setBusy(true);
    message(feedback, 'Saving…');
    try {
      const record = await api('/api/admin/products/' + encodeURIComponent(handle), { method: 'PUT', body });
      if (activeSession !== session) return;
      setBusy(false);
      catalog = [...catalog.filter(entry => entry.product.handle !== handle), record]
        .sort((a, b) => a.product.title.localeCompare(b.product.title));
      if (action === 'unpublish') {
        current = record;
        paintStatus();
        renderList();
      } else {
        open(record, false);
      }
      const text = { draft: 'Draft saved.', publish: 'Product published.', unpublish: 'Product unpublished. The draft is saved.' };
      message(feedback, text[action], 'success');
    } catch (error) {
      if (activeSession === session) message(feedback, error.message, 'error');
    } finally {
      if (activeSession === session && busy) setBusy(false);
    }
  }

  function showProducts(show) {
    $('#trackingWorkspace').hidden = show;
    $('#productsWorkspace').hidden = !show;
    if (lookbookWorkspace) lookbookWorkspace.hidden = true;
    trackingTab.setAttribute('aria-pressed', String(!show));
    productsTab.setAttribute('aria-pressed', String(show));
    lookbookTab?.setAttribute('aria-pressed', 'false');
    if (show) loadProducts();
  }

  function showLookbook() {
    $('#trackingWorkspace').hidden = true;
    $('#productsWorkspace').hidden = true;
    if (lookbookWorkspace) lookbookWorkspace.hidden = false;
    trackingTab.setAttribute('aria-pressed', 'false');
    productsTab.setAttribute('aria-pressed', 'false');
    lookbookTab?.setAttribute('aria-pressed', 'true');
    window.__fanLookbookAdmin?.load();
  }

  trackingTab.addEventListener('click', () => showProducts(false));
  productsTab.addEventListener('click', () => showProducts(true));
  lookbookTab?.addEventListener('click', showLookbook);
  $('#productSearch').addEventListener('input', renderList);
  $('#newProduct').addEventListener('click', () => open(null));
  $('#addProductSize').addEventListener('click', () => {
    if (variants.childElementCount >= 30) return message(feedback, 'You can add up to 30 size and color combinations.', 'error');
    addSize({}, true);
  });
  fields.handle.addEventListener('input', () => { fields.handle.dataset.custom = 'true'; });
  fields.title.addEventListener('input', () => {
    if (!current && !fields.handle.dataset.custom) {
      fields.handle.value = fields.title.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 100).replace(/^-+|-+$/g, '');
    }
  });
  $('#productUpload').addEventListener('change', async event => {
    const input = event.currentTarget;
    const files = Array.from(input.files);
    if (!files.length) return;
    input.value = '';
    if (images.length + files.length > 12) return message(feedback, 'You can add up to 12 photos.', 'error');
    const activeSession = session;
    setBusy(true);
    message(feedback, 'Uploading photos…');
    try {
      for (const file of files) {
        if (file.size > 5 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
          throw new Error('Choose JPG, PNG, or WebP photos up to 5 MB.');
        }
        const result = await api('/api/admin/products/images', {
          method: 'POST', headers: { 'Content-Type': file.type }, body: file
        });
        if (activeSession !== session) return;
        if (!images.includes(result.src)) images.push(result.src);
      }
      message(feedback, 'Photos added. Save or publish to keep them on this product.', 'success');
    } catch (error) {
      if (activeSession === session) message(feedback, error.message, 'error');
    } finally {
      if (activeSession === session) setBusy(false);
    }
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    save(event.submitter?.value || 'draft');
  });
  $('#unpublishProduct').addEventListener('click', () => save('unpublish'));

  return {
    reset() {
      session++;
      setBusy(false);
      current = null;
      catalog = [];
      images = [];
      form.hidden = true;
      form.reset();
      photos.replaceChildren();
      variants.replaceChildren();
      list.replaceChildren();
      $('#productEmpty').hidden = false;
      $('#productSearch').value = '';
      showProducts(false);
    }
  };
};
