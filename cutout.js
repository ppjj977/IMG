/* Background removal.
 * Two strategies:
 *   Cutout.ai(blob, onProgress)  - on-device neural segmentation via @imgly/background-removal
 *                                  (loaded on demand from a CDN; model is cached by the browser).
 *   Cutout.quick(blob)           - offline flood fill from the image border. Works when the item is
 *                                  photographed against a plain, evenly lit background.
 * Both return a PNG Blob with transparency, cropped to the item, or null when nothing was found.
 */
const Cutout = (() => {
  const LIB_URL = 'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm';
  let libPromise = null;

  function loadImage(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read image')); };
      img.src = url;
    });
  }
  function toBlob(canvas) {
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  }

  /** Crop a canvas with transparency to the bounding box of visible pixels, with padding.
   *  Faint matte noise (alpha below 24) is cleared first, and the box is found from row and
   *  column projections so isolated specks in the background cannot stretch it. */
  function cropToContent(canvas, padRatio = 0.05) {
    const ctx = canvas.getContext('2d');
    const { width: w, height: h } = canvas;
    const imageData = ctx.getImageData(0, 0, w, h);
    const data = imageData.data;
    let cleared = false;
    for (let i = 3; i < data.length; i += 4) { if (data[i] > 0 && data[i] < 24) { data[i] = 0; cleared = true; } }
    if (cleared) ctx.putImageData(imageData, 0, 0);
    const rows = new Uint32Array(h), cols = new Uint32Array(w);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 64) { rows[y]++; cols[x]++; }
      }
    }
    const rowMin = Math.max(3, Math.round(w * 0.01)), colMin = Math.max(3, Math.round(h * 0.01));
    let minY = 0; while (minY < h && rows[minY] < rowMin) minY++;
    let maxY = h - 1; while (maxY >= 0 && rows[maxY] < rowMin) maxY--;
    let minX = 0; while (minX < w && cols[minX] < colMin) minX++;
    let maxX = w - 1; while (maxX >= 0 && cols[maxX] < colMin) maxX--;
    if (maxX < minX || maxY < minY) return null;
    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    if ((bw * bh) / (w * h) < 0.02) return null;
    const pad = Math.round(Math.max(bw, bh) * padRatio);
    const sx = Math.max(0, minX - pad), sy = Math.max(0, minY - pad);
    const sw = Math.min(w, maxX + pad + 1) - sx, sh = Math.min(h, maxY + pad + 1) - sy;
    const out = document.createElement('canvas');
    out.width = sw; out.height = sh;
    out.getContext('2d').drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    return out;
  }

  async function ai(blob, onProgress) {
    if (!libPromise) {
      libPromise = import(LIB_URL).catch((err) => { libPromise = null; throw new Error('Could not load the background removal model. Check your connection.'); });
    }
    const lib = await libPromise;
    const removeBackground = lib.removeBackground || lib.default;
    const result = await removeBackground(blob, {
      model: 'isnet_quint8', // smallest model (~40 MB), good for phones
      output: { format: 'image/png', quality: 0.9 },
      progress: (key, current, total) => {
        if (onProgress && total) onProgress(current / total, key);
      },
    });
    const img = await loadImage(result);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    hardenMatte(ctx, canvas.width, canvas.height);
    keepMainComponents(ctx, canvas.width, canvas.height);
    const cropped = cropToContent(canvas);
    return cropped ? toBlob(cropped) : null;
  }

  /** Segmentation models return a soft matte; remap alpha so faint haze becomes fully transparent
   *  and confident foreground becomes fully opaque, keeping a smooth ramp at the edges. */
  function hardenMatte(ctx, w, h, lo = 80, hi = 190) {
    const imageData = ctx.getImageData(0, 0, w, h);
    const d = imageData.data;
    const range = hi - lo;
    for (let i = 3; i < d.length; i += 4) {
      const a = d[i];
      d[i] = a <= lo ? 0 : a >= hi ? 255 : Math.round(((a - lo) / range) * 255);
    }
    ctx.putImageData(imageData, 0, 0);
  }

  /** Keep only the sizeable connected regions of the matte (the garment, or both shoes of a pair) and
   *  clear stray blobs and haze elsewhere. Regions smaller than minRatio of the largest are dropped. */
  function keepMainComponents(ctx, w, h, minRatio = 0.15) {
    const imageData = ctx.getImageData(0, 0, w, h);
    const d = imageData.data;
    const n = w * h;
    const label = new Int32Array(n); // 0 = unvisited/background, otherwise component id
    const queue = new Int32Array(n);
    const areas = [0];
    let next = 1;
    for (let start = 0; start < n; start++) {
      if (label[start] || d[start * 4 + 3] <= 128) continue;
      const id = next++;
      let head = 0, tail = 0, area = 0;
      label[start] = id; queue[tail++] = start;
      while (head < tail) {
        const p = queue[head++]; area++;
        const x = p % w, y = (p - x) / w;
        const tryPush = (q) => { if (!label[q] && d[q * 4 + 3] > 128) { label[q] = id; queue[tail++] = q; } };
        if (x > 0) tryPush(p - 1);
        if (x < w - 1) tryPush(p + 1);
        if (y > 0) tryPush(p - w);
        if (y < h - 1) tryPush(p + w);
      }
      areas.push(area);
    }
    if (next === 1) return;
    const maxArea = Math.max(...areas);
    const keep = areas.map((a) => a >= maxArea * minRatio);
    // Coarse block map around kept regions; everything outside becomes transparent (removes haze too).
    const B = 16, bw = Math.ceil(w / B), bh = Math.ceil(h / B);
    const blocks = new Uint8Array(bw * bh);
    for (let p = 0; p < n; p++) {
      if (label[p] && keep[label[p]]) { const x = p % w, y = (p - x) / w; blocks[Math.floor(y / B) * bw + Math.floor(x / B)] = 1; }
    }
    const grown = new Uint8Array(blocks);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      if (!blocks[by * bw + bx]) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = by + dy, xx = bx + dx;
        if (yy >= 0 && yy < bh && xx >= 0 && xx < bw) grown[yy * bw + xx] = 1;
      }
    }
    for (let p = 0; p < n; p++) {
      const a = d[p * 4 + 3];
      if (!a) continue;
      const x = p % w, y = (p - x) / w;
      if (!grown[Math.floor(y / B) * bw + Math.floor(x / B)] || (label[p] && !keep[label[p]])) d[p * 4 + 3] = 0;
    }
    ctx.putImageData(imageData, 0, 0);
  }

  async function quick(blob) {
    const img = await loadImage(blob);
    const MAX = 1400;
    const scale = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const imageData = ctx.getImageData(0, 0, w, h);
    const d = imageData.data;

    // Sample the border to estimate the background colour and its variance.
    const samples = [];
    const inset = 2;
    const step = Math.max(1, Math.floor((w + h) / 400));
    for (let x = 0; x < w; x += step) { samples.push((inset * w + x) * 4, ((h - 1 - inset) * w + x) * 4); }
    for (let y = 0; y < h; y += step) { samples.push((y * w + inset) * 4, (y * w + (w - 1 - inset)) * 4); }
    const chan = [[], [], []];
    for (const i of samples) { chan[0].push(d[i]); chan[1].push(d[i + 1]); chan[2].push(d[i + 2]); }
    const median = (arr) => { const s = [...arr].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
    const bg = chan.map(median);
    let variance = 0;
    for (const i of samples) {
      variance += (d[i] - bg[0]) ** 2 + (d[i + 1] - bg[1]) ** 2 + (d[i + 2] - bg[2]) ** 2;
    }
    const std = Math.sqrt(variance / samples.length);
    const threshold = Math.min(110, Math.max(45, std * 2.5));
    const t2 = threshold * threshold;

    // Flood fill from the border through pixels close to the background colour.
    const mask = new Uint8Array(w * h); // 1 = background
    const queue = new Int32Array(w * h);
    let head = 0, tail = 0;
    const isBg = (p) => {
      const i = p * 4;
      const dr = d[i] - bg[0], dg = d[i + 1] - bg[1], db = d[i + 2] - bg[2];
      return dr * dr + dg * dg + db * db <= t2;
    };
    const seed = (p) => { if (!mask[p] && isBg(p)) { mask[p] = 1; queue[tail++] = p; } };
    for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
    while (head < tail) {
      const p = queue[head++];
      const x = p % w, y = (p - x) / w;
      if (x > 0) seed(p - 1);
      if (x < w - 1) seed(p + 1);
      if (y > 0) seed(p - w);
      if (y < h - 1) seed(p + w);
    }
    const bgCount = tail;
    const bgRatio = bgCount / (w * h);
    if (bgRatio < 0.15 || bgRatio > 0.985) return null; // No plain background detected.

    // Shrink the object by one pixel to remove colour fringing, then feather the edge.
    const grown = new Uint8Array(mask);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        if (!mask[p] && (mask[p - 1] || mask[p + 1] || mask[p - w] || mask[p + w])) grown[p] = 2;
      }
    }
    for (let p = 0; p < w * h; p++) {
      if (grown[p] === 1) d[p * 4 + 3] = 0;
      else if (grown[p] === 2) d[p * 4 + 3] = 110;
    }
    ctx.putImageData(imageData, 0, 0);
    const cropped = cropToContent(canvas);
    return cropped ? toBlob(cropped) : null;
  }

  return { ai, quick };
})();
