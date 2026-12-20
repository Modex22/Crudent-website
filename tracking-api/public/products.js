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
  let sizes = [];
  let colorways = [];
  let nextKey = 0;
  const colors = {
    black: '#000000', white: '#ffffff', red: '#ff0000', blue: '#0000ff', green: '#008000',
    yellow: '#ffff00', orange: '#ffa500', purple: '#800080', pink: '#ffc0cb', brown: '#a52a2a',
    grey: '#808080', gray: '#808080', navy: '#000080', beige: '#f5f5dc', cream: '#fffdd0',
    gold: '#ffd700', silver: '#c0c0c0', burgundy: '#800020', olive: '#808000', teal: '#008080',
    maroon: '#800000', khaki: '#c3b091', tan: '#d2b48c', lavender: '#e6e6fa'
  };
  const namedColors = Object.keys(colors);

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

  function renderPhotos(target = photos, paths = images, upload = $('#productUpload')) {
    const refresh = () => renderPhotos(target, paths, upload);
    target.replaceChildren(...paths.map((src, index) => {
      const item = node('li', '', 'product-photo');
      const image = node('img');
      image.alt = 'Product photo ' + (index + 1);
      image.loading = 'lazy';
      image.src = src.startsWith('/') ? src : storeOrigin + '/' + src;
      const controls = node('div', '', 'photo-controls');
      function move(to) {
        [paths[index], paths[to]] = [paths[to], paths[index]];
        refresh();
        target.children[to].querySelector('button:not([disabled])')?.focus();
      }
      const up = button('↑', 'Move photo ' + (index + 1) + ' earlier', () => move(index - 1));
      const down = button('↓', 'Move photo ' + (index + 1) + ' later', () => move(index + 1));
      up.disabled = index === 0;
      down.disabled = index === paths.length - 1;
      controls.append(up, down, button('Remove', 'Remove photo ' + (index + 1), () => {
        paths.splice(index, 1);
        refresh();
        upload.focus();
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

  function colorHex(name) {
    const value = name.trim().toLowerCase();
    if (/^#[\da-f]{6}$/.test(value)) return value;
    return Object.hasOwn(colors, value) ? colors[value] : '';
  }

  function colorName(hex) {
    const name = namedColors.find(key => colors[key] === hex);
    return name ? name[0].toUpperCase() + name.slice(1) : hex;
  }

  function sizeField(size) {
    const label = inputField('Size', 'size', size.name, { required: true, maxLength: 30, placeholder: 'e.g. XL' });
    label.querySelector('input').addEventListener('input', event => {
      size.name = event.target.value;
      variants.querySelectorAll('[data-size="' + size.key + '"]').forEach(element => {
        element.textContent = size.name.trim() || 'Unnamed size';
      });
    });
    const row = node('div', '', 'product-size');
    row.append(label, button('Remove size', 'Remove size ' + (size.name || ''), () => {
      if (sizes.length < 2) return message(feedback, 'Keep at least one size.', 'error');
      sizes = sizes.filter(item => item !== size);
      colorways.forEach(color => color.variants.delete(size.key));
      renderVariants();
      $('#addProductSize').focus();
    }));
    return row;
  }

  function variantRow(size, color) {
    const variant = color.variants.get(size.key);
    const row = node('div', '', 'product-variant');
    row.dataset.id = variant.id || '';
    const sizeLabel = node('strong', size.name.trim() || 'Unnamed size', 'product-variant-size');
    sizeLabel.dataset.size = size.key;
    row.append(sizeLabel);
    for (const [label, key, value, attributes] of [
      ['Selling price (₦)', 'price', variant.p === '' ? '' : variant.p / 100, { type: 'number', required: true, min: '0.01', step: '0.01' }],
      ['Original price (₦)', 'original', variant.w === '' ? '' : variant.w / 100, { type: 'number', min: '0.01', step: '0.01' }],
      ['Stock', 'stock', variant.s, { type: 'number', min: '0', max: '100000', step: '1' }],
      ['Available', 'enabled', variant.en, { type: 'checkbox' }]
    ]) {
      const field = inputField(label, key, value, attributes);
      const control = field.querySelector('input');
      control.addEventListener('input', () => {
        const property = { price: 'p', original: 'w', stock: 's', enabled: 'en' }[key];
        variant[property] = key === 'enabled' ? control.checked : control.value === '' ? '' : key === 'stock' ? Number(control.value) : toMinorUnits(control.value);
      });
      row.append(field);
    }
    return row;
  }

  function colorField(color) {
    const header = node('div', '', 'product-colorway');
    const label = inputField('Colorway', 'colorway', color.name, { maxLength: 40, placeholder: 'e.g. Black / Red' });
    const name = label.querySelector('input');
    const picker = inputField('Pick color', 'color', color.hex || colorHex(color.name) || '#000000', { type: 'color' });
    const control = picker.querySelector('input');
    control.setAttribute('aria-label', 'Pick color');
    name.addEventListener('input', () => {
      color.name = name.value;
      if (!color.hex) control.value = colorHex(color.name) || '#000000';
    });
    control.addEventListener('input', () => {
      color.hex = control.value;
      if (!color.name.trim() || colorHex(color.name) || /^#[\da-f]{6}$/i.test(color.name.trim())) {
        color.name = colorName(control.value);
        name.value = color.name;
      }
    });
    header.append(picker, label);
    header.append(button('Remove colorway', 'Remove colorway ' + (color.name || ''), () => {
      if (colorways.length > 1) colorways = colorways.filter(item => item !== color);
      else { color.name = ''; color.hex = ''; color.active = false; color.images = []; }
      renderVariants();
      $('#addProductColor').focus();
    }));
    return header;
  }

  function colorPhotos(color) {
    const section = node('div', '', 'color-photos');
    const heading = node('strong', 'Colorway photos');
    const input = node('input');
    input.type = 'file';
    input.accept = $('#productUpload').accept;
    input.multiple = true;
    input.id = 'colorUpload-' + color.key;
    const label = node('label', '+ Add photos', 'button');
    label.htmlFor = input.id;
    const gallery = node('ol', '', 'product-photos');
    const note = node('p', '', 'hint');
    note.setAttribute('role', 'status');
    input.addEventListener('change', () => uploadPhotos(input, color.images, note));
    section.append(heading, input, label, gallery, note);
    renderPhotos(gallery, color.images, input);
    return section;
  }

  function renderVariants() {
    const sizeList = $('#productSizes');
    sizeList.replaceChildren(...sizes.map(sizeField));
    variants.replaceChildren(...colorways.map(color => {
      const group = node('section', '', 'product-color-group');
      if (color.active) group.append(colorField(color), colorPhotos(color));
      group.append(...sizes.map(size => variantRow(size, color)));
      return group;
    }));
  }

  function variantFor(source = {}) {
    return {
      id: source.id || '', p: source.p ?? '', w: source.w ?? '', s: source.s ?? '',
      en: source.en !== false
    };
  }

  function addSize() {
    if (sizes.length * colorways.length >= 30) return message(feedback, 'You can add up to 30 size and color combinations.', 'error');
    const size = { key: ++nextKey, name: '' };
    const template = sizes[0];
    sizes.push(size);
    colorways.forEach(color => {
      const source = color.variants.get(template.key);
      color.variants.set(size.key, variantFor({ p: source.p, w: source.w }));
    });
    renderVariants();
    const inputs = $('#productSizes').querySelectorAll('input');
    inputs[inputs.length - 1].focus();
  }

  function addColorway() {
    if ((colorways.length + 1) * sizes.length > 30) return message(feedback, 'You can add up to 30 size and color combinations.', 'error');
    colorways.forEach(color => { color.active = true; });
    const color = { key: ++nextKey, name: '', hex: '', active: true, images: [], variants: new Map() };
    const template = colorways[0];
    sizes.forEach(size => {
      const source = template.variants.get(size.key);
      color.variants.set(size.key, variantFor({ p: source.p, w: source.w }));
    });
    colorways.push(color);
    renderVariants();
    variants.lastElementChild.querySelector('[data-field="colorway"]').focus();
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
    sizes = [];
    colorways = [];
    nextKey = 0;
    (product?.variants || [{ o: ['s'] }]).forEach(variant => {
      const sizeName = variant.o?.[0] || '';
      const colorName = variant.o?.[1] || '';
      let size = sizes.find(item => item.name.toLowerCase() === sizeName.toLowerCase());
      if (!size) { size = { key: ++nextKey, name: sizeName }; sizes.push(size); }
      let color = colorways.find(item => item.name.toLowerCase() === colorName.toLowerCase());
      if (!color) {
        const paths = product?.colorwayImages?.[colorName.toLowerCase()];
        color = { key: ++nextKey, name: colorName, hex: '', active: Boolean(colorName),
          images: Array.isArray(paths) ? [...paths] : [], variants: new Map() };
        colorways.push(color);
      }
      if (variant.colorHex) color.hex = variant.colorHex;
      if (color.hex) color.active = true;
      color.variants.set(size.key, variantFor(variant));
    });
    colorways.forEach(color => sizes.forEach(size => {
      if (!color.variants.has(size.key)) color.variants.set(size.key, variantFor());
    }));
    renderVariants();
    renderList();
    if (shouldFocus) fields.title.focus();
  }

  function setBusy(value) {
    busy = value;
    form.querySelectorAll('button, input, textarea').forEach(control => {
      if (!value && control.closest('.product-photos')) return;
      control.disabled = value;
    });
    if (!value) {
      renderPhotos();
      for (const color of colorways) {
        const input = $('#colorUpload-' + color.key);
        if (input) renderPhotos(input.parentElement.querySelector('ol'), color.images, input);
      }
    }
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
      colorwayImages: Object.fromEntries(colorways.filter(color => color.images.length)
        .map(color => [color.name.trim().toLowerCase(), color.images])),
      variants: colorways.flatMap(color => sizes.map(size => {
        const variant = color.variants.get(size.key);
        return {
          id: variant.id, o: [size.name, color.name.trim()],
          ...(color.hex ? { colorHex: color.hex } : {}),
          p: variant.p === '' ? null : variant.p,
          w: variant.w === '' ? null : variant.w,
          s: variant.s === '' ? null : Number(variant.s), en: variant.en
        };
      }))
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
  $('#addProductSize').addEventListener('click', addSize);
  $('#addProductColor').addEventListener('click', addColorway);
  fields.handle.addEventListener('input', () => { fields.handle.dataset.custom = 'true'; });
  fields.title.addEventListener('input', () => {
    if (!current && !fields.handle.dataset.custom) {
      fields.handle.value = fields.title.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 100).replace(/^-+|-+$/g, '');
    }
  });
  $('#productUpload').addEventListener('change', event => uploadPhotos(event.currentTarget, images, feedback));
  async function uploadPhotos(input, paths, note) {
    const files = Array.from(input.files);
    if (!files.length) return;
    input.value = '';
    if (paths.length + files.length > 12) return message(note, 'You can add up to 12 photos per gallery.', 'error');
    const activeSession = session;
    setBusy(true);
    message(note, 'Uploading photos…');
    try {
      for (const file of files) {
        if (file.size > 5 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
          throw new Error('Choose JPG, PNG, or WebP photos up to 5 MB.');
        }
        const result = await api('/api/admin/products/images', {
          method: 'POST', headers: { 'Content-Type': file.type }, body: file
        });
        if (activeSession !== session) return;
        if (!paths.includes(result.src)) paths.push(result.src);
      }
      message(note, 'Photos added. Save or publish to keep them.', 'success');
    } catch (error) {
      if (activeSession === session) message(note, error.message, 'error');
    } finally {
      if (activeSession === session) setBusy(false);
    }
  }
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
      $('#productSizes').replaceChildren();
      sizes = [];
      colorways = [];
      list.replaceChildren();
      $('#productEmpty').hidden = false;
      $('#productSearch').value = '';
      showProducts(false);
    }
  };
};
