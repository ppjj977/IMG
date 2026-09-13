/* Virtual wardrobe - app logic. No build step. */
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
  const COLOR_NAMES = COLORS.map(([n]) => n);
  const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
  const CURRENCIES = ['GBP', 'USD', 'EUR', 'AUD', 'CAD', 'NZD', 'CHF', 'SEK', 'JPY', 'INR'];
  const PHOTO_MAX = 1400;
  const THUMB_MAX = 400;
  const NEGLECT_DAYS = 90;
  const DAY_MS = 86400000;

  // ---------- Settings (localStorage) ----------
  const SETTINGS_KEY = 'wardrobe-settings';
  const defaultCurrency = () => {
    const lang = (navigator.language || 'en-GB').toLowerCase();
    if (lang.endsWith('-us')) return 'USD';
    if (lang.endsWith('-au')) return 'AUD';
    if (lang.endsWith('-ca')) return 'CAD';
    if (lang.endsWith('-nz')) return 'NZD';
    if (/-(de|fr|es|it|nl|ie|pt|at|be|fi)$/.test(lang)) return 'EUR';
    return 'GBP';
  };
  const settings = Object.assign({
    bgMode: 'ai',        // 'ai' | 'quick'
    autoCutout: false,
    apiKey: '',
    aiModel: AITagger.DEFAULT_MODEL,
    autoTag: false,
    currency: defaultCurrency(),
  }, (() => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; } })());
  function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* ignore */ } }

  // ---------- State ----------
  const state = {
    route: 'closet',
    outfitsTab: 'outfits', // 'outfits' | 'planner'
    items: [],
    outfits: [],
    plans: [],
    filter: { category: 'All', search: '', season: '', color: '', sort: 'newest', favorites: false, hideLaundry: false, neglected: false },
    urls: new Map(), // id -> { thumb, photo }
    addQueue: [],
    plannerMonth: startOfMonth(new Date()),
    plannerDay: dateKey(new Date()),
  };

  // ---------- Helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = (ts) => (ts ? new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'Never');
  const daysAgo = (ts) => (ts ? Math.floor((Date.now() - ts) / DAY_MS) : null);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  function dateKey(d) { const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0'); return `${y}-${m}-${day}`; }
  function fromKey(key) { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); }
  function startOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
  const todayKey = () => dateKey(new Date());
  function fmtMoney(n) {
    if (n == null || isNaN(n)) return '';
    const whole = Math.abs(n - Math.round(n)) < 0.005;
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: settings.currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(n); }
    catch { return `${settings.currency} ${n.toFixed(2)}`; }
  }
  const costPerWear = (it) => (it.price > 0 && it.wearCount > 0 ? it.price / it.wearCount : null);
  function isNeglected(it) {
    const ref = it.lastWorn || it.createdAt;
    return !it.inLaundry && daysAgo(ref) > NEGLECT_DAYS;
  }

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
  function resizeToBlob(img, max, quality, { transparent = false } = {}) {
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!transparent) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
    ctx.drawImage(img, 0, 0, w, h);
    return new Promise((resolve) => canvas.toBlob(resolve, transparent ? 'image/png' : 'image/jpeg', quality));
  }
  /** Returns { photo, thumb, cutout } from a File or Blob. */
  async function processPhoto(file, { transparent = false } = {}) {
    const img = await loadImage(file);
    const [photo, thumb] = await Promise.all([
      resizeToBlob(img, PHOTO_MAX, 0.85, { transparent }),
      resizeToBlob(img, THUMB_MAX, 0.75, { transparent }),
    ]);
    return { photo, thumb, cutout: transparent };
  }
  /** Remove the background from a photo blob using the configured strategy. */
  async function cutOut(blob, onProgress) {
    let result = null;
    if (settings.bgMode === 'ai') {
      try { result = await Cutout.ai(blob, onProgress); }
      catch (err) {
        console.warn('AI cutout failed, falling back to quick cutout', err);
        toast('AI model unavailable, using quick cutout');
        result = await Cutout.quick(blob);
      }
    } else {
      result = await Cutout.quick(blob);
    }
    if (!result) return null;
    return processPhoto(result, { transparent: true });
  }

  // ---------- Data ----------
  async function loadAll() {
    [state.items, state.outfits, state.plans] = await Promise.all([DB.items.all(), DB.outfits.all(), DB.plans.all()]);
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
    for (const o of state.outfits) {
      if (o.itemIds.includes(id)) { o.itemIds = o.itemIds.filter((x) => x !== id); await DB.outfits.put(o); }
    }
    for (const p of state.plans) {
      if (p.itemIds.includes(id)) { p.itemIds = p.itemIds.filter((x) => x !== id); await DB.plans.put(p); }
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
    for (const p of state.plans) {
      if (p.outfitIds.includes(id)) { p.outfitIds = p.outfitIds.filter((x) => x !== id); await DB.plans.put(p); }
    }
  }
  const itemById = (id) => state.items.find((x) => x.id === id);
  const outfitById = (id) => state.outfits.find((x) => x.id === id);
  const planFor = (date) => state.plans.find((p) => p.date === date);
  function ensurePlan(date) {
    let p = planFor(date);
    if (!p) { p = { date, outfitIds: [], itemIds: [], note: '', worn: false, createdAt: Date.now() }; state.plans.push(p); }
    return p;
  }
  async function savePlan(p) {
    p.updatedAt = Date.now();
    const empty = !p.outfitIds.length && !p.itemIds.length && !p.note;
    if (empty) { await DB.plans.remove(p.date); state.plans = state.plans.filter((x) => x.date !== p.date); }
    else await DB.plans.put(p);
  }
  /** Every item a plan covers, through outfits or directly. */
  function planItems(p) {
    const ids = new Set(p.itemIds);
    for (const oid of p.outfitIds) for (const iid of (outfitById(oid)?.itemIds || [])) ids.add(iid);
    return [...ids].map(itemById).filter(Boolean);
  }
  /** Record wears for items (and optionally outfits) on a given day, and log them on that day's plan. */
  async function logWear({ items = [], outfits = [], date = todayKey() }) {
    const ts = Math.max(fromKey(date).getTime() + 12 * 3600000, 0);
    for (const it of items) {
      it.wearCount = (it.wearCount || 0) + 1;
      it.lastWorn = Math.max(it.lastWorn || 0, ts);
      await saveItem(it);
    }
    for (const o of outfits) {
      o.wearCount = (o.wearCount || 0) + 1;
      o.lastWorn = Math.max(o.lastWorn || 0, ts);
      await saveOutfit(o);
    }
    const p = ensurePlan(date);
    for (const o of outfits) if (!p.outfitIds.includes(o.id)) p.outfitIds.push(o.id);
    const covered = new Set(p.outfitIds.flatMap((oid) => outfitById(oid)?.itemIds || []));
    for (const it of items) if (!covered.has(it.id) && !p.itemIds.includes(it.id)) p.itemIds.push(it.id);
    p.worn = true;
    await savePlan(p);
  }

  // ---------- Filtering ----------
  function filteredItems() {
    const f = state.filter;
    const q = f.search.trim().toLowerCase();
    const list = state.items.filter((it) => {
      if (f.category !== 'All' && it.category !== f.category) return false;
      if (f.season && !(it.seasons || []).includes(f.season)) return false;
      if (f.color && it.color !== f.color) return false;
      if (f.favorites && !it.favorite) return false;
      if (f.hideLaundry && it.inLaundry) return false;
      if (f.neglected && !isNeglected(it)) return false;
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
      // Worst value first: unworn priced items (infinite cost per wear), then highest cost per wear, then unpriced.
      costPerWear: (a, b) => {
        const key = (it) => (it.price > 0 ? (it.wearCount > 0 ? it.price / it.wearCount : Infinity) : -1);
        return key(b) - key(a) || (a.name || '').localeCompare(b.name || '');
      },
    };
    list.sort(sorters[f.sort] || sorters.newest);
    return list;
  }
  function activeFilterCount() {
    const f = state.filter;
    return [f.season, f.color, f.favorites, f.hideLaundry, f.neglected, f.sort !== 'newest'].filter(Boolean).length;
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
  function redraw(wrap, html) { $('.modal', wrap).innerHTML = html; }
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
      case 'outfits':
        if (state.outfitsTab === 'planner') { view.innerHTML = renderPlanner(); bindPlanner(view); }
        else { view.innerHTML = renderOutfits(); bindOutfits(view); }
        break;
      case 'laundry': view.innerHTML = renderLaundry(); bindLaundry(view); break;
      case 'settings': view.innerHTML = renderSettings(); bindSettings(view); break;
    }
  }

  // ---------- Cards ----------
  function itemCard(it, { selectable = false, selected = false, extra = '' } = {}) {
    const meta = extra || [it.subcategory, it.color].filter(Boolean).join(' · ');
    return `
      <button type="button" class="card ${selected ? 'selected' : ''}" data-id="${it.id}" ${selectable ? 'data-select="1"' : ''}>
        <div class="card-img ${it.cutout ? 'cutout' : ''}">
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
  function outfitCard(o, { selectable = false } = {}) {
    const items = o.itemIds.map(itemById).filter(Boolean);
    const thumbs = items.slice(0, 4).map((it) => `<img src="${urlFor(it, 'thumb')}" alt="" class="${it.cutout ? 'cutout' : ''}">`).join('');
    return `
      <button type="button" class="outfit-card" data-id="${o.id}" ${selectable ? 'data-select="1"' : ''}>
        <div class="collage c${Math.min(items.length, 4)}">${thumbs || '<div class="collage-empty">No items</div>'}</div>
        <div class="card-body">
          <div class="card-title">${esc(o.name)}</div>
          <div class="card-meta">${plural(items.length, 'item')}${o.occasion ? ' · ' + esc(o.occasion) : ''}${o.wearCount ? ` · worn ${o.wearCount}×` : ''}</div>
        </div>
      </button>`;
  }

  // ---------- Closet ----------
  function renderCloset() {
    const f = state.filter;
    const counts = { All: state.items.length };
    for (const it of state.items) counts[it.category] = (counts[it.category] || 0) + 1;
    const list = filteredItems();
    const chips = ['All', ...Object.keys(CATEGORIES)].filter((c) => c === 'All' || counts[c]).map((c) => `
      <button class="chip ${f.category === c ? 'active' : ''}" data-cat="${esc(c)}">${c === 'All' ? '' : CATEGORY_ICONS[c] + ' '}${esc(c)} <span class="count">${counts[c] || 0}</span></button>`).join('');
    const fc = activeFilterCount();
    const neglected = state.items.filter(isNeglected).length;
    const nudge = neglected && !f.neglected && !f.search ? `
      <button class="nudge" id="nudge">
        <span class="nudge-icon">&#128197;</span>
        <span><strong>${plural(neglected, 'item')}</strong> not worn in ${NEGLECT_DAYS}+ days. Wear, sell, or donate?</span>
        <span class="nudge-cta">Show</span>
      </button>` : '';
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
      body = `<div class="grid">${list.map((it) => itemCard(it, { extra: f.sort === 'costPerWear' ? cpwLabel(it) : '' })).join('')}</div>`;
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
      ${nudge}
      ${f.neglected ? `<div class="active-filter">Showing items not worn in ${NEGLECT_DAYS}+ days <button class="link" id="clear-neglected">Clear</button></div>` : ''}
      <div class="result-count muted">${plural(list.length, 'item')}</div>
      ${body}`;
  }
  const cpwLabel = (it) => { const c = costPerWear(it); return c != null ? `${fmtMoney(c)} per wear` : (it.price ? `${fmtMoney(it.price)} · not worn yet` : 'No price'); };
  function bindCloset(view) {
    const search = $('#search', view);
    search.addEventListener('input', () => {
      state.filter.search = search.value;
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
    $('#nudge', view)?.addEventListener('click', () => { state.filter.neglected = true; state.filter.category = 'All'; state.filter.sort = 'lastWorn'; render(); });
    $('#clear-neglected', view)?.addEventListener('click', () => { state.filter.neglected = false; state.filter.sort = 'newest'; render(); });
    $('#clear-filters', view)?.addEventListener('click', () => {
      state.filter = { ...state.filter, category: 'All', search: '', season: '', color: '', favorites: false, hideLaundry: false, neglected: false };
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
            ${[['newest', 'Newest first'], ['oldest', 'Oldest first'], ['name', 'Name A to Z'], ['mostWorn', 'Most worn'], ['leastWorn', 'Least worn'], ['lastWorn', 'Recently worn'], ['costPerWear', 'Cost per wear']]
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
        <label class="switch"><input type="checkbox" id="f-neglected" ${f.neglected ? 'checked' : ''}><span>Not worn in ${NEGLECT_DAYS}+ days</span></label>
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
      local.neglected = $('#f-neglected', wrap).checked;
      state.filter = local;
      closeModal();
      render();
    });
    $('#f-reset', wrap).addEventListener('click', () => {
      state.filter = { ...state.filter, season: '', color: '', sort: 'newest', favorites: false, hideLaundry: false, neglected: false };
      closeModal();
      render();
    });
  }

  // ---------- Item detail ----------
  const colorHex = (name) => (COLORS.find(([n]) => n === name) || [])[1] || '#ccc';
  function itemDetailHtml(it) {
    const outfitsWith = state.outfits.filter((o) => o.itemIds.includes(it.id));
    const cpw = costPerWear(it);
    return `
      <div class="detail">
        <div class="detail-photo ${it.cutout ? 'cutout' : ''}"><img src="${urlFor(it, 'photo')}" alt="${esc(it.name)}">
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
            ${isNeglected(it) ? `<span class="tag warn">Not worn in ${NEGLECT_DAYS}+ days</span>` : ''}
          </div>
          ${it.notes ? `<p class="notes">${esc(it.notes)}</p>` : ''}
          <div class="stats-row">
            <div><strong>${it.wearCount || 0}</strong><span>times worn</span></div>
            <div><strong>${fmtDate(it.lastWorn)}</strong><span>last worn</span></div>
            ${it.price > 0 ? `<div><strong>${cpw != null ? fmtMoney(cpw) : fmtMoney(it.price)}</strong><span>${cpw != null ? 'per wear' : 'paid, not worn yet'}</span></div>` : `<div><strong>${fmtDate(it.createdAt)}</strong><span>added</span></div>`}
          </div>
          ${outfitsWith.length ? `<p class="muted small">In ${plural(outfitsWith.length, 'outfit')}: ${outfitsWith.map((o) => esc(o.name)).join(', ')}</p>` : ''}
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
        case 'wear': await logWear({ items: [it] }); toast('Logged a wear'); redraw(wrap, itemDetailHtml(it)); render(); break;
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

  // ---------- Add flow ----------
  function openAddSheet() {
    const wrap = openModal(`
      <div class="modal-body">
        <div class="sheet-handle"></div>
        <h2>Add clothing</h2>
        <p class="muted">Lay the item flat or hang it against a plain background for the clearest photo and the best cutout.</p>
        <button class="btn big" data-act="camera">&#128247; Take a photo</button>
        <button class="btn big" data-act="gallery">&#128444; Choose from photos</button>
      </div>`, { sheet: true });
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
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
      id: uid(), name: '', category: 'Tops', subcategory: '', brand: '', color: '', size: '', price: null, seasons: [], tags: [], notes: '',
      favorite: false, inLaundry: false, wearCount: 0, lastWorn: null, cutout: false, createdAt: Date.now(),
    };
    // Photo being edited: { photo, thumb, cutout } plus the untouched original for undo.
    let current = photo ? { ...photo } : null;
    let original = photo ? { photo: photo.photo, thumb: photo.thumb, cutout: false } : (editing && item.original ? { photo: item.original, thumb: null, cutout: false } : null);
    let saved = false;
    let busy = false;
    let previewObjUrl = null;

    const wrap = openModal(`
      <form class="form" id="item-form" novalidate>
        <div class="form-head">
          <button type="button" class="btn ghost" data-act="cancel">Cancel</button>
          <h2>${editing ? 'Edit item' : 'New item'}${remaining ? ` <span class="muted small">(${remaining} more waiting)</span>` : ''}</h2>
          <button type="submit" class="btn primary">Save</button>
        </div>
        <div class="modal-body">
          <div class="photo-pick" id="photo-pick">
            <img id="preview" src="" alt="">
            <div class="photo-busy" id="photo-busy" hidden><div class="spinner"></div><span id="photo-busy-text">Working</span></div>
            <div class="photo-pick-actions">
              <button type="button" class="btn small" data-act="cutout" id="btn-cutout">&#9986; Cut out</button>
              <button type="button" class="btn small" data-act="retake">&#128247;</button>
              <button type="button" class="btn small" data-act="pick">&#128444;</button>
            </div>
          </div>
          <button type="button" class="btn full ai-btn" data-act="suggest" id="btn-suggest">&#10024; Suggest details with AI</button>
          <div class="ai-note muted small" id="ai-note" hidden></div>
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
          <label class="field"><span>Price paid <span class="muted">(${esc(settings.currency)})</span></span><input id="i-price" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Optional, for cost per wear" value="${draft.price != null ? draft.price : ''}"></label>
          <div class="field"><span>Seasons</span>
            <div class="toggle-row">${SEASONS.map((s) => `<button type="button" class="chip ${draft.seasons.includes(s) ? 'active' : ''}" data-season="${s}">${s}</button>`).join('')}</div>
          </div>
          <label class="field"><span>Tags <span class="muted">(comma separated)</span></span><input id="i-tags" type="text" placeholder="work, casual, wedding" value="${esc(draft.tags.join(', '))}" autocomplete="off"></label>
          <label class="field"><span>Notes</span><textarea id="i-notes" rows="2" placeholder="Care instructions, where you bought it, what it pairs with">${esc(draft.notes)}</textarea></label>
          <label class="switch"><input type="checkbox" id="i-fav" ${draft.favorite ? 'checked' : ''}><span>Favourite</span></label>
          ${editing ? '<button type="button" class="btn danger ghost full" data-act="delete">Delete item</button>' : ''}
        </div>
      </form>`, { onClose: () => { if (previewObjUrl) URL.revokeObjectURL(previewObjUrl); if (!editing && !saved) setTimeout(nextInQueue, 250); } });

    const preview = $('#preview', wrap);
    const pick = $('#photo-pick', wrap);
    const cutBtn = $('#btn-cutout', wrap);
    function showPreview() {
      if (previewObjUrl) { URL.revokeObjectURL(previewObjUrl); previewObjUrl = null; }
      const isCut = current ? current.cutout : !!draft.cutout;
      if (current) { previewObjUrl = URL.createObjectURL(current.thumb || current.photo); preview.src = previewObjUrl; }
      else preview.src = urlFor(draft, 'thumb');
      pick.classList.toggle('cutout', isCut);
      cutBtn.innerHTML = isCut ? '&#8634; Undo cutout' : '&#9986; Cut out';
      cutBtn.disabled = !isCut && !(current || draft.photo);
    }
    showPreview();
    function setBusy(on, text = 'Working') {
      busy = on;
      $('#photo-busy', wrap).hidden = !on;
      $('#photo-busy-text', wrap).textContent = text;
      $$('.photo-pick-actions .btn, #btn-suggest', wrap).forEach((b) => { b.disabled = on; });
    }

    const subSel = $('#i-sub', wrap);
    function fillSubs() {
      const subs = CATEGORIES[draft.category] || ['Other'];
      subSel.innerHTML = `<option value="">Any</option>` + subs.map((s) => `<option value="${esc(s)}" ${draft.subcategory === s ? 'selected' : ''}>${esc(s)}</option>`).join('');
    }
    fillSubs();
    function setCategory(c) {
      draft.category = c;
      $$('[data-cat]', wrap).forEach((b) => b.classList.toggle('active', b.dataset.cat === c));
      fillSubs();
    }
    function setColor(c) {
      draft.color = c;
      $$('[data-color]', wrap).forEach((b) => b.classList.toggle('active', b.dataset.color === draft.color));
      $('#i-color-label', wrap).textContent = draft.color || 'Tap a colour';
    }
    function setSeasons(list) {
      draft.seasons = [...list];
      $$('[data-season]', wrap).forEach((b) => b.classList.toggle('active', draft.seasons.includes(b.dataset.season)));
    }

    // --- Background removal ---
    async function doCutout() {
      const src = current ? (current.cutout ? original?.photo : current.photo) : (draft.cutout ? draft.original : draft.photo);
      if (!src) return;
      setBusy(true, settings.bgMode === 'ai' ? 'Removing background' : 'Cutting out');
      try {
        const result = await cutOut(src, (frac, key) => {
          $('#photo-busy-text', wrap).textContent = /model|onnx|wasm/i.test(key || '') ? `Downloading model ${Math.round(frac * 100)}%` : 'Removing background';
        });
        if (!result) { toast('Could not find a plain background. Try a cleaner backdrop.', 3500); return; }
        if (!original) original = { photo: draft.photo, thumb: draft.thumb, cutout: false };
        current = result;
        showPreview();
      } catch (err) {
        console.error(err);
        toast(err.message || 'Cutout failed', 3500);
      } finally { setBusy(false); }
    }
    function undoCutout() {
      if (original) { current = { photo: original.photo, thumb: original.thumb, cutout: false }; if (!current.thumb) regenThumb(current); }
      showPreview();
    }
    async function regenThumb(entry) {
      const img = await loadImage(entry.photo);
      entry.thumb = await resizeToBlob(img, THUMB_MAX, 0.75, { transparent: entry.cutout });
      showPreview();
    }

    // --- AI suggestions ---
    async function doSuggest() {
      if (!settings.apiKey) {
        toast('Add your Claude API key in Settings to use suggestions', 3500);
        openApiKeySheet(() => doSuggest());
        return;
      }
      const src = current ? current.photo : draft.photo;
      if (!src) return;
      setBusy(true, 'Asking Claude');
      $('#btn-suggest', wrap).innerHTML = '<span class="spinner small"></span> Asking Claude';
      try {
        const s = await AITagger.suggest({ blob: src, apiKey: settings.apiKey, model: settings.aiModel, categories: CATEGORIES, colors: COLOR_NAMES, seasons: SEASONS });
        const nameEl = $('#i-name', wrap), brandEl = $('#i-brand', wrap), tagsEl = $('#i-tags', wrap), notesEl = $('#i-notes', wrap);
        const filled = [];
        if (!nameEl.value.trim() && s.name) { nameEl.value = s.name; filled.push('name'); }
        if (s.category && (!editing || !draft.name)) { setCategory(s.category); filled.push('category'); }
        if (s.subcategory) { draft.subcategory = s.subcategory; fillSubs(); }
        if (!draft.color && s.color) { setColor(s.color); filled.push('colour'); }
        if (!draft.seasons.length && s.seasons.length) { setSeasons(s.seasons); filled.push('seasons'); }
        if (!brandEl.value.trim() && s.brand) { brandEl.value = s.brand; filled.push('brand'); }
        if (!tagsEl.value.trim() && s.tags.length) { tagsEl.value = s.tags.join(', '); filled.push('tags'); }
        if (!notesEl.value.trim() && s.notes) { notesEl.value = s.notes; filled.push('notes'); }
        const note = $('#ai-note', wrap);
        note.hidden = false;
        note.textContent = filled.length ? `Suggested ${filled.join(', ')} with Claude. Check and adjust before saving.` : 'Claude had no new suggestions for the empty fields.';
      } catch (err) {
        console.error(err);
        toast(err.message || 'Suggestion failed', 4000);
      } finally {
        setBusy(false);
        $('#btn-suggest', wrap).innerHTML = '&#10024; Suggest details with AI';
      }
    }

    // File inputs for changing the photo inside the form.
    const replacePhoto = async (file) => {
      if (!file) return;
      try {
        current = await processPhoto(file);
        original = { photo: current.photo, thumb: current.thumb, cutout: false };
        showPreview();
        if (settings.autoCutout) await doCutout();
        if (settings.autoTag && settings.apiKey) await doSuggest();
      } catch { toast('Could not read that photo'); }
    };
    const camIn = document.createElement('input'); camIn.type = 'file'; camIn.accept = 'image/*'; camIn.capture = 'environment'; camIn.hidden = true;
    const galIn = document.createElement('input'); galIn.type = 'file'; galIn.accept = 'image/*'; galIn.hidden = true;
    camIn.addEventListener('change', () => replacePhoto(camIn.files[0]));
    galIn.addEventListener('change', () => replacePhoto(galIn.files[0]));
    wrap.appendChild(camIn); wrap.appendChild(galIn);

    wrap.addEventListener('click', async (e) => {
      if (busy && e.target.closest('.photo-pick-actions, #btn-suggest')) return;
      const cat = e.target.closest('[data-cat]');
      if (cat) { draft.subcategory = ''; setCategory(cat.dataset.cat); return; }
      const col = e.target.closest('[data-color]');
      if (col) { setColor(draft.color === col.dataset.color ? '' : col.dataset.color); return; }
      const sea = e.target.closest('[data-season]');
      if (sea) {
        const s = sea.dataset.season;
        setSeasons(draft.seasons.includes(s) ? draft.seasons.filter((x) => x !== s) : [...draft.seasons, s]);
        return;
      }
      const b = e.target.closest('[data-act]');
      if (!b) return;
      switch (b.dataset.act) {
        case 'cancel': closeModal(); break;
        case 'retake': camIn.click(); break;
        case 'pick': galIn.click(); break;
        case 'cutout': (current ? current.cutout : draft.cutout) ? undoCutout() : doCutout(); break;
        case 'suggest': doSuggest(); break;
        case 'delete':
          if (await confirmDialog('Delete this item?', 'The photo and details are removed from this device.')) {
            await deleteItem(draft.id); saved = true; toast('Item deleted'); closeModal(); render();
          }
          break;
      }
    });

    $('#item-form', wrap).addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) { toast('Wait for the photo to finish processing'); return; }
      draft.name = $('#i-name', wrap).value.trim();
      draft.subcategory = subSel.value;
      draft.brand = $('#i-brand', wrap).value.trim();
      draft.size = $('#i-size', wrap).value.trim();
      const price = parseFloat($('#i-price', wrap).value);
      draft.price = isNaN(price) || price < 0 ? null : price;
      draft.tags = $('#i-tags', wrap).value.split(',').map((t) => t.trim()).filter(Boolean);
      draft.notes = $('#i-notes', wrap).value.trim();
      draft.favorite = $('#i-fav', wrap).checked;
      if (!draft.name) draft.name = draft.subcategory || draft.category;
      if (current) {
        draft.photo = current.photo; draft.thumb = current.thumb; draft.cutout = !!current.cutout;
        draft.original = current.cutout && original ? original.photo : null;
        revokeUrls(draft.id);
      }
      if (!draft.photo) { toast('Add a photo first'); return; }
      saved = true;
      await saveItem(draft);
      toast(editing ? 'Saved' : 'Added to your wardrobe');
      state.filter.category = 'All';
      await closeModal();
      render();
      if (!editing) nextInQueue();
    });

    // Automatic processing for freshly captured photos.
    if (photo && !editing) {
      (async () => {
        if (settings.autoCutout) await doCutout();
        if (settings.autoTag && settings.apiKey) await doSuggest();
      })();
    }
  }

  function openApiKeySheet(onSaved) {
    const wrap = openModal(`
      <div class="modal-body">
        <div class="sheet-handle"></div>
        <h2>Connect Claude</h2>
        <p class="muted small">Paste an API key from <strong>console.anthropic.com</strong>. It is stored only on this device and sent only to Anthropic when you ask for suggestions. Photos you tag are sent to Anthropic for analysis.</p>
        <label class="field"><span>API key</span><input id="k-key" type="password" placeholder="sk-ant-..." autocomplete="off" spellcheck="false"></label>
        <div class="row gap end">
          <button class="btn" data-act="cancel">Cancel</button>
          <button class="btn primary" data-act="save">Save</button>
        </div>
      </div>`, { sheet: true });
    wrap.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'save') {
        const k = $('#k-key', wrap).value.trim();
        if (!k) { toast('Paste a key first'); return; }
        settings.apiKey = k; saveSettings();
        await closeModal();
        toast('Claude connected');
        if (onSaved) onSaved();
      } else closeModal();
    });
  }

  // ---------- Outfits ----------
  function segmented() {
    return `
      <div class="segmented" role="tablist">
        <button class="${state.outfitsTab === 'outfits' ? 'active' : ''}" data-seg="outfits">Outfits</button>
        <button class="${state.outfitsTab === 'planner' ? 'active' : ''}" data-seg="planner">Planner</button>
      </div>`;
  }
  function bindSegmented(view) {
    $$('[data-seg]', view).forEach((b) => b.addEventListener('click', () => { state.outfitsTab = b.dataset.seg; render(); }));
  }
  function renderOutfits() {
    const list = [...state.outfits].sort((a, b) => b.createdAt - a.createdAt);
    return `
      ${segmented()}
      <div class="toolbar">
        <h2 class="page-title">Outfits</h2>
        <button class="btn primary" id="new-outfit" ${state.items.length ? '' : 'disabled'}>+ New outfit</button>
      </div>
      ${list.length ? `<div class="grid outfits">${list.map((o) => outfitCard(o)).join('')}</div>` : `
        <div class="empty">
          <div class="empty-icon">&#10024;</div>
          <h2>No outfits yet</h2>
          <p class="muted">${state.items.length ? 'Combine pieces from your closet into outfits you can plan and log with one tap.' : 'Add some clothes to your closet first, then build outfits from them.'}</p>
        </div>`}`;
  }
  function bindOutfits(view) {
    bindSegmented(view);
    $('#new-outfit', view)?.addEventListener('click', () => openOutfitForm({}));
    $$('.outfit-card', view).forEach((c) => c.addEventListener('click', () => openOutfitDetail(c.dataset.id)));
  }
  function outfitDetailHtml(o) {
    const items = o.itemIds.map(itemById).filter(Boolean);
    const total = items.reduce((s, it) => s + (it.price || 0), 0);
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
            ${total ? `<div><strong>${fmtMoney(total)}</strong><span>outfit value</span></div>` : ''}
          </div>
          <div class="actions">
            <button class="btn primary" data-act="wear">Wore this outfit today</button>
            <button class="btn" data-act="plan">Plan for a day</button>
            <button class="btn danger ghost" data-act="delete">Delete outfit</button>
          </div>
        </div>
      </div>`;
  }
  function openOutfitDetail(id) {
    const o = outfitById(id);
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
          const items = o.itemIds.map(itemById).filter(Boolean);
          await logWear({ items, outfits: [o] });
          toast(`Logged a wear for ${plural(items.length, 'item')}`);
          redraw(wrap, outfitDetailHtml(o)); render();
          break;
        }
        case 'plan': openDatePicker(async (date) => {
          const p = ensurePlan(date);
          if (!p.outfitIds.includes(o.id)) p.outfitIds.push(o.id);
          await savePlan(p);
          toast(`Planned for ${fmtDate(fromKey(date).getTime())}`);
        }); break;
        case 'delete':
          if (await confirmDialog('Delete this outfit?', 'The clothing items stay in your closet.')) {
            await deleteOutfit(id); toast('Outfit deleted'); closeModal(); render();
          }
          break;
      }
    });
  }
  function openDatePicker(onPick) {
    const wrap = openModal(`
      <div class="modal-body">
        <div class="sheet-handle"></div>
        <h2>Which day?</h2>
        <div class="row gap wrap">
          ${[0, 1, 2, 3, 4, 5, 6].map((n) => { const d = new Date(); d.setDate(d.getDate() + n); return `<button class="chip" data-date="${dateKey(d)}">${n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}</button>`; }).join('')}
        </div>
        <label class="field" style="margin-top:.8rem"><span>Or pick a date</span><input type="date" id="dp-date" value="${todayKey()}"></label>
        <div class="row gap end"><button class="btn" data-act="cancel">Cancel</button><button class="btn primary" data-act="ok">Add to plan</button></div>
      </div>`, { sheet: true });
    wrap.addEventListener('click', async (e) => {
      const chip = e.target.closest('[data-date]');
      if (chip) { await closeModal(); onPick(chip.dataset.date); return; }
      const b = e.target.closest('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'ok') { const v = $('#dp-date', wrap).value; if (!v) return; await closeModal(); onPick(v); }
      else closeModal();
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
          <label class="field"><span>Occasion</span><input id="o-occ" type="text" placeholder="Work, weekend, date night" value="${esc(draft.occasion)}" autocomplete="off"></label>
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
      await closeModal();
      state.outfitsTab = 'outfits';
      navigate('outfits');
    });
  }

  // ---------- Planner ----------
  function renderPlanner() {
    const m = state.plannerMonth;
    const monthLabel = m.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const first = new Date(m.getFullYear(), m.getMonth(), 1);
    const daysInMonth = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
    const lead = (first.getDay() + 6) % 7; // Monday first
    const today = todayKey();
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push('<div class="cal-cell empty"></div>');
    for (let d = 1; d <= daysInMonth; d++) {
      const key = dateKey(new Date(m.getFullYear(), m.getMonth(), d));
      const p = planFor(key);
      const has = p && (p.outfitIds.length || p.itemIds.length);
      const items = p ? planItems(p) : [];
      const thumb = items[0] ? `<img src="${urlFor(items[0], 'thumb')}" alt="" class="${items[0].cutout ? 'cutout' : ''}">` : '';
      cells.push(`
        <button class="cal-cell ${key === today ? 'today' : ''} ${key === state.plannerDay ? 'selected' : ''} ${has ? (p.worn ? 'worn' : 'planned') : ''}" data-day="${key}">
          <span class="cal-num">${d}</span>
          ${thumb ? `<span class="cal-thumb">${thumb}</span>` : ''}
          ${has ? `<span class="cal-dot"></span>` : ''}
        </button>`);
    }
    const sel = state.plannerDay;
    const p = planFor(sel);
    const selDate = fromKey(sel);
    const isPast = sel < today;
    const outfits = p ? p.outfitIds.map(outfitById).filter(Boolean) : [];
    const directItems = p ? p.itemIds.map(itemById).filter(Boolean) : [];
    const allItems = p ? planItems(p) : [];
    const has = outfits.length || directItems.length;
    const wornThisMonth = state.plans.filter((x) => x.worn && x.date.startsWith(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`)).length;
    return `
      ${segmented()}
      <div class="toolbar">
        <button class="icon-btn" id="cal-prev" aria-label="Previous month">&#8249;</button>
        <h2 class="page-title center">${esc(monthLabel)}</h2>
        <button class="icon-btn" id="cal-next" aria-label="Next month">&#8250;</button>
      </div>
      <div class="cal-head">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<span>${d}</span>`).join('')}</div>
      <div class="cal-grid">${cells.join('')}</div>
      <div class="cal-legend muted small"><span class="cal-dot planned"></span> Planned <span class="cal-dot worn"></span> Worn · ${plural(wornThisMonth, 'day')} logged this month</div>
      <section class="panel day-panel">
        <div class="row between">
          <h3>${sel === today ? 'Today' : selDate.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
          ${has && p.worn ? '<span class="tag ok">Worn &#10003;</span>' : ''}
        </div>
        ${outfits.length ? `<div class="grid outfits small">${outfits.map((o) => outfitCard(o)).join('')}</div>` : ''}
        ${directItems.length ? `<div class="grid small">${directItems.map((it) => itemCard(it)).join('')}</div>` : ''}
        ${!has ? `<p class="muted small">${isPast ? 'Nothing logged for this day.' : 'Nothing planned yet. Add an outfit or individual pieces.'}</p>` : ''}
        <label class="field"><span>Note</span><input id="plan-note" type="text" placeholder="Dinner with friends, rainy forecast" value="${esc(p?.note || '')}"></label>
        <div class="actions">
          ${has && !p.worn ? `<button class="btn primary" data-act="worn">${isPast ? 'Mark as worn' : sel === today ? 'Wearing this today' : 'Mark as worn'}</button>` : ''}
          <button class="btn" data-act="add-outfit" ${state.outfits.length ? '' : 'disabled'}>+ Outfit</button>
          <button class="btn" data-act="add-items" ${state.items.length ? '' : 'disabled'}>+ Items</button>
          ${has ? '<button class="btn danger ghost" data-act="clear">Clear day</button>' : ''}
        </div>
        ${allItems.length ? `<p class="muted small">${plural(allItems.length, 'piece')} in total${allItems.some((it) => it.inLaundry) ? ' · some are in the laundry' : ''}</p>` : ''}
      </section>`;
  }
  function bindPlanner(view) {
    bindSegmented(view);
    $('#cal-prev', view).addEventListener('click', () => { state.plannerMonth = new Date(state.plannerMonth.getFullYear(), state.plannerMonth.getMonth() - 1, 1); render(); });
    $('#cal-next', view).addEventListener('click', () => { state.plannerMonth = new Date(state.plannerMonth.getFullYear(), state.plannerMonth.getMonth() + 1, 1); render(); });
    $$('.cal-cell[data-day]', view).forEach((c) => c.addEventListener('click', () => { state.plannerDay = c.dataset.day; render(); }));
    $$('.day-panel .card[data-id]', view).forEach((c) => c.addEventListener('click', () => openItemDetail(c.dataset.id)));
    $$('.day-panel .outfit-card[data-id]', view).forEach((c) => c.addEventListener('click', () => openOutfitDetail(c.dataset.id)));
    const note = $('#plan-note', view);
    note.addEventListener('change', async () => { const p = ensurePlan(state.plannerDay); p.note = note.value.trim(); await savePlan(p); });
    // Delegate on the panel (recreated each render) rather than the persistent view element.
    $('.day-panel', view).addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const date = state.plannerDay;
      switch (b.dataset.act) {
        case 'worn': {
          const p = planFor(date); if (!p) return;
          const items = planItems(p);
          await logWear({ items, outfits: p.outfitIds.map(outfitById).filter(Boolean), date });
          toast(`Logged ${plural(items.length, 'item')} as worn`);
          render();
          break;
        }
        case 'add-outfit': openOutfitPicker(async (o) => { const p = ensurePlan(date); if (!p.outfitIds.includes(o.id)) p.outfitIds.push(o.id); await savePlan(p); render(); }); break;
        case 'add-items': openItemPicker(planFor(date)?.itemIds || [], async (ids) => { const p = ensurePlan(date); p.itemIds = ids; await savePlan(p); render(); }); break;
        case 'clear':
          if (await confirmDialog('Clear this day?', 'Removes the plan for this day. Wear counts already logged are kept.', 'Clear')) {
            const p = planFor(date); if (p) { p.outfitIds = []; p.itemIds = []; p.note = ''; p.worn = false; await savePlan(p); }
            render();
          }
          break;
      }
    });
  }
  function openOutfitPicker(onPick) {
    const list = [...state.outfits].sort((a, b) => (b.lastWorn || 0) - (a.lastWorn || 0));
    const wrap = openModal(`
      <div class="detail">
        <div class="form-head"><span></span><h2>Choose an outfit</h2><button class="btn ghost" data-act="close">Close</button></div>
        <div class="modal-body"><div class="grid outfits small">${list.map((o) => outfitCard(o, { selectable: true })).join('')}</div></div>
      </div>`);
    wrap.addEventListener('click', async (e) => {
      const card = e.target.closest('.outfit-card[data-id]');
      if (card) { const o = outfitById(card.dataset.id); await closeModal(); if (o) onPick(o); return; }
      if (e.target.closest('[data-act="close"]')) closeModal();
    });
  }
  function openItemPicker(initial, onDone) {
    const selected = new Set(initial);
    let cat = 'All';
    const wrap = openModal(`
      <div class="detail">
        <div class="form-head"><button class="btn ghost" data-act="cancel">Cancel</button><h2>Pick items <span class="muted small" id="p-count">(${selected.size})</span></h2><button class="btn primary" data-act="done">Done</button></div>
        <div class="modal-body"><div class="chips" id="p-cats"></div><div class="grid small" id="p-grid"></div></div>
      </div>`);
    function draw() {
      const cats = ['All', ...Object.keys(CATEGORIES).filter((c) => state.items.some((i) => i.category === c))];
      $('#p-cats', wrap).innerHTML = cats.map((c) => `<button type="button" class="chip ${cat === c ? 'active' : ''}" data-pcat="${esc(c)}">${esc(c)}</button>`).join('');
      const list = state.items.filter((i) => cat === 'All' || i.category === cat).sort((a, b) => b.createdAt - a.createdAt);
      $('#p-grid', wrap).innerHTML = list.map((it) => itemCard(it, { selectable: true, selected: selected.has(it.id) })).join('');
    }
    draw();
    wrap.addEventListener('click', async (e) => {
      const pc = e.target.closest('[data-pcat]');
      if (pc) { cat = pc.dataset.pcat; draw(); return; }
      const card = e.target.closest('.card[data-select]');
      if (card) {
        const id = card.dataset.id;
        if (selected.has(id)) selected.delete(id); else selected.add(id);
        card.classList.toggle('selected', selected.has(id));
        $('.check', card).textContent = selected.has(id) ? '✓' : '';
        $('#p-count', wrap).textContent = `(${selected.size})`;
        return;
      }
      const b = e.target.closest('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'done') { await closeModal(); onDone([...selected]); } else closeModal();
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
    const neglected = state.items.filter(isNeglected).length;
    const priced = state.items.filter((i) => i.price > 0);
    const value = priced.reduce((s, i) => s + i.price, 0);
    const wears = priced.reduce((s, i) => s + (i.wearCount || 0), 0);
    const bestValue = priced.filter((i) => i.wearCount > 0).sort((a, b) => costPerWear(a) - costPerWear(b)).slice(0, 3);
    const unworn = priced.filter((i) => !i.wearCount).sort((a, b) => b.price - a.price).slice(0, 3);
    return `
      <div class="stats-row">
        <div><strong>${total}</strong><span>items</span></div>
        <div><strong>${state.outfits.length}</strong><span>outfits</span></div>
        <div><strong>${never}</strong><span>never worn</span></div>
      </div>
      ${priced.length ? `
      <div class="stats-row">
        <div><strong>${fmtMoney(value)}</strong><span>wardrobe value</span></div>
        <div><strong>${wears ? fmtMoney(value / wears) : '–'}</strong><span>avg cost per wear</span></div>
        <div><strong>${fmtMoney(unworn.reduce((s, i) => s + i.price, 0))}</strong><span>spent, never worn</span></div>
      </div>` : ''}
      ${perCat.length ? `<div class="bars">${perCat.map(([c, n]) => `
        <div class="bar-row"><span class="bar-label">${CATEGORY_ICONS[c]} ${esc(c)}</span>
          <div class="bar"><div class="bar-fill" style="width:${(n / max) * 100}%"></div></div><span class="bar-num">${n}</span></div>`).join('')}</div>` : ''}
      ${mostWorn.length ? `<h3>Most worn</h3><div class="grid small">${mostWorn.map((it) => itemCard(it, { extra: `${it.wearCount} wears` })).join('')}</div>` : ''}
      ${bestValue.length ? `<h3>Best value</h3><div class="grid small">${bestValue.map((it) => itemCard(it, { extra: cpwLabel(it) })).join('')}</div>` : ''}
      ${unworn.length ? `<h3>Bought, never worn</h3><div class="grid small">${unworn.map((it) => itemCard(it, { extra: fmtMoney(it.price) })).join('')}</div>` : ''}
      ${neglected ? `<p class="muted small">${plural(neglected, 'item')} not worn in over ${NEGLECT_DAYS} days.</p>` : ''}`;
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
    const keyMasked = settings.apiKey ? settings.apiKey.slice(0, 7) + '…' + settings.apiKey.slice(-4) : '';
    return `
      <div class="toolbar"><h2 class="page-title">Settings</h2></div>
      <section class="panel">
        <h3>Statistics</h3>
        ${statsHtml()}
      </section>
      <section class="panel">
        <h3>Photo cutouts</h3>
        <p class="muted small">Remove the background so the grid shows clean cutouts. Both methods run entirely on this device.</p>
        <label class="field"><span>Method</span>
          <select id="s-bgmode">
            <option value="ai" ${settings.bgMode === 'ai' ? 'selected' : ''}>AI model (best results, downloads about 40 MB once)</option>
            <option value="quick" ${settings.bgMode === 'quick' ? 'selected' : ''}>Quick (offline, needs a plain background)</option>
          </select></label>
        <label class="switch"><input type="checkbox" id="s-autocut" ${settings.autoCutout ? 'checked' : ''}><span>Cut out new photos automatically</span></label>
      </section>
      <section class="panel">
        <h3>AI tagging with Claude</h3>
        <p class="muted small">Claude looks at a photo and suggests the name, category, colour, seasons, and tags so you only confirm. Photos you tag are sent to Anthropic. You need your own API key from console.anthropic.com; usage is billed to that key.</p>
        <div class="row gap wrap">
          <span class="muted small">${settings.apiKey ? `Key saved: <code>${esc(keyMasked)}</code>` : 'No API key saved'}</span>
          <button class="btn small" id="s-key">${settings.apiKey ? 'Change key' : 'Add key'}</button>
          ${settings.apiKey ? '<button class="btn small danger ghost" id="s-key-remove">Remove</button>' : ''}
        </div>
        <label class="field" style="margin-top:.8rem"><span>Model</span>
          <select id="s-model">${AITagger.MODELS.map(([id, label]) => `<option value="${id}" ${settings.aiModel === id ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
        <label class="switch"><input type="checkbox" id="s-autotag" ${settings.autoTag ? 'checked' : ''} ${settings.apiKey ? '' : 'disabled'}><span>Suggest details for new photos automatically</span></label>
      </section>
      <section class="panel">
        <h3>Money</h3>
        <label class="field"><span>Currency for prices and cost per wear</span>
          <select id="s-currency">${CURRENCIES.map((c) => `<option value="${c}" ${settings.currency === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      </section>
      <section class="panel">
        <h3>Backup</h3>
        <p class="muted small">Everything is stored only on this device. Export a backup file to keep a copy or move to another phone. Your API key is not included.</p>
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
    $('#s-bgmode', view).addEventListener('change', (e) => { settings.bgMode = e.target.value; saveSettings(); });
    $('#s-autocut', view).addEventListener('change', (e) => { settings.autoCutout = e.target.checked; saveSettings(); });
    $('#s-model', view).addEventListener('change', (e) => { settings.aiModel = e.target.value; saveSettings(); });
    $('#s-autotag', view).addEventListener('change', (e) => { settings.autoTag = e.target.checked; saveSettings(); });
    $('#s-currency', view).addEventListener('change', (e) => { settings.currency = e.target.value; saveSettings(); render(); });
    $('#s-key', view).addEventListener('click', () => openApiKeySheet(() => render()));
    $('#s-key-remove', view)?.addEventListener('click', () => { settings.apiKey = ''; settings.autoTag = false; saveSettings(); toast('API key removed'); render(); });
    $('#export', view).addEventListener('click', exportBackup);
    $('#import', view).addEventListener('click', () => $('#file-import').click());
    $('#wipe', view).addEventListener('click', async () => {
      if (await confirmDialog('Delete everything?', 'All items, photos, outfits, and plans are removed from this device.', 'Delete all')) {
        await DB.items.clear(); await DB.outfits.clear(); await DB.plans.clear();
        state.items.forEach((i) => revokeUrls(i.id));
        state.items = []; state.outfits = []; state.plans = [];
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
      const { photo, thumb, original, ...rest } = it;
      items.push({ ...rest, photo: photo ? await blobToDataUrl(photo) : null, original: original ? await blobToDataUrl(original) : null });
    }
    const data = { app: 'wardrobe', version: 2, exportedAt: new Date().toISOString(), items, outfits: state.outfits, plans: state.plans };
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
        const cutout = !!raw.cutout;
        const img = await loadImage(photoBlob);
        const thumb = await resizeToBlob(img, THUMB_MAX, 0.75, { transparent: cutout });
        const original = raw.original ? await dataUrlToBlob(raw.original) : null;
        const item = { ...raw, photo: photoBlob, thumb, original, cutout };
        if (itemById(item.id)) revokeUrls(item.id);
        await saveItem(item); added++;
      }
      for (const o of data.outfits || []) await saveOutfit(o);
      for (const p of data.plans || []) { const idx = state.plans.findIndex((x) => x.date === p.date); if (idx >= 0) state.plans[idx] = p; else state.plans.push(p); await DB.plans.put(p); }
      toast(`Imported ${plural(added, 'item')}`);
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

  // Photos shared into the app from the OS share sheet (Android PWA share_target).
  function listenForSharedFiles() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'shared-files' && e.data.files?.length) handleFiles(e.data.files);
    });
  }

  async function init() {
    await loadAll();
    render();
    listenForSharedFiles();
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW registration failed', err));
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }
  init();

  // Exposed for tests and debugging.
  window.__wardrobe = { state, settings };
})();
