/* Virtual wardrobe - app logic. No dependencies. */
(() => {
  'use strict';

  // ---------- Constants ----------
  const CATEGORIES = {
    'Tops': ['T-shirt', 'Shirt', 'Blouse', 'Sweater', 'Hoodie', 'Tank top', 'Polo', 'Other'],
    'Bottoms': ['Jeans', 'Trousers', 'Chinos', 'Shorts', 'Skirt', 'Leggings', 'Other'],
    'Dresses': ['Dress', 'Jumpsuit', 'Other'],
    'Outerwear': ['Jacket', 'Coat', 'Blazer', 'Cardigan', 'Gilet', 'Other'],
    'Shoes': ['Trainers', 'Boots', 'Sandals', 'Heels', 'Flats', 'Loafers', 'Other'],
    'Accessories': ['Hat', 'Scarf', 'Belt', 'Jewellery', 'Sunglasses', 'Watch', 'Other'],
    'Bags': ['Backpack', 'Handbag', 'Tote', 'Other'],
    'Activewear': ['Top', 'Bottoms', 'Jacket', 'Other'],
    'Sleep & Underwear': ['Pyjamas', 'Underwear', 'Socks', 'Other'],
    'Other': ['Other'],
  };
  const CATEGORY_ICONS = {
    'Tops': '&#128085;', 'Bottoms': '&#128086;', 'Dresses': '&#128087;', 'Outerwear': '&#129509;',
    'Shoes': '&#128095;', 'Accessories': '&#128082;', 'Bags': '&#128092;', 'Activewear': '&#127939;',
    'Sleep & Underwear': '&#128564;', 'Other': '&#128230;',
  };
  const COLORS = [
    ['Black', '#111'], ['White', '#fafafa'], ['Grey', '#8a8f98'], ['Navy', '#1b2a4a'], ['Blue', '#2f6fed'],
    ['Light blue', '#9ec5f5'], ['Green', '#2e8b57'], ['Olive', '#6b7c3a'], ['Yellow', '#f2c94c'],
    ['Orange', '#f2994a'], ['Red', '#d64545'], ['Pink', '#f19ac0'], ['Purple', '#7b4fb0'],
    ['Brown', '#7a4b2a'], ['Beige', '#d9c3a3'], ['Cream', '#f4ecd8'], ['Multi', 'linear-gradient(135deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f)'],
  ];
  const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
  const PHOTO_MAX = 1400;
  const THUMB_MAX = 400;

  // ---------- State ----------
  const state = {
    route: 'closet',
    items: [],
    outfits: [],
    filter: { category: 'All', search: '', season: '', color: '', sort: 'newest', favorites: false, hideLaundry: false },
    urls: new Map(), // id -> { thumb, photo }
    addQueue: [],
  };

  // ---------- Helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = (ts) => (ts ? new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'Never');
  const daysAgo = (ts) => (ts ? Math.floor((Date.now() - ts) / 86400000) : null);

  function toast(msg, ms = 2200) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), ms);
  }

  function urlFor(item, kind = 'thumb') {
    let entry = state.urls.get(item.id);
    if (!entry) { entry = {}; state.urls.set(item.id, entry); }
    if (!entry[kind]) {
      const blob = item[kind] || item.photo;
      if (blob) entry[kind] = URL.createObjectURL(blob);
    }
    return entry[kind] || '';
  }
  function revokeUrls(id) {
    const entry = state.urls.get(id);
    if (!entry) return;
    Object.values(entry).forEach((u) => URL.revokeObjectURL(u));
    state.urls.delete(id);
  }

  // ---------- Image processing ----------
  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read image')); };
      img.src = url;
    });
  }
  function resizeToBlob(img, max, quality) {
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  }
  async function processPhoto(file) {
    const img = await loadImage(file);
    const [photo, thumb] = await Promise.all([resizeToBlob(img, PHOTO_MAX, 0.85), resizeToBlob(img, THUMB_MAX, 0.75)]);
    return { photo, thumb };
  }

  // ---------- Data ----------
  async function loadAll() {
    [state.items, state.outfits] = await Promise.all([DB.items.all(), DB.outfits.all()]);
  }
  async function saveItem(item) {
    item.updatedAt = Date.now();
    await DB.items.put(item);
    const i = state.items.findIndex((x) => x.id === item.id);
    if (i >= 0) state.items[i] = item; else state.items.push(item);
  }
  async function deleteItem(id) {
    await DB.items.remove(id);
    state.items = state.items.filter((x) => x.id !== id);
    revokeUrls(id);
    // Remove from outfits
    for (const o of state.outfits) {
      if (o.itemIds.includes(id)) {
        o.itemIds = o.itemIds.filter((x) => x !== id);
        await DB.outfits.put(o);
      }
    }
  }
  async function saveOutfit(o) {
    o.updatedAt = Date.now();
    await DB.outfits.put(o);
    const i = state.outfits.findIndex((x) => x.id === o.id);
    if (i >= 0) state.outfits[i] = o; else state.outfits.push(o);
  }
  async function deleteOutfit(id) {
    await DB.outfits.remove(id);
    state.outfits = state.outfits.filter((x) => x.id !== id);
  }
  const itemById = (id) => state.items.find((x) => x.id === id);

  // ---------- Filtering ----------
  function filteredItems() {
    const f = state.filter;
    const q = f.search.trim().toLowerCase();
    let list = state.items.filter((it) => {
      if (f.category !== 'All' && it.category !== f.category) return false;
      if (f.season && !(it.seasons || []).includes(f.season)) return false;
      if (f.color && it.color !== f.color) return false;
      if (f.favorites && !it.favorite) return false;
      if (f.hideLaundry && it.inLaundry) return false;
      if (q) {
        const hay = [it.name, it.brand, it.subcategory, it.color, it.notes, ...(it.tags || [])].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const sorters = {
      newest: (a, b) => b.createdAt - a.createdAt,
      oldest: (a, b) => a.createdAt - b.createdAt,
      name: (a, b) => (a.name || '').localeCompare(b.name || ''),
      mostWorn: (a, b) => (b.wearCount || 0) - (a.wearCount || 0),
      leastWorn: (a, b) => (a.wearCount || 0) - (b.wearCount || 0),
      lastWorn: (a, b) => (b.lastWorn || 0) - (a.lastWorn || 0),
    };
    list.sort(sorters[f.sort] || sorters.newest);
    return list;
  }
  function activeFilterCount() {
    const f = state.filter;
    return [f.season, f.color, f.favorites, f.hideLaundry, f.sort !== 'newest'].filter(Boolean).length;
  }

  // ---------- Modals ----------
  // Each open modal pushes a history entry so the hardware/browser back button closes it.
  // A programmatic close calls history.back() and resolves once the matching popstate arrives,
  // so callers can safely open another modal afterwards.
  const modalStack = [];
  const pendingBacks = [];
  function openModal(html, { sheet = false, onClose } = {}) {
    const root = $('#modal-root');
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop' + (sheet ? ' sheet' : '');
    wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
    root.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('open'));
    const entry = { wrap, onClose };
    modalStack.push(entry);
    history.pushState({ modal: modalStack.length }, '');
    wrap.addEventListener('click', (e) => { if (e.target === wrap) closeModal(); });
    document.body.classList.add('modal-open');
    return wrap;
  }
  function closeModal({ fromHistory = false } = {}) {
    const entry = modalStack.pop();
    if (!entry) return Promise.resolve();
    entry.wrap.classList.remove('open');
    entry.wrap.style.pointerEvents = 'none';
    setTimeout(() => entry.wrap.remove(), 220);
    if (entry.onClose) entry.onClose();
    if (!modalStack.length) document.body.classList.remove('modal-open');
    if (fromHistory || !(history.state && history.state.modal)) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => { clearTimeout(t); const i = pendingBacks.indexOf(done); if (i >= 0) pendingBacks.splice(i, 1); resolve(); };
      const t = setTimeout(done, 500); // Fallback if popstate never arrives.
      pendingBacks.push(done);
      history.back();
    });
  }
  window.addEventListener('popstate', () => {
    if (pendingBacks.length) { pendingBacks.shift()(); return; }
    if (modalStack.length) closeModal({ fromHistory: true });
  });
  /** Re-render the content of an open modal in place. */
  function redraw(wrap, html) {
    $('.modal', wrap).innerHTML = html;
  }
  function confirmDialog(title, body, okLabel = 'Delete') {
    return new Promise((resolve) => {
      let done = false;
      const wrap = openModal(`
        <div class="modal-body">
          <h2>${esc(title)}</h2>
          <p class="muted">${esc(body)}</p>
          <div class="row gap end">
            <button class="btn" data-act="cancel">Cancel</button>
            <button class="btn danger" data-act="ok">${esc(okLabel)}</button>
          </div>
        </div>`, { onClose: () => { if (!done) { done = true; resolve(false); } } });
      wrap.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        done = true;
        await closeModal();
        resolve(b.dataset.act === 'ok');
      });
    });
  }

  // ---------- Rendering: shell ----------
  function navigate(route) {
    state.route = route;
    $$('.tab[data-route]').forEach((t) => t.classList.toggle('active', t.dataset.route === route));
    render();
  }
  function render() {
    const view = $('#view');
    view.scrollTop = 0;
    switch (state.route) {
      case 'closet': view.innerHTML = renderCloset(); bindCloset(view); break;
      case 'outfits': view.innerHTML = renderOutfits(); bindOutfits(view); break;
      case 'laundry': view.innerHTML = renderLaundry(); bindLaundry(view); break;
      case 'settings': view.innerHTML = renderSettings(); bindSettings(view); break;
    }
  }

  // ---------- Closet ----------
  function itemCard(it, { selectable = false, selected = false } = {}) {
    const meta = [it.subcategory, it.color].filter(Boolean).join(' · ');
    return `
      <button type="button" class="card ${selected ? 'selected' : ''}" data-id="${it.id}" ${selectable ? 'data-select="1"' : ''}>
        <div class="card-img">
          <img src="${urlFor(it, 'thumb')}" alt="${esc(it.name)}" loading="lazy">
          ${it.favorite ? '<span class="badge heart">&#10084;</span>' : ''}
          ${it.inLaundry ? '<span class="badge laundry">Laundry</span>' : ''}
          ${selectable ? `<span class="check">${selected ? '&#10003;' : ''}</span>` : ''}
        </div>
        <div class="card-body">
          <div class="card-title">${esc(it.name || it.subcategory || it.category)}</div>
          <div class="card-meta">${esc(meta)}</div>
        </div>
      </button>`;
  }
  function renderCloset() {
    const f = state.filter;
    const counts = { All: state.items.length };
    for (const it of state.items) counts[it.category] = (counts[it.category] || 0) + 1;
    const list = filteredItems();
    const chips = ['All', ...Object.keys(CATEGORIES)].filter((c) => c === 'All' || counts[c]).map((c) => `
      <button class="chip ${f.category === c ? 'active' : ''}" data-cat="${esc(c)}">${c === 'All' ? '' : CATEGORY_ICONS[c] + ' '}${esc(c)} <span class="count">${counts[c] || 0}</span></button>`).join('');
    const fc = activeFilterCount();
    let body;
    if (!state.items.length) {
      body = `
        <div class="empty">
          <div class="empty-icon">&#128085;</div>
          <h2>Your wardrobe is empty</h2>
          <p class="muted">Tap <strong>Add</strong> to photograph your first piece of clothing. Photos stay on this device.</p>
          <button class="btn primary" id="empty-add">Add your first item</button>
        </div>`;
    } else if (!list.length) {
      body = `<div class="empty"><h2>No matches</h2><p class="muted">Try a different search or clear the filters.</p><button class="btn" id="clear-filters">Clear filters</button></div>`;
    } else {
      body = `<div class="grid">${list.map((it) => itemCard(it)).join('')}</div>`;
    }
    return `
      <div class="toolbar">
        <div class="search">
          <span class="search-icon">&#128269;</span>
          <input type="search" id="search" placeholder="Search name, brand, colour, tag" value="${esc(f.search)}" autocomplete="off">
        </div>
        <button class="btn ghost" id="btn-filter">Filter${fc ? ` <span class="pill">${fc}</span>` : ''}</button>
      </div>
      <div class="chips">${chips}</div>
      <div class="result-count muted">${list.length} item${list.length === 1 ? '' : 's'}</div>
      ${body}`;
  }
  function bindCloset(view) {
    const search = $('#search', view);
    search.addEventListener('input', () => {
      state.filter.search = search.value;
      // Re-render only the list part to keep keyboard focus.
      const pos = search.selectionStart;
      render();
      const s = $('#search');
      s.focus();
      s.setSelectionRange(pos, pos);
    });
    $$('.chip[data-cat]', view).forEach((c) => c.addEventListener('click', () => { state.filter.category = c.dataset.cat; render(); }));
    $('#btn-filter', view).addEventListener('click', openFilterSheet);
    $$('.card[data-id]', view).forEach((c) => c.addEventListener('click', () => openItemDetail(c.dataset.id)));
    $('#empty-add', view)?.addEventListener('click', openAddSheet);
    $('#clear-filters', view)?.addEventListener('click', () => {
      state.filter = { ...state.filter, category: 'All', search: '', season: '', color: '', favorites: false, hideLaundry: false };
      render();
    });
  }
  function openFilterSheet() {
    const f = state.filter;
    const wrap = openModal(`
      <div class="modal-body">
        <div class="sheet-handle"></div>
        <h2>Filter and sort</h2>
        <label class="field"><span>Sort by</span>
          <select id="f-sort">
            ${[['newest', 'Newest first'], ['oldest', 'Oldest first'], ['name', 'Name A to Z'], ['mostWorn', 'Most worn'], ['leastWorn', 'Least worn'], ['lastWorn', 'Recently worn']]
              .map(([v, l]) => `<option value="${v}" ${f.sort === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select></label>
        <div class="field"><span>Season</span>
          <div class="toggle-row">${['', ...SEASONS].map((s) => `<button class="chip ${f.season === s ? 'active' : ''}" data-season="${s}">${s || 'Any'}</button>`).join('')}</div></div>
        <div class="field"><span>Colour</span>
          <div class="swatches">
            <button class="swatch any ${!f.color ? 'active' : ''}" data-color="" title="Any">Any</button>
            ${COLORS.map(([n, c]) => `<button class="swatch ${f.color === n ? 'active' : ''}" data-color="${n}" title="${n}" style="background:${c}"></button>`).join('')}
          </div></div>
        <label class="switch"><input type="checkbox" id="f-fav" ${f.favorites ? 'checked' : ''}><span>Favourites only</span></label>
        <label class="switch"><input type="checkbox" id="f-laundry" ${f.hideLaundry ? 'checked' : ''}><span>Hide items in laundry</span></label>
        <div class="row gap end">
          <button class="btn" id="f-reset">Reset</button>
          <button class="btn primary" id="f-apply">Apply</button>
        </div>
      </div>`, { sheet: true });
    const local = { ...f };
    wrap.addEventListener('click', (e) => {
      const s = e.target.closest('[data-season]');
      if (s) { local.season = s.dataset.season; $$('[data-season]', wrap).forEach((b) => b.classList.toggle('active', b === s)); }
      const c = e.target.closest('[data-color]');
      if (c) { local.color = c.dataset.color; $$('[data-color]', wrap).forEach((b) => b.classList.toggle('active', b === c)); }
    });
    $('#f-apply', wrap).addEventListener('click', () => {
      local.sort = $('#f-sort', wrap).value;
      local.favorites = $('#f-fav', wrap).checked;
      local.hideLaundry = $('#f-laundry', wrap).checked;
      state.filter = local;
      closeModal();
      render();
    });
    $('#f-reset', wrap).addEventListener('click', () => {
      state.filter = { ...state.filter, season: '', color: '', sort: 'newest', favorites: false, hideLaundry: false };
      closeModal();
      render();
    });
  }

  // ---------- Item detail ----------
  function itemDetailHtml(it) {
    const outfitsWith = state.outfits.filter((o) => o.itemIds.includes(it.id));
    return `
      <div class="detail">
        <div class="detail-photo"><img src="${urlFor(it, 'photo')}" alt="${esc(it.name)}">
          <button class="icon-btn close" data-act="close" aria-label="Close">&#10005;</button>
        </div>
        <div class="modal-body">
          <div class="row between">
            <h2>${esc(it.name || it.subcategory || it.category)}</h2>
            <button class="icon-btn ${it.favorite ? 'fav' : ''}" data-act="fav" aria-label="Favourite">${it.favorite ? '&#10084;' : '&#9825;'}</button>
          </div>
          <div class="tags">
            <span class="tag">${CATEGORY_ICONS[it.category] || ''} ${esc(it.category)}</span>
            ${it.subcategory ? `<span class="tag">${esc(it.subcategory)}</span>` : ''}
            ${it.color ? `<span class="tag"><i class="dot" style="background:${colorHex(it.color)}"></i>${esc(it.color)}</span>` : ''}
            ${it.brand ? `<span class="tag">${esc(it.brand)}</span>` : ''}
            ${it.size ? `<span class="tag">Size ${esc(it.size)}</span>` : ''}
            ${(it.seasons || []).map((s) => `<span class="tag soft">${s}</span>`).join('')}
            ${(it.tags || []).map((t) => `<span class="tag soft">#${esc(t)}</span>`).join('')}
            ${it.inLaundry ? '<span class="tag warn">In laundry</span>' : ''}
          </div>
          ${it.notes ? `<p class="notes">${esc(it.notes)}</p>` : ''}
          <div class="stats-row">
            <div><strong>${it.wearCount || 0}</strong><span>times worn</span></div>
            <div><strong>${fmtDate(it.lastWorn)}</strong><span>last worn</span></div>
            <div><strong>${fmtDate(it.createdAt)}</strong><span>added</span></div>
          </div>
          ${outfitsWith.length ? `<p class="muted small">In ${outfitsWith.length} outfit${outfitsWith.length === 1 ? '' : 's'}: ${outfitsWith.map((o) => esc(o.name)).join(', ')}</p>` : ''}
          <div class="actions">
            <button class="btn primary" data-act="wear">Wore it today</button>
            <button class="btn" data-act="laundry">${it.inLaundry ? 'Back in closet' : 'To laundry'}</button>
            <button class="btn" data-act="edit">Edit</button>
            <button class="btn danger ghost" data-act="delete">Delete</button>
          </div>
        </div>
      </div>`;
  }
  function openItemDetail(id) {
    const it = itemById(id);
    if (!it) return;
    const wrap = openModal(itemDetailHtml(it));
    wrap.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      switch (b.dataset.act) {
        case 'close': closeModal(); break;
        case 'fav': it.favorite = !it.favorite; await saveItem(it); redraw(wrap, itemDetailHtml(it)); render(); break;
        case 'wear': it.wearCount = (it.wearCount || 0) + 1; it.lastWorn = Date.now(); await saveItem(it); toast('Logged a wear'); redraw(wrap, itemDetailHtml(it)); render(); break;
        case 'laundry': it.inLaundry = !it.inLaundry; await saveItem(it); toast(it.inLaundry ? 'Moved to laundry' : 'Back in the closet'); redraw(wrap, itemDetailHtml(it)); render(); break;
        case 'edit': await closeModal(); openItemForm({ item: it }); break;
        case 'delete':
          if (await confirmDialog('Delete this item?', 'The photo and details are removed from this device. This cannot be undone.')) {
            await deleteItem(id); toast('Item deleted'); closeModal(); render();
          }
          break;
      }
    });
  }
  const colorHex = (name) => (COLORS.find(([n]) => n === name) || [])[1] || '#ccc';

  // ---------- Add flow ----------
  function openAddSheet() {
    const wrap = openModal(`
      <div class="modal-body">
        <div class="sheet-handle"></div>
        <h2>Add clothing</h2>
        <p class="muted">Lay the item flat or hang it against a plain background for the clearest photo.</p>
        <button class="btn big" data-act="camera">&#128247; Take a photo</button>
        <button class="btn big" data-act="gallery">&#128444; Choose from photos</button>
      </div>`, { sheet: true });
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      // Trigger the file input synchronously inside the user gesture, then close the sheet.
      if (b.dataset.act === 'camera') $('#file-camera').click();
      else $('#file-gallery').click();
      closeModal();
    });
  }
  async function handleFiles(files) {
    if (!files.length) return;
    toast(files.length > 1 ? `Preparing ${files.length} photos` : 'Preparing photo');
    const processed = [];
    for (const f of files) {
      try { processed.push(await processPhoto(f)); } catch (err) { console.error(err); toast('Could not read one of the photos'); }
    }
    if (!processed.length) return;
    state.addQueue.push(...processed);
    nextInQueue();
  }
  function nextInQueue() {
    const next = state.addQueue.shift();
    if (!next) return;
    openItemForm({ photo: next, remaining: state.addQueue.length });
  }

  // ---------- Item form ----------
  function openItemForm({ item, photo, remaining = 0 }) {
    const editing = !!item;
    const draft = editing ? { ...item, seasons: [...(item.seasons || [])], tags: [...(item.tags || [])] } : {
      id: uid(), name: '', category: 'Tops', subcategory: '', brand: '', color: '', size: '', seasons: [], tags: [], notes: '',
      favorite: false, inLaundry: false, wearCount: 0, lastWorn: null, createdAt: Date.now(),
    };
    let newPhoto = photo || null; // { photo, thumb }
    const previewUrl = () => (newPhoto ? URL.createObjectURL(newPhoto.thumb) : urlFor(draft, 'thumb'));

    const wrap = openModal(`
      <form class="form" id="item-form" novalidate>
        <div class="form-head">
          <button type="button" class="btn ghost" data-act="cancel">Cancel</button>
          <h2>${editing ? 'Edit item' : 'New item'}${remaining ? ` <span class="muted small">(${remaining} more waiting)</span>` : ''}</h2>
          <button type="submit" class="btn primary">Save</button>
        </div>
        <div class="modal-body">
          <div class="photo-pick">
            <img id="preview" src="${previewUrl()}" alt="">
            <div class="photo-pick-actions">
              <button type="button" class="btn small" data-act="retake">&#128247; Retake</button>
              <button type="button" class="btn small" data-act="pick">&#128444; Choose</button>
            </div>
          </div>
          <label class="field"><span>Name</span><input id="i-name" type="text" placeholder="e.g. Blue linen shirt" value="${esc(draft.name)}" autocomplete="off"></label>
          <div class="field"><span>Category</span>
            <div class="cat-grid">${Object.keys(CATEGORIES).map((c) => `<button type="button" class="cat ${draft.category === c ? 'active' : ''}" data-cat="${esc(c)}"><span>${CATEGORY_ICONS[c]}</span>${esc(c)}</button>`).join('')}</div>
          </div>
          <label class="field"><span>Type</span><select id="i-sub"></select></label>
          <div class="field"><span>Colour</span>
            <div class="swatches" id="i-colors">${COLORS.map(([n, c]) => `<button type="button" class="swatch ${draft.color === n ? 'active' : ''}" data-color="${n}" title="${n}" style="background:${c}"></button>`).join('')}</div>
            <div class="muted small" id="i-color-label">${esc(draft.color || 'Tap a colour')}</div>
          </div>
          <div class="row gap">
            <label class="field grow"><span>Brand</span><input id="i-brand" type="text" value="${esc(draft.brand)}" autocomplete="off"></label>
            <label class="field w-30"><span>Size</span><input id="i-size" type="text" value="${esc(draft.size)}" autocomplete="off"></label>
          </div>
          <div class="field"><span>Seasons</span>
            <div class="toggle-row">${SEASONS.map((s) => `<button type="button" class="chip ${draft.seasons.includes(s) ? 'active' : ''}" data-season="${s}">${s}</button>`).join('')}</div>
          </div>
          <label class="field"><span>Tags <span class="muted">(comma separated)</span></span><input id="i-tags" type="text" placeholder="work, casual, wedding" value="${esc(draft.tags.join(', '))}" autocomplete="off"></label>
          <label class="field"><span>Notes</span><textarea id="i-notes" rows="2" placeholder="Care instructions, where you bought it, what it pairs with">${esc(draft.notes)}</textarea></label>
          <label class="switch"><input type="checkbox" id="i-fav" ${draft.favorite ? 'checked' : ''}><span>Favourite</span></label>
          ${editing ? '<button type="button" class="btn danger ghost full" data-act="delete">Delete item</button>' : ''}
        </div>
      </form>`, { onClose: () => { if (!editing && !saved) setTimeout(nextInQueue, 250); } });
    let saved = false;

    const subSel = $('#i-sub', wrap);
    function fillSubs() {
      const subs = CATEGORIES[draft.category] || ['Other'];
      subSel.innerHTML = `<option value="">Any</option>` + subs.map((s) => `<option value="${esc(s)}" ${draft.subcategory === s ? 'selected' : ''}>${esc(s)}</option>`).join('');
    }
    fillSubs();

    // Local file inputs for changing the photo inside the form.
    const replacePhoto = async (file) => {
      if (!file) return;
      try {
        newPhoto = await processPhoto(file);
        $('#preview', wrap).src = URL.createObjectURL(newPhoto.thumb);
      } catch { toast('Could not read that photo'); }
    };
    const camIn = document.createElement('input'); camIn.type = 'file'; camIn.accept = 'image/*'; camIn.capture = 'environment'; camIn.hidden = true;
    const galIn = document.createElement('input'); galIn.type = 'file'; galIn.accept = 'image/*'; galIn.hidden = true;
    camIn.addEventListener('change', () => replacePhoto(camIn.files[0]));
    galIn.addEventListener('change', () => replacePhoto(galIn.files[0]));
    wrap.appendChild(camIn); wrap.appendChild(galIn);

    wrap.addEventListener('click', async (e) => {
      const cat = e.target.closest('[data-cat]');
      if (cat) { draft.category = cat.dataset.cat; draft.subcategory = ''; $$('[data-cat]', wrap).forEach((b) => b.classList.toggle('active', b === cat)); fillSubs(); return; }
      const col = e.target.closest('[data-color]');
      if (col) {
        draft.color = draft.color === col.dataset.color ? '' : col.dataset.color;
        $$('[data-color]', wrap).forEach((b) => b.classList.toggle('active', b.dataset.color === draft.color));
        $('#i-color-label', wrap).textContent = draft.color || 'Tap a colour';
        return;
      }
      const sea = e.target.closest('[data-season]');
      if (sea) {
        const s = sea.dataset.season;
        draft.seasons = draft.seasons.includes(s) ? draft.seasons.filter((x) => x !== s) : [...draft.seasons, s];
        sea.classList.toggle('active');
        return;
      }
      const b = e.target.closest('[data-act]');
      if (!b) return;
      switch (b.dataset.act) {
        case 'cancel': closeModal(); break;
        case 'retake': camIn.click(); break;
        case 'pick': galIn.click(); break;
        case 'delete':
          if (await confirmDialog('Delete this item?', 'The photo and details are removed from this device.')) {
            await deleteItem(draft.id); saved = true; toast('Item deleted'); closeModal(); render();
          }
          break;
      }
    });

    $('#item-form', wrap).addEventListener('submit', async (e) => {
      e.preventDefault();
      draft.name = $('#i-name', wrap).value.trim();
      draft.subcategory = subSel.value;
      draft.brand = $('#i-brand', wrap).value.trim();
      draft.size = $('#i-size', wrap).value.trim();
      draft.tags = $('#i-tags', wrap).value.split(',').map((t) => t.trim()).filter(Boolean);
      draft.notes = $('#i-notes', wrap).value.trim();
      draft.favorite = $('#i-fav', wrap).checked;
      if (!draft.name) draft.name = draft.subcategory || draft.category;
      if (newPhoto) { draft.photo = newPhoto.photo; draft.thumb = newPhoto.thumb; revokeUrls(draft.id); }
      if (!draft.photo) { toast('Add a photo first'); return; }
      saved = true;
      await saveItem(draft);
      toast(editing ? 'Saved' : 'Added to your wardrobe');
      state.filter.category = 'All';
      await closeModal();
      render();
      if (!editing) nextInQueue();
    });
  }

  // ---------- Outfits ----------
  function outfitCard(o) {
    const items = o.itemIds.map(itemById).filter(Boolean);
    const thumbs = items.slice(0, 4).map((it) => `<img src="${urlFor(it, 'thumb')}" alt="">`).join('');
    return `
      <button type="button" class="outfit-card" data-id="${o.id}">
        <div class="collage c${Math.min(items.length, 4)}">${thumbs || '<div class="collage-empty">No items</div>'}</div>
        <div class="card-body">
          <div class="card-title">${esc(o.name)}</div>
          <div class="card-meta">${items.length} item${items.length === 1 ? '' : 's'}${o.occasion ? ' · ' + esc(o.occasion) : ''}${o.wearCount ? ` · worn ${o.wearCount}×` : ''}</div>
        </div>
      </button>`;
  }
  function renderOutfits() {
    const list = [...state.outfits].sort((a, b) => b.createdAt - a.createdAt);
    return `
      <div class="toolbar">
        <h2 class="page-title">Outfits</h2>
        <button class="btn primary" id="new-outfit" ${state.items.length ? '' : 'disabled'}>+ New outfit</button>
      </div>
      ${list.length ? `<div class="grid outfits">${list.map(outfitCard).join('')}</div>` : `
        <div class="empty">
          <div class="empty-icon">&#10024;</div>
          <h2>No outfits yet</h2>
          <p class="muted">${state.items.length ? 'Combine pieces from your closet into outfits you can log with one tap.' : 'Add some clothes to your closet first, then build outfits from them.'}</p>
        </div>`}`;
  }
  function bindOutfits(view) {
    $('#new-outfit', view)?.addEventListener('click', () => openOutfitForm({}));
    $$('.outfit-card', view).forEach((c) => c.addEventListener('click', () => openOutfitDetail(c.dataset.id)));
  }
  function outfitDetailHtml(o) {
    const items = o.itemIds.map(itemById).filter(Boolean);
    return `
      <div class="detail">
        <div class="form-head">
          <button class="btn ghost" data-act="close">Close</button>
          <h2>${esc(o.name)}</h2>
          <button class="btn" data-act="edit">Edit</button>
        </div>
        <div class="modal-body">
          ${o.occasion ? `<p class="muted">${esc(o.occasion)}</p>` : ''}
          ${o.notes ? `<p class="notes">${esc(o.notes)}</p>` : ''}
          <div class="grid small">${items.map((it) => itemCard(it)).join('')}</div>
          <div class="stats-row">
            <div><strong>${o.wearCount || 0}</strong><span>times worn</span></div>
            <div><strong>${fmtDate(o.lastWorn)}</strong><span>last worn</span></div>
          </div>
          <div class="actions">
            <button class="btn primary" data-act="wear">Wore this outfit today</button>
            <button class="btn danger ghost" data-act="delete">Delete outfit</button>
          </div>
        </div>
      </div>`;
  }
  function openOutfitDetail(id) {
    const o = state.outfits.find((x) => x.id === id);
    if (!o) return;
    const wrap = openModal(outfitDetailHtml(o));
    wrap.addEventListener('click', async (e) => {
      const card = e.target.closest('.card[data-id]');
      if (card) { openItemDetail(card.dataset.id); return; }
      const b = e.target.closest('[data-act]');
      if (!b) return;
      switch (b.dataset.act) {
        case 'close': closeModal(); break;
        case 'edit': await closeModal(); openOutfitForm({ outfit: o }); break;
        case 'wear': {
          const now = Date.now();
          const items = o.itemIds.map(itemById).filter(Boolean);
          o.wearCount = (o.wearCount || 0) + 1; o.lastWorn = now;
          await saveOutfit(o);
          for (const it of items) { it.wearCount = (it.wearCount || 0) + 1; it.lastWorn = now; await saveItem(it); }
          toast(`Logged a wear for ${items.length} item${items.length === 1 ? '' : 's'}`);
          redraw(wrap, outfitDetailHtml(o)); render();
          break;
        }
        case 'delete':
          if (await confirmDialog('Delete this outfit?', 'The clothing items stay in your closet.')) {
            await deleteOutfit(id); toast('Outfit deleted'); closeModal(); render();
          }
          break;
      }
    });
  }
  function openOutfitForm({ outfit }) {
    const editing = !!outfit;
    const draft = editing ? { ...outfit, itemIds: [...outfit.itemIds] } : { id: uid(), name: '', occasion: '', notes: '', itemIds: [], wearCount: 0, lastWorn: null, createdAt: Date.now() };
    const selected = new Set(draft.itemIds);
    let cat = 'All';
    const wrap = openModal(`
      <form class="form" id="outfit-form" novalidate>
        <div class="form-head">
          <button type="button" class="btn ghost" data-act="cancel">Cancel</button>
          <h2>${editing ? 'Edit outfit' : 'New outfit'}</h2>
          <button type="submit" class="btn primary">Save</button>
        </div>
        <div class="modal-body">
          <label class="field"><span>Name</span><input id="o-name" type="text" placeholder="e.g. Friday office look" value="${esc(draft.name)}" autocomplete="off"></label>
          <div class="row gap">
            <label class="field grow"><span>Occasion</span><input id="o-occ" type="text" placeholder="Work, weekend, date night" value="${esc(draft.occasion)}" autocomplete="off"></label>
          </div>
          <label class="field"><span>Notes</span><textarea id="o-notes" rows="2">${esc(draft.notes)}</textarea></label>
          <div class="field"><span>Pick items <span class="muted" id="o-count">(${selected.size} selected)</span></span>
            <div class="chips" id="o-cats"></div>
            <div class="grid small" id="o-grid"></div>
          </div>
        </div>
      </form>`);
    function drawPicker() {
      const cats = ['All', ...Object.keys(CATEGORIES).filter((c) => state.items.some((i) => i.category === c))];
      $('#o-cats', wrap).innerHTML = cats.map((c) => `<button type="button" class="chip ${cat === c ? 'active' : ''}" data-pcat="${esc(c)}">${esc(c)}</button>`).join('');
      const list = state.items.filter((i) => cat === 'All' || i.category === cat).sort((a, b) => b.createdAt - a.createdAt);
      $('#o-grid', wrap).innerHTML = list.map((it) => itemCard(it, { selectable: true, selected: selected.has(it.id) })).join('');
      $('#o-count', wrap).textContent = `(${selected.size} selected)`;
    }
    drawPicker();
    wrap.addEventListener('click', (e) => {
      const pc = e.target.closest('[data-pcat]');
      if (pc) { cat = pc.dataset.pcat; drawPicker(); return; }
      const card = e.target.closest('.card[data-select]');
      if (card) {
        const id = card.dataset.id;
        if (selected.has(id)) selected.delete(id); else selected.add(id);
        card.classList.toggle('selected', selected.has(id));
        $('.check', card).textContent = selected.has(id) ? '✓' : '';
        $('#o-count', wrap).textContent = `(${selected.size} selected)`;
        return;
      }
      const b = e.target.closest('[data-act]');
      if (b && b.dataset.act === 'cancel') closeModal();
    });
    $('#outfit-form', wrap).addEventListener('submit', async (e) => {
      e.preventDefault();
      draft.name = $('#o-name', wrap).value.trim() || 'Untitled outfit';
      draft.occasion = $('#o-occ', wrap).value.trim();
      draft.notes = $('#o-notes', wrap).value.trim();
      draft.itemIds = [...selected];
      if (!draft.itemIds.length) { toast('Pick at least one item'); return; }
      await saveOutfit(draft);
      toast(editing ? 'Outfit saved' : 'Outfit created');
      closeModal();
      navigate('outfits');
    });
  }

  // ---------- Laundry ----------
  function renderLaundry() {
    const list = state.items.filter((i) => i.inLaundry).sort((a, b) => b.updatedAt - a.updatedAt);
    return `
      <div class="toolbar">
        <h2 class="page-title">Laundry</h2>
        ${list.length ? '<button class="btn" id="laundry-all">Everything is clean</button>' : ''}
      </div>
      ${list.length ? `<div class="grid">${list.map((it) => itemCard(it)).join('')}</div>` : `
        <div class="empty"><div class="empty-icon">&#129530;</div><h2>Laundry basket is empty</h2>
        <p class="muted">Open an item and tap <strong>To laundry</strong> to track what needs washing.</p></div>`}`;
  }
  function bindLaundry(view) {
    $$('.card[data-id]', view).forEach((c) => c.addEventListener('click', () => openItemDetail(c.dataset.id)));
    $('#laundry-all', view)?.addEventListener('click', async () => {
      for (const it of state.items.filter((i) => i.inLaundry)) { it.inLaundry = false; await saveItem(it); }
      toast('All items back in the closet');
      render();
    });
  }

  // ---------- Settings & stats ----------
  function statsHtml() {
    const total = state.items.length;
    const perCat = Object.keys(CATEGORIES).map((c) => [c, state.items.filter((i) => i.category === c).length]).filter(([, n]) => n);
    const max = Math.max(1, ...perCat.map(([, n]) => n));
    const never = state.items.filter((i) => !i.wearCount).length;
    const mostWorn = [...state.items].sort((a, b) => (b.wearCount || 0) - (a.wearCount || 0)).slice(0, 3).filter((i) => i.wearCount);
    const neglected = state.items.filter((i) => i.lastWorn && daysAgo(i.lastWorn) > 90).length;
    return `
      <div class="stats-row">
        <div><strong>${total}</strong><span>items</span></div>
        <div><strong>${state.outfits.length}</strong><span>outfits</span></div>
        <div><strong>${never}</strong><span>never worn</span></div>
      </div>
      ${perCat.length ? `<div class="bars">${perCat.map(([c, n]) => `
        <div class="bar-row"><span class="bar-label">${CATEGORY_ICONS[c]} ${esc(c)}</span>
          <div class="bar"><div class="bar-fill" style="width:${(n / max) * 100}%"></div></div><span class="bar-num">${n}</span></div>`).join('')}</div>` : ''}
      ${mostWorn.length ? `<h3>Most worn</h3><div class="grid small">${mostWorn.map((it) => itemCard(it)).join('')}</div>` : ''}
      ${neglected ? `<p class="muted small">${neglected} item${neglected === 1 ? '' : 's'} not worn in over 90 days.</p>` : ''}`;
  }
  function openStats() {
    const wrap = openModal(`
      <div class="detail">
        <div class="form-head"><span></span><h2>Your wardrobe</h2><button class="btn ghost" data-act="close">Close</button></div>
        <div class="modal-body">${statsHtml()}</div>
      </div>`);
    wrap.addEventListener('click', (e) => {
      const card = e.target.closest('.card[data-id]');
      if (card) { openItemDetail(card.dataset.id); return; }
      if (e.target.closest('[data-act="close"]')) closeModal();
    });
  }
  function renderSettings() {
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    return `
      <div class="toolbar"><h2 class="page-title">Settings</h2></div>
      <section class="panel">
        <h3>Statistics</h3>
        ${statsHtml()}
      </section>
      <section class="panel">
        <h3>Backup</h3>
        <p class="muted small">Everything is stored only on this device. Export a backup file to keep a copy or move to another phone.</p>
        <div class="row gap wrap">
          <button class="btn" id="export">Export backup</button>
          <button class="btn" id="import">Import backup</button>
        </div>
      </section>
      <section class="panel">
        <h3>Install</h3>
        ${standalone ? '<p class="muted small">Installed. You are running the app from your home screen.</p>' : `
        <p class="muted small">Add this app to your home screen for a full-screen, offline experience.</p>
        <ul class="muted small tight">
          <li><strong>iPhone:</strong> in Safari tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</li>
          <li><strong>Android:</strong> in Chrome tap the menu, then <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
        </ul>
        <button class="btn" id="install-btn" hidden>Install app</button>`}
      </section>
      <section class="panel danger-zone">
        <h3>Danger zone</h3>
        <button class="btn danger ghost" id="wipe">Delete all data</button>
      </section>`;
  }
  function bindSettings(view) {
    $('#export', view).addEventListener('click', exportBackup);
    $('#import', view).addEventListener('click', () => $('#file-import').click());
    $('#wipe', view).addEventListener('click', async () => {
      if (await confirmDialog('Delete everything?', 'All items, photos, and outfits are removed from this device.', 'Delete all')) {
        await DB.items.clear(); await DB.outfits.clear();
        state.items.forEach((i) => revokeUrls(i.id));
        state.items = []; state.outfits = [];
        toast('Wardrobe cleared'); render();
      }
    });
    const ib = $('#install-btn', view);
    if (ib && deferredInstall) {
      ib.hidden = false;
      ib.addEventListener('click', async () => { deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; ib.hidden = true; });
    }
    $$('.card[data-id]', view).forEach((c) => c.addEventListener('click', () => openItemDetail(c.dataset.id)));
  }
  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; if (state.route === 'settings') render(); });

  // ---------- Backup ----------
  const blobToDataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
  async function dataUrlToBlob(url) { return (await fetch(url)).blob(); }
  async function exportBackup() {
    toast('Preparing backup');
    const items = [];
    for (const it of state.items) {
      const { photo, thumb, ...rest } = it;
      items.push({ ...rest, photo: photo ? await blobToDataUrl(photo) : null });
    }
    const data = { app: 'wardrobe', version: 1, exportedAt: new Date().toISOString(), items, outfits: state.outfits };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `wardrobe-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function importBackup(file) {
    try {
      const data = JSON.parse(await file.text());
      if (data.app !== 'wardrobe' || !Array.isArray(data.items)) throw new Error('Not a wardrobe backup');
      let added = 0;
      for (const raw of data.items) {
        if (!raw.photo) continue;
        const photoBlob = await dataUrlToBlob(raw.photo);
        const img = await loadImage(photoBlob);
        const thumb = await resizeToBlob(img, THUMB_MAX, 0.75);
        const item = { ...raw, photo: photoBlob, thumb };
        if (itemById(item.id)) revokeUrls(item.id);
        await saveItem(item); added++;
      }
      for (const o of data.outfits || []) await saveOutfit(o);
      toast(`Imported ${added} item${added === 1 ? '' : 's'}`);
      render();
    } catch (err) {
      console.error(err);
      toast('Import failed: ' + err.message, 4000);
    }
  }

  // ---------- Wiring ----------
  $$('.tab[data-route]').forEach((t) => t.addEventListener('click', () => navigate(t.dataset.route)));
  $('#btn-add').addEventListener('click', openAddSheet);
  $('#btn-stats').addEventListener('click', openStats);
  $('#file-camera').addEventListener('change', (e) => { handleFiles([...e.target.files]); e.target.value = ''; });
  $('#file-gallery').addEventListener('change', (e) => { handleFiles([...e.target.files]); e.target.value = ''; });
  $('#file-import').addEventListener('change', (e) => { if (e.target.files[0]) importBackup(e.target.files[0]); e.target.value = ''; });

  // Support sharing images into the app from the OS share sheet (Android PWA share_target).
  async function checkSharedFiles() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'shared-files' && e.data.files?.length) handleFiles(e.data.files);
    });
  }

  async function init() {
    await loadAll();
    render();
    checkSharedFiles();
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW registration failed', err));
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }
  init();
})();
