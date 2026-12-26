/* Film Lab — giao diện: danh sách ảnh, các tab công cụ, thu phóng, xuất. Tab Ghép nằm ở collage.js. */
(function () {
  'use strict';
  const FL = window.FL;
  const G = FL.geo;
  const PREVIEW_MAX = 1600;
  const MASK_MAX = 1024;
  const ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];
  const STORE_KEY = 'filmlab.recipes';
  const MIME = { jpg: 'image/jpeg', webp: 'image/webp', png: 'image/png' };
  const ASPECTS = ['1:1', '3:4', '4:3', '4:5', '9:16', '16:9', '9:19'];
  const FULL = () => ({ x: 0, y: 0, w: 1, h: 1 });

  const $ = (id) => document.getElementById(id);
  const el = (tag, props, kids) => {
    const n = document.createElement(tag);
    if (props) for (const [k, v] of Object.entries(props)) {
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    for (const c of kids || []) n.append(c);
    return n;
  };
  const clone = (r) => JSON.parse(JSON.stringify(r));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const TOUCH = matchMedia('(pointer: coarse)').matches;

  /** createImageBitmap, có đường dự phòng cho Safari cũ không hiểu các tuỳ chọn. */
  async function toBitmap(file, opts) {
    try { return await createImageBitmap(file, opts); } catch (e) { /* thử cách dưới */ }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = makeCanvas(opts.resizeWidth || img.naturalWidth, opts.resizeHeight || img.naturalHeight);
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, c.width, c.height);
      c.close = () => {};
      return c;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

  const HSL_PARTS = ['Sắc độ', 'Bão hòa', 'Độ sáng'];
  const LENS = () => ({ amt: 60, mode: 'brush', size: 50, invert: false });
  const SIZES = () => ({ blur: 8, erase: 4, paint: 3, hair: 6, warp: 20 }); // đường kính, % cạnh dài

  const state = {
    images: [],      // {file, name, url, recipe, w, h, geo, strokes, lens, subject, pieces, warp...}
    cur: -1,
    src: null,       // ImageBitmap xem trước của ảnh đang chọn
    guide: null,     // bản nhỏ của src để cọ bám viền và lấy màu
    m: null,         // ma trận nguồn -> nội dung của lần dựng gần nhất
    tab: 'filter',
    tool: null,      // null | 'crop' | 'blur' | 'erase' | 'paint' | 'hair' | 'warp'
    mode: { brush: 'blur', makeup: 'paint' }, // cọ dùng gần nhất của mỗi tab
    sizes: SIZES(),
    brush: { sub: false, show: true, snap: true },
    paint: { kind: 'lip', color: '#c2263f', opacity: 45, soft: 20, blend: 'multiply', snap: true },
    hair: { mode: 'piece', color: '#2b1d17', opacity: 95 },
    hairActive: -1,
    warp: { mode: 'push', amt: 50 },
    pick: null,      // đang chờ chạm vào ảnh để lấy màu
    view: { zoom: 1, px: 0, py: 0 },
    cropDraft: null,
    cropAspect: 'free',
    band: 'red',
    busy: false,
    detecting: false,
    original: false,
    space: false,
    raf: 0,
    saved: [],
    sug: null,
    baseCache: { key: '', canvas: null },
    paintCache: { key: '', n: 0, canvas: null },
    collage: null,   // do collage.js khởi tạo
  };
  const controls = []; // {sync()}
  let engine = null;
  let collage = null;

  /* ---------- Thông báo ---------- */
  let statusTimer = 0, statusBusy = false;
  /** Màn LCD khi rảnh: cho biết ảnh đang dùng công thức nào. */
  function idleStatus() {
    if (statusBusy) return;
    const img = curImg(), s = $('status');
    const p = img && FL.PRESETS.find((x) => x.id === img.recipe.preset);
    s.classList.remove('err');
    s.textContent = !img ? 'Sẵn sàng' : p ? `${p.name}, ${img.recipe.strength}%` : isEdited(img) ? 'Công thức riêng' : 'Ảnh chưa chỉnh';
  }
  function status(msg, isErr, sticky) {
    const s = $('status');
    s.textContent = msg;
    s.classList.toggle('err', !!isErr);
    statusBusy = true;
    clearTimeout(statusTimer);
    s.classList.toggle('show', true);
    if (!sticky) statusTimer = setTimeout(() => { statusBusy = false; s.classList.remove('show'); idleStatus(); }, isErr ? 9000 : 3000);
  }

  const curImg = () => state.images[state.cur] || null;
  const recipe = () => (curImg() ? curImg().recipe : null);

  /* ---------- Dựng ảnh nội dung: bút xóa -> xoay/lật/nắn/crop -> vùng cọ làm mờ ---------- */
  function strokePath(ctx, s, sw, sh) {
    ctx.lineWidth = 2 * s.r * Math.max(sw, sh);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(s.pts[0] * sw, s.pts[1] * sh);
    if (s.pts.length === 2) ctx.lineTo(s.pts[0] * sw + 0.01, s.pts[1] * sh);
    for (let i = 2; i < s.pts.length; i += 2) ctx.lineTo(s.pts[i] * sw, s.pts[i + 1] * sh);
    ctx.stroke();
  }

  /** Ảnh nguồn sau khi lấp các nét bút xóa. Mỗi nét lấp riêng trong ô bao của nó. */
  function eraseBase(img, src, useCache) {
    const strokes = img.strokes.filter((s) => s.tool === 'erase');
    if (!strokes.length) return src;
    const sw = src.width, sh = src.height;
    const key = `${img.url}|${sw}|${img.eraseVer}`;
    if (useCache && state.baseCache.key === key) return state.baseCache.canvas;
    const c = makeCanvas(sw, sh);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0);
    const long = Math.max(sw, sh);
    for (const s of strokes) {
      let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
      for (let i = 0; i < s.pts.length; i += 2) {
        x0 = Math.min(x0, s.pts[i]); x1 = Math.max(x1, s.pts[i]);
        y0 = Math.min(y0, s.pts[i + 1]); y1 = Math.max(y1, s.pts[i + 1]);
      }
      const pad = s.r * long + Math.max(12, long * 0.02);
      const bx = clamp(Math.floor(x0 * sw - pad), 0, sw - 1), by = clamp(Math.floor(y0 * sh - pad), 0, sh - 1);
      const bw = clamp(Math.ceil(x1 * sw + pad), bx + 1, sw) - bx, bh = clamp(Math.ceil(y1 * sh + pad), by + 1, sh) - by;
      const mc = makeCanvas(bw, bh);
      const mctx = mc.getContext('2d', { willReadFrequently: true });
      mctx.translate(-bx, -by);
      mctx.strokeStyle = '#fff';
      strokePath(mctx, s, sw, sh);
      const md = mctx.getImageData(0, 0, bw, bh).data;
      const mask = new Uint8Array(bw * bh);
      for (let i = 0; i < mask.length; i++) mask[i] = md[i * 4 + 3];
      const id = ctx.getImageData(bx, by, bw, bh);
      FL.inpaint(id.data, bw, bh, mask);
      ctx.putImageData(id, bx, by);
    }
    if (useCache) state.baseCache = { key, canvas: c };
    return c;
  }

  /** Màu đã tô, tóc và kéo bóp, theo đúng thứ tự: tô -> dán tóc -> kéo bóp (nên tóc cũng nắn được). */
  function makeupBase(img, base, useCache) {
    const sw = base.width, sh = base.height;
    const list = img.strokes.filter((s) => s.tool === 'paint' || s.tool === 'hair');
    let out = base;
    if (list.length) {
      const key = `${img.url}|${sw}|${img.eraseVer}`;
      let c = useCache ? state.paintCache : null;
      if (!c || c.key !== key || c.n > list.length) {
        c = { key, n: 0, canvas: makeCanvas(sw, sh) };
        c.canvas.getContext('2d').drawImage(base, 0, 0);
        if (useCache) state.paintCache = c;
      }
      const ctx = c.canvas.getContext('2d');
      for (; c.n < list.length; c.n++) { // chỉ vẽ thêm các nét mới
        const s = list[c.n];
        if (s.tool === 'hair') FL.drawHairStroke(ctx, s, sw, sh); else FL.drawPaintStroke(ctx, s, sw, sh, strokePath);
      }
      out = c.canvas;
    }
    if (img.pieces.length) {
      const c = makeCanvas(sw, sh), ctx = c.getContext('2d');
      ctx.drawImage(out, 0, 0);
      for (const p of img.pieces) FL.drawHairPiece(ctx, p, sw, sh);
      out = c;
    }
    return FL.warpActive(img.warp) ? FL.warpCanvas(out, img.warp) : out;
  }

  function buildStage(img, src, opts) {
    const o = opts || {};
    const sw = src.width, sh = src.height;
    const g = o.cropFull ? { ...img.geo, crop: FULL() } : img.geo;
    const base = makeupBase(img, eraseBase(img, src, !!o.cache), !!o.cache);
    const m = G.matrix(sw, sh, g);
    const cs = G.contentSize(sw, sh, g);
    let content = base;
    if (!G.isIdentity(g)) {
      content = makeCanvas(cs.w, cs.h);
      const ctx = content.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
      ctx.drawImage(base, 0, 0);
    }
    let mask = null;
    const sel = img.lens.mode === 'brush' ? selectionOf(img) : null;
    if (sel) { // trắng = mờ, đen = vùng được chọn, giữ nét
      let flat = makeCanvas(sel.width, sel.height);
      const fc = flat.getContext('2d');
      fc.fillStyle = '#fff';
      fc.fillRect(0, 0, flat.width, flat.height);
      fc.drawImage(sel, 0, 0);
      if (FL.warpActive(img.warp)) flat = FL.warpCanvas(flat, img.warp);
      const k = Math.min(1, MASK_MAX / Math.max(cs.w, cs.h));
      mask = makeCanvas(Math.max(1, Math.round(cs.w * k)), Math.max(1, Math.round(cs.h * k)));
      const ctx = mask.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, mask.width, mask.height);
      ctx.setTransform(k * m[0], k * m[1], k * m[2], k * m[3], k * m[4], k * m[5]);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(flat, 0, 0, sw, sh);
    }
    return { content, mask, m };
  }

  const hasSelection = (img) => !!img.subject || img.strokes.some((s) => s.tool === 'blur' && !s.sub);
  function selectionOf(img) {
    if (!hasSelection(img)) return null;
    if (!img.sel) img.sel = FL.composeSelection(img.gw, img.gh, img.subject, img.strokes.filter((s) => s.tool === 'blur'));
    return img.sel;
  }

  let rebuildRaf = 0;
  /** Dựng lại nhiều nhất một lần mỗi khung hình, dùng khi đang kéo. */
  function queueRebuild() {
    if (!rebuildRaf) rebuildRaf = requestAnimationFrame(() => { rebuildRaf = 0; rebuild(); });
  }

  /** Dựng lại ảnh nội dung của ảnh đang chọn rồi vẽ. Gọi khi bố cục hoặc nét cọ đổi. */
  function rebuild() {
    const img = curImg();
    if (!img || !state.src || state.busy || state.tab === 'collage') return;
    try {
      // xem ảnh gốc: bỏ cả nét cọ, make up, tóc và kéo bóp; giữ xoay và crop để so đúng chỗ
      const shown = state.original ? { ...img, strokes: [], pieces: [], warp: null, subject: null, sel: null } : img;
      const st = buildStage(shown, state.src, { cropFull: state.tool === 'crop', cache: !state.original });
      engine.setImage(st.content);
      engine.setMask(st.mask);
      state.m = st.m;
      scheduleRender();
    } catch (e) {
      status(`Không dựng được ảnh: ${e.message}`, true);
    }
  }

  function scheduleRender() {
    if (state.raf || state.busy || state.tab === 'collage') return;
    state.raf = requestAnimationFrame(() => {
      state.raf = 0;
      const img = curImg();
      if (state.busy || !img || !state.src || state.tab === 'collage') return;
      engine.render(img.recipe, {
        original: state.original,
        noFrame: state.tool !== null,
        lens: { ...img.lens, show: state.tool === 'blur' && state.brush.show },
      });
      layoutView();
    });
  }

  function isEdited(img) {
    return Object.values(TAB_PARTS).some((p) => p.used(img));
  }

  /* ---------- Thu phóng và kéo ảnh ---------- */
  function viewCanvas() { return state.tab === 'collage' ? $('collageView') : $('view'); }

  function layoutView() {
    const vp = $('viewport');
    const vw = vp.clientWidth, vh = vp.clientHeight;
    if (!vw || !vh) return;
    const c = viewCanvas();
    const W = c.width || 1, H = c.height || 1;
    const s = Math.min(vw / W, vh / H) * state.view.zoom;
    const w = W * s, h = H * s;
    const limX = Math.max(0, (w - vw) / 2), limY = Math.max(0, (h - vh) / 2);
    state.view.px = clamp(state.view.px, -limX, limX);
    state.view.py = clamp(state.view.py, -limY, limY);
    const wrap = $('wrap');
    wrap.style.left = `${(vw - w) / 2 + state.view.px}px`;
    wrap.style.top = `${(vh - h) / 2 + state.view.py}px`;
    wrap.style.width = `${w}px`;
    wrap.style.height = `${h}px`;
    const p = $('paint');
    const pw = Math.max(1, Math.round(w)), ph = Math.max(1, Math.round(h));
    if (p.width !== pw || p.height !== ph) { p.width = pw; p.height = ph; }
    $('zoomLabel').textContent = `${Math.round(state.view.zoom * 100)}%`;
    updateCropBox();
    if (collage) collage.placeBox();
    placeHairBox();
    updateCursor();
  }

  function zoomBy(factor, cx, cy) {
    const v = state.view;
    const z = clamp(v.zoom * factor, 1, 8);
    const k = z / v.zoom;
    v.px = cx - (cx - v.px) * k;
    v.py = cy - (cy - v.py) * k;
    v.zoom = z;
    layoutView();
  }
  function resetView() { state.view = { zoom: 1, px: 0, py: 0 }; layoutView(); }

  /* ---------- Nạp ảnh ---------- */
  async function addFiles(fileList) {
    const files = Array.from(fileList);
    if (!files.length) return;
    const bad = [];
    const first = state.images.length;
    for (const f of files) {
      if (!ACCEPT.includes(f.type)) { bad.push(f.name); continue; }
      try {
        const bmp = await toBitmap(f, { imageOrientation: 'from-image' });
        const side = Math.min(bmp.width, bmp.height), tc = makeCanvas(168, 168), tx = tc.getContext('2d');
        tx.imageSmoothingQuality = 'high';
        tx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 168, 168);
        state.images.push({
          thumb: tc.toDataURL('image/jpeg', 0.85),
          file: f, name: f.name, url: URL.createObjectURL(f),
          recipe: FL.normalizeRecipe(null), w: bmp.width, h: bmp.height,
          geo: G.defaults(), strokes: [], eraseVer: 0,
          subject: null,             // vùng chủ thể do model nhận diện, theo toạ độ ảnh gốc
          sel: null,                 // vùng chọn đã gộp, dựng lại khi null
          pieces: [],                // mẫu tóc đã dán
          warp: null, warpHist: [],  // lưới kéo bóp và các bước để hoàn tác
          lens: LENS(),
        });
        bmp.close();
      } catch (e) {
        bad.push(f.name);
      }
    }
    renderThumbs();
    if (state.images.length > first) await select(state.cur < 0 ? first : state.cur);
    if (state.tab === 'collage') collage.added(state.images.slice(first));
    if (bad.length) status(`Bỏ qua ${bad.length} file không đọc được: ${bad.slice(0, 3).join(', ')}${bad.length > 3 ? '…' : ''}`, true);
    else status(`Đã nạp ${state.images.length - first} ảnh.`);
  }

  async function decode(img, maxSide) {
    const k = Math.min(1, maxSide / Math.max(img.w, img.h));
    const opts = { imageOrientation: 'from-image' };
    if (k < 1) {
      opts.resizeWidth = Math.max(1, Math.round(img.w * k));
      opts.resizeHeight = Math.max(1, Math.round(img.h * k));
      opts.resizeQuality = 'high';
    }
    return toBitmap(img.file, opts);
  }

  function computeSuggest() {
    state.sug = null;
    if (!state.src) return;
    const k = 96 / Math.max(state.src.width, state.src.height);
    const c = makeCanvas(Math.max(1, Math.round(state.src.width * k)), Math.max(1, Math.round(state.src.height * k)));
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(state.src, 0, 0, c.width, c.height);
    state.sug = FL.suggest(FL.analyze(ctx.getImageData(0, 0, c.width, c.height).data));
  }

  let selectToken = 0;
  async function select(i) {
    const token = ++selectToken;
    if (state.tool === 'crop') exitCrop(false);
    setOriginal(false);
    state.cur = i;
    const img = curImg();
    document.body.classList.toggle('has-image', !!img);
    markThumbs();
    if (!img) { state.sug = null; $('imgInfo').textContent = ''; syncAll(); return; }
    $('imgInfo').textContent = `${img.name} · ${img.w}×${img.h}`;
    try {
      const bmp = await decode(img, Math.min(PREVIEW_MAX, engine.maxSize));
      if (token !== selectToken) { bmp.close(); return; }
      if (state.src) state.src.close();
      state.src = bmp;
      state.src = bmp;
      state.baseCache = { key: '', canvas: null };
      state.paintCache = { key: '', n: 0, canvas: null };
      const k = Math.min(1, MASK_MAX / Math.max(bmp.width, bmp.height));
      state.guide = makeCanvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
      const gx = state.guide.getContext('2d', { willReadFrequently: true });
      gx.imageSmoothingQuality = 'high';
      gx.drawImage(bmp, 0, 0, state.guide.width, state.guide.height);
      img.gw = state.guide.width; img.gh = state.guide.height;
      state.hairActive = -1;
      state.pick = null;
      computeSuggest();
      syncAll();
      state.view = { zoom: 1, px: 0, py: 0 };
      rebuild();
      drawFilterThumbs();
    } catch (e) {
      status(`Không mở được ${img.name}: ${e.message}`, true);
    }
  }

  function removeImage(i) {
    if (state.busy) return;
    const [gone] = state.images.splice(i, 1);
    URL.revokeObjectURL(gone.url);
    collage.forget(gone);
    renderThumbs();
    if (!state.images.length) {
      if (state.src) { state.src.close(); state.src = null; }
      select(-1);
    } else if (i === state.cur) select(Math.min(i, state.images.length - 1));
    else { if (i < state.cur) state.cur--; markThumbs(); }
    if (state.tab === 'collage') collage.changed(true);
  }

  function onThumb(i) {
    if (state.tab !== 'collage') { select(i); return; }
    collage.toggle(state.images[i]);
  }

  function renderThumbs() {
    const box = $('thumbs');
    box.replaceChildren();
    state.images.forEach((img, i) => {
      box.append(el('div', { class: 'thumb', role: 'button', tabindex: '0', title: img.name,
        onclick: () => onThumb(i),
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onThumb(i); } } }, [
        el('img', { src: img.thumb, alt: img.name, draggable: 'false' }),
        el('button', { class: 'rm', title: 'Bỏ ảnh này', 'aria-label': `Bỏ ${img.name}`, text: '×',
          onclick: (e) => { e.stopPropagation(); removeImage(i); } }),
      ]));
    });
    $('count').textContent = `${state.images.length} ảnh`;
    $('count').classList.toggle('many', state.images.length > 1);
    markThumbs();
  }

  const marks = []; // cập nhật dấu "đã chỉnh" và các nút xoá riêng
  function syncParts() {
    for (const f of marks) f();
    const img = curImg();
    for (const b of document.querySelectorAll('.tab')) b.classList.toggle('used', !!img && !!TAB_PARTS[b.dataset.tab] && TAB_PARTS[b.dataset.tab].used(img));
  }
  function markThumbs() {
    idleStatus();
    syncParts();
    const inCollage = state.tab === 'collage';
    [...$('thumbs').children].forEach((t, i) => {
      const img = state.images[i];
      t.classList.toggle('sel', inCollage ? state.collage.sel.includes(img) : i === state.cur);
      t.querySelectorAll('.dot, .order').forEach((n) => n.remove());
      if (inCollage) {
        const at = state.collage.sel.indexOf(img);
        if (at >= 0) t.append(el('span', { class: 'order', text: String(at + 1) }));
      } else if (isEdited(img)) t.append(el('span', { class: 'dot', title: 'Đã chỉnh' }));
    });
  }

  /* ---------- Thành phần bảng chỉnh ---------- */
  function onChange() {
    setOriginal(false);
    markThumbs();
    scheduleRender();
  }

  /** Thanh trượt + ô số. o.target() trả về object đang chỉnh (mặc định recipe ảnh đang chọn). */
  function sliderRow(label, range, def, get, set, o) {
    const opt = o || {};
    const target = opt.target || recipe;
    const after = opt.after || onChange;
    const lab = el('label', { text: label, title: 'Nhấp đúp để về mặc định' });
    const rng = el('input', { type: 'range', min: range[0], max: range[1], step: 1, 'aria-label': label });
    if (opt.kind === 'hue') rng.classList.add('hue');
    const num = el('input', { type: 'number', min: range[0], max: range[1], step: 1, 'aria-label': label + ' (số)' });
    const sync = () => {
      const t = target();
      const v = t ? get(t) : def();
      rng.value = v;
      num.value = v;
      rng.disabled = num.disabled = !t;
      lab.classList.toggle('changed', !!t && v !== def());
    };
    const write = (raw) => {
      const t = target();
      if (!t) return;
      let v = Math.round(parseFloat(raw));
      if (!Number.isFinite(v)) v = def();
      set(t, clamp(v, range[0], range[1]));
      sync();
      after();
    };
    rng.addEventListener('input', () => write(rng.value));
    num.addEventListener('change', () => write(num.value));
    lab.addEventListener('dblclick', () => write(def()));
    const c = { node: el('div', { class: 'row' }, [lab, rng, num]), sync };
    controls.push(c);
    return c.node;
  }

  function selectRow(label, options, get, set, o) {
    const opt = o || {};
    const target = opt.target || recipe;
    const after = opt.after || onChange;
    const sel = el('select', { 'aria-label': label });
    for (const [v, t] of Object.entries(options)) sel.append(el('option', { value: v, text: t }));
    controls.push({ sync: () => { const t = target(); if (t) sel.value = get(t); sel.disabled = !t; } });
    sel.addEventListener('change', () => { const t = target(); if (t) { set(t, sel.value); after(); } });
    return el('div', { class: 'row' }, [el('label', { text: label }), sel]);
  }

  function colorRow(label, get, set, o) {
    const opt = o || {};
    const target = opt.target || recipe;
    const after = opt.after || onChange;
    const inp = el('input', { type: 'color', 'aria-label': label });
    const apply = (v) => { const t = target(); if (t) { set(t, v); inp.value = v; after(); } };
    inp.addEventListener('input', () => apply(inp.value));
    const sw = ['#ffffff', '#f3ead9', '#d9d2c5', '#1a1a1a', '#000000'].map((c) =>
      el('button', { class: 'swatch', style: `--c:${c}`, title: c, 'aria-label': `Màu ${c}`, onclick: () => apply(c) }));
    controls.push({ sync: () => { const t = target(); if (t) inp.value = get(t); inp.disabled = !t; } });
    return el('div', { class: 'row' }, [el('label', { text: label }), el('div', { class: 'swatches' }, [inp, ...sw])]);
  }

  function checkRow(label, get, set, after) {
    const box = el('input', { type: 'checkbox' });
    box.addEventListener('change', () => { set(box.checked); after(); });
    controls.push({ sync: () => { box.checked = !!get(); } });
    return el('label', { class: 'check' }, [box, label]);
  }

  function button(text, onclick, cls) {
    return el('button', { class: 'btn ' + (cls || ''), text, onclick });
  }

  function section(title, open, kids) {
    const d = el('details', null, [el('summary', { text: title }), el('div', { class: 'body' }, kids)]);
    d.open = !!open;
    return d;
  }
  const hint = (text) => el('p', { class: 'hint', 'data-help': '', text }); // chỉ hiện khi bật Hướng dẫn
  const note = (text) => el('p', { class: 'hint lead', text });

  /* ---------- Khung chung của các tab: tiêu đề + nút xoá riêng ---------- */
  /** Mỗi tab là một phần độc lập: used = có đang dùng không, clear = đưa riêng phần đó về gốc. */
  const TAB_PARTS = {
    filter: { used: (i) => i.recipe.preset !== 'none', clear: (i) => FL.resetKeys(i.recipe, FL.PARTS.filter) },
    adjust: { used: (i) => FL.keysChanged(i.recipe, FL.PARTS.adjust), clear: (i) => FL.resetKeys(i.recipe, FL.PARTS.adjust) },
    texture: { used: (i) => TEXTURE_ON(i.recipe), clear: (i) => FL.resetKeys(i.recipe, FL.PARTS.texture) },
    brush: { used: (i) => TAB_MODES.brush.some((t) => toolUsed(i, t)), clear: () => TAB_MODES.brush.forEach(clearTool) },
    makeup: { used: (i) => TAB_MODES.makeup.some((t) => toolUsed(i, t)), clear: () => TAB_MODES.makeup.forEach(clearTool) },
    layout: { used: (i) => !G.isIdentity(i.geo) || FL.keysChanged(i.recipe, FL.FRAME_KEYS),
      clear: (i) => { exitCrop(false); i.geo = G.defaults(); FL.resetKeys(i.recipe, FL.FRAME_KEYS); } },
  };
  const TEXTURE_ON = (r) => r.grainAmt > 0 || r.texType !== 'none' || r.halAmt > 0 || r.vignette > 0 || r.dust > 0;

  function panelHead(panel, tab, title, clearText) {
    const b = button(clearText, () => {
      const img = curImg();
      if (!img) return;
      TAB_PARTS[tab].clear(img);
      syncAll();
      geoChanged();
    }, 'small clear');
    marks.push(() => { b.disabled = !curImg() || !TAB_PARTS[tab].used(curImg()); });
    b.title = `Đưa phần ${title} về gốc, các phần khác giữ nguyên`;
    panel.append(el('div', { class: 'panelHead' }, [el('h2', { text: title }), b]));
  }

  /** Các mục trong một tab. Máy tính: xếp dọc, thấy hết. Điện thoại: dải nút ngang, mỗi lần mở một mục.
      page: {title, nodes, changed(img), reset(img), value(img) + max | face} */
  function buildPages(panel, pages, action) {
    const strip = el('div', { class: 'strip', role: 'group', 'aria-label': 'Chọn mục' });
    const items = [];
    const show = (k) => items.forEach((it, i) => { it.page.classList.toggle('on', i === k); it.btn.setAttribute('aria-pressed', i === k ? 'true' : 'false'); });
    if (action) {
      const run = [el('button', { class: 'btn wide action', text: action.text, onclick: action.run }),
        el('button', { class: 'dial', onclick: action.run }, [el('i', { text: '✦' }), el('span', { text: action.short })])];
      marks.push(() => run.forEach((b) => { b.disabled = !action.ready(); }));
      panel.append(run[0]);
      strip.append(run[1]);
    }
    pages.forEach((p, k) => {
      const face = el('i', { text: p.face || '0' });
      const btn = el('button', { class: 'dial ' + (p.cls || ''), onclick: () => show(k) }, [face, el('span', { text: p.title })]);
      const back = el('button', { class: 'back', text: 'Về gốc', 'aria-label': `Đưa ${p.title} về gốc`, onclick: () => { const i = curImg(); if (i) { p.reset(i); syncAll(); } } });
      marks.push(() => {
        const img = curImg(), on = !!img && p.changed(img);
        back.style.visibility = on ? 'visible' : 'hidden';
        btn.classList.toggle('changed', on);
        if (!p.value) return;
        const v = img ? p.value(img) : 0;
        face.textContent = String(v);
        face.style.setProperty('--p', `${Math.abs(v) / (p.max || 100) * 360}deg`);
      });
      const page = el('section', { class: 'page' }, [el('div', { class: 'pageHead' }, [el('h3', { text: p.title }), back]), ...p.nodes]);
      items.push({ page, btn });
      strip.append(btn);
      panel.append(page);
    });
    panel.append(strip);
    show(0);
  }

  const param = (key, label, kind) => sliderRow(label, FL.RANGES[key], () => FL.DEFAULT_RECIPE[key], (r) => r[key], (r, v) => { r[key] = v; }, { kind });
  /** Mục gắn với một nhóm trường của công thức. */
  const recipePage = (title, keys, nodes, main, more) => ({ title, nodes,
    changed: (i) => FL.keysChanged(i.recipe, keys),
    reset: (i) => { FL.resetKeys(i.recipe, keys); onChange(); },
    ...(main ? { value: (i) => i.recipe[main] } : {}), ...(more || {}) });

  /* ---------- Tab Filter ---------- */
  const THUMB = 132;
  const filterTiles = []; // {id, canvas, btn}
  let thumbEngine = null, thumbFor = null, thumbTimer = 0;
  /** Ảnh thu nhỏ của chính ảnh đang mở, qua từng filter. Vẽ bằng engine riêng, chia nhỏ để không giật. */
  function drawFilterThumbs() {
    if (!state.src || state.tab !== 'filter' || thumbFor === state.src) return;
    clearTimeout(thumbTimer);
    const src = state.src, side = Math.min(src.width, src.height), c = makeCanvas(THUMB, THUMB), ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, (src.width - side) / 2, (src.height - side) / 2, side, side, 0, 0, THUMB, THUMB);
    try {
      if (!thumbEngine) thumbEngine = new FL.Engine(makeCanvas(1, 1));
      thumbEngine.setImage(c);
    } catch (e) { return; } // thiếu bộ nhớ GPU: vẫn dùng được filter, chỉ không có ảnh mẫu
    thumbFor = src;
    const queue = filterTiles.slice();
    const step = () => {
      if (thumbFor !== src) return;
      for (const t of queue.splice(0, 6)) {
        thumbEngine.render(FL.normalizeRecipe({ v: 2, preset: t.id }), {});
        t.canvas.getContext('2d').drawImage(thumbEngine.canvas, 0, 0);
      }
      if (queue.length) thumbTimer = setTimeout(step, 0);
    };
    step();
  }
  function filterTile(id, name) {
    const canvas = makeCanvas(THUMB, THUMB);
    const btn = el('button', { class: 'tile', title: name, onclick: () => applyPreset(t.id) }, [canvas, el('span', { text: name })]);
    const t = { id, canvas, btn }; // id của ô gợi ý đổi theo ảnh, nên lúc bấm phải đọc t.id
    filterTiles.push(t);
    return t;
  }

  function buildFilterTab() {
    const panel = $('panel-filter');
    panelHead(panel, 'filter', 'Filter', 'Bỏ filter');
    const chips = el('div', { class: 'catChips' }), strip = el('div', { class: 'filters' });
    const jump = (node, b) => {
      panel.classList.remove('show-mine');
      for (const c of chips.children) c.setAttribute('aria-pressed', c === b ? 'true' : 'false');
      strip.scrollTo({ left: node.offsetLeft - strip.offsetLeft - 12, behavior: 'smooth' });
    };
    const group = (name, tiles) => {
      const g = el('div', { class: 'fgroup' }, [el('div', { class: 'catTitle', text: name }), ...tiles.map((t) => t.btn)]);
      const b = el('button', { class: 'chip', text: name, onclick: () => jump(g, b) });
      chips.append(b);
      strip.append(g);
      return g;
    };
    const none = filterTile('none', 'Ảnh gốc'), picks = [0, 1, 2, 3].map(() => filterTile('none', ''));
    group('Hợp ảnh này', [none, ...picks]);
    controls.push({ sync: () => {
      const s = state.sug;
      picks.forEach((t, i) => {
        const p = curImg() && s && s.picks[i] ? FL.presetById(s.picks[i].id) : null;
        t.btn.style.display = p ? '' : 'none';
        if (!p) return;
        if (t.id !== p.id) t.canvas.getContext('2d').clearRect(0, 0, THUMB, THUMB);
        t.id = p.id;
        t.btn.title = s.picks[i].why;
        t.btn.lastChild.textContent = p.name;
      });
    } });
    for (const cat of FL.PRESET_CATS) group(cat.name, FL.PRESETS.filter((p) => p.cat === cat.id).map((p) => filterTile(p.id, p.name)));
    const mineChip = el('button', { class: 'chip', text: 'Của tôi', onclick: () => {
      for (const c of chips.children) c.setAttribute('aria-pressed', c === mineChip ? 'true' : 'false');
      panel.classList.add('show-mine');
    } });
    chips.append(mineChip);
    controls.push({ sync: () => {
      const r = recipe();
      for (const t of filterTiles) { t.btn.setAttribute('aria-pressed', r && r.preset === t.id ? 'true' : 'false'); t.btn.disabled = !r; }
    } });
    const strength = sliderRow('Cường độ', FL.RANGES.strength, () => 100, (r) => r.strength, (r, v) => { r.strength = v; },
      { target: () => (recipe() && recipe().preset !== 'none' ? recipe() : null) });
    strength.classList.add('strength');
    panel.append(chips, strength, strip, buildMine(), hint('Filter chỉ đổi màu, không đụng phần Chỉnh và Chất liệu.'));
  }

  function applyPreset(id) {
    const r = recipe();
    if (!r) return;
    if (id === 'none') FL.resetKeys(r, FL.PARTS.filter);
    else r.preset = id;
    syncAll();
    onChange();
  }

  /* ---------- Tab Chỉnh ---------- */
  function buildAdjustTab() {
    const panel = $('panel-adjust');
    panelHead(panel, 'adjust', 'Chỉnh thông số', 'Xoá phần chỉnh');
    const one = (key, label) => recipePage(label, [key], [param(key, label)], key);
    const split = ['splitShadowHue', 'splitShadowAmt', 'splitHighHue', 'splitHighAmt'];
    buildPages(panel, [
      one('exposure', 'Phơi sáng'), one('contrast', 'Tương phản'), one('highlights', 'Vùng sáng'), one('shadows', 'Vùng tối'), one('fade', 'Phai màu'),
      one('temp', 'Nhiệt độ'), one('tint', 'Tông màu'), one('saturation', 'Bão hòa'), one('vibrance', 'Độ rực'),
      recipePage('Từng màu', ['hsl'], buildHsl(), null, { cls: 'hsl', face: ' ' }),
      recipePage('Tách tông', split, [param('splitShadowHue', 'Màu vùng tối', 'hue'), param('splitShadowAmt', 'Lượng vùng tối'),
        param('splitHighHue', 'Màu vùng sáng', 'hue'), param('splitHighAmt', 'Lượng vùng sáng')], null, { cls: 'split', face: ' ' }),
    ], { text: 'Tự chỉnh sáng và màu', short: 'Tự động', ready: () => !!recipe() && !!state.sug, run: () => {
      if (!state.sug.auto) { status('Ảnh đã cân bằng, không cần chỉnh.'); return; }
      Object.assign(recipe(), state.sug.auto);
      syncAll(); onChange();
      status(state.sug.desc);
    } });
    panel.classList.add('singles');
  }

  /* ---------- Tab Chất liệu ---------- */
  function buildTextureTab() {
    const panel = $('panel-texture');
    panelHead(panel, 'texture', 'Chất liệu', 'Xoá chất liệu');
    const texRows = [param('texAmt', 'Độ mạnh'), param('texScale', 'Tỉ lệ'),
      selectRow('Hòa trộn', { overlay: 'Rõ (Overlay)', softlight: 'Dịu (Soft light)', multiply: 'Sẫm (Multiply)' }, (r) => r.texBlend, (r, v) => { r.texBlend = v; })];
    controls.push({ sync: () => { const on = recipe() && recipe().texType !== 'none'; texRows.forEach((n) => { n.style.display = on ? '' : 'none'; }); } });
    buildPages(panel, [
      recipePage('Hạt film', ['grainAmt', 'grainSize', 'grainRough'], [param('grainAmt', 'Lượng hạt'), param('grainSize', 'Kích cỡ'), param('grainRough', 'Độ thô')], 'grainAmt'),
      recipePage('Vải, giấy', ['texType', 'texAmt', 'texScale', 'texBlend'], [
        seg('Kiểu bề mặt', { none: 'Không', linen: 'Vải sờn', canvas: 'Canvas', paper: 'Giấy' }, () => (recipe() || FL.DEFAULT_RECIPE).texType, (v) => { recipe().texType = v; onChange(); }),
        ...texRows], null, { value: (i) => (i.recipe.texType === 'none' ? 0 : i.recipe.texAmt) }),
      recipePage('Quầng sáng', ['halAmt', 'halThreshold', 'halSpread'], [param('halAmt', 'Độ mạnh'), param('halThreshold', 'Ngưỡng'), param('halSpread', 'Độ lan')], 'halAmt'),
      recipePage('Tối góc', ['vignette'], [param('vignette', 'Độ tối')], 'vignette'),
      recipePage('Bụi xước', ['dust'], [param('dust', 'Lượng bụi')], 'dust'),
    ], { text: 'Dùng hạt và quầng hợp filter đang chọn', short: 'Theo filter', ready: () => !!recipe() && recipe().preset !== 'none', run: () => {
      const p = FL.presetById(recipe().preset);
      Object.assign(recipe(), FL.presetTexture(p));
      syncAll(); onChange();
      status(`Đã thêm chất liệu của ${p.name}.`);
    } });
  }

  function buildHsl() {
    const bands = el('div', { class: 'bands' });
    const btns = new Map();
    for (const b of FL.HSL_BANDS) {
      const btn = el('button', { class: 'band', title: b.label, 'aria-label': b.label,
        style: `--c:hsl(${b.hue} 75% 52%)`, onclick: () => { state.band = b.key; syncAll(); } });
      btns.set(b.key, btn);
      bands.append(btn);
    }
    controls.push({ sync: () => {
      const r = recipe();
      for (const [k, btn] of btns) {
        btn.classList.toggle('on', k === state.band);
        btn.classList.toggle('changed', !!r && r.hsl[k].some((v) => v !== 0));
      }
    } });
    return [bands, ...HSL_PARTS.map((label, j) => sliderRow(label, [-100, 100], () => 0,
      (r) => r.hsl[state.band][j], (r, v) => { r.hsl[state.band][j] = v; }))];
  }

  /* ---------- Công thức của tôi ---------- */
  function loadSaved() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
      state.saved = (Array.isArray(raw) ? raw : []).filter((x) => x && typeof x.name === 'string')
        .map((x) => ({ name: x.name, recipe: FL.normalizeRecipe(x.recipe) }));
    } catch (e) { state.saved = []; }
  }
  function storeSaved() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state.saved)); }
    catch (e) { status('Trình duyệt không cho lưu công thức. Hãy dùng "Xuất JSON" để giữ.', true); }
  }

  let mineList = null;
  function buildMine() {
    const name = el('input', { type: 'text', placeholder: 'Tên công thức', maxlength: '40', 'aria-label': 'Tên công thức' });
    const save = button('Lưu', () => {
      const r = recipe();
      const n = name.value.trim();
      if (!r) return status('Chưa có ảnh nào để lấy công thức.', true);
      if (!n) return status('Hãy đặt tên cho công thức.', true);
      const item = { name: n, recipe: clone(r) };
      const i = state.saved.findIndex((x) => x.name === n);
      if (i >= 0) state.saved[i] = item; else state.saved.push(item);
      storeSaved(); renderMine(); name.value = '';
      status(i >= 0 ? `Đã cập nhật "${n}".` : `Đã lưu "${n}".`);
    }, 'small');
    mineList = el('div');
    const importInput = el('input', { type: 'file', accept: '.json,application/json', hidden: '' });
    importInput.addEventListener('change', async () => {
      const f = importInput.files[0];
      importInput.value = '';
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        const list = Array.isArray(data) ? data : (data && data.recipe ? [data] : null);
        if (!list) throw new Error('sai định dạng');
        let n = 0;
        for (const x of list) {
          if (!x || typeof x.name !== 'string' || !x.name.trim()) continue;
          const item = { name: x.name.trim().slice(0, 40), recipe: FL.normalizeRecipe(x.recipe) };
          const i = state.saved.findIndex((s) => s.name === item.name);
          if (i >= 0) state.saved[i] = item; else state.saved.push(item);
          n++;
        }
        if (!n) throw new Error('không có công thức nào');
        storeSaved(); renderMine();
        status(`Đã nhập ${n} công thức.`);
      } catch (e) {
        status(`Không nhập được ${f.name}: ${e.message}.`, true);
      }
    });
    const tools = el('div', { class: 'saveRow' }, [
      button('Xuất JSON', () => {
        if (!state.saved.length) return status('Chưa có công thức nào để xuất.', true);
        download(new Blob([JSON.stringify(state.saved, null, 2)], { type: 'application/json' }), 'filmlab_cong_thuc.json');
      }, 'small'),
      button('Nhập JSON', () => importInput.click(), 'small'),
      importInput,
    ]);
    renderMine();
    const box = section('Công thức của tôi', true, [
      el('div', { class: 'saveRow' }, [name, save]), mineList, tools,
      hint('Lưu cả filter, chỉnh và chất liệu. Công thức nằm trong trình duyệt này; Xuất JSON để giữ lâu dài hoặc chuyển máy.'),
    ]);
    box.classList.add('mineBox');
    return box;
  }

  function renderMine() {
    mineList.replaceChildren();
    if (!state.saved.length) { mineList.append(note('Chưa có công thức nào.')); return; }
    state.saved.forEach((s, i) => {
      mineList.append(el('div', { class: 'mine' }, [
        el('span', { class: 'name', text: s.name, title: s.name }),
        button('Áp', () => {
          const img = curImg();
          if (!img) return;
          img.recipe = clone(s.recipe);
          syncAll(); onChange();
        }, 'small'),
        el('button', { class: 'btn small', text: 'Xoá', 'aria-label': `Xoá ${s.name}`, onclick: () => {
          state.saved.splice(i, 1); storeSaved(); renderMine();
        } }),
      ]));
    });
  }

  /* ---------- Tab Bố cục: xoay, lật, nắn, crop, khung ---------- */
  const geoOf = () => (curImg() ? curImg().geo : null);
  const geoChanged = () => { markThumbs(); rebuild(); };

  function frameDims() {
    const f = G.frame(state.src.width, state.src.height, curImg().geo);
    return [f.w0, f.h0];
  }
  function cropAspectValue() {
    if (state.cropAspect === 'free') return 0;
    const [w0, h0] = frameDims();
    return state.cropAspect === 'orig' ? w0 / h0 : G.parseAspect(state.cropAspect);
  }

  function enterCrop() {
    const img = curImg();
    if (!img || !state.src || state.busy) return;
    state.tool = 'crop';
    state.cropDraft = { ...img.geo.crop };
    document.body.classList.add('mode-crop');
    state.view = { zoom: 1, px: 0, py: 0 };
    syncAll();
    rebuild();
  }
  function exitCrop(apply) {
    if (state.tool !== 'crop') return;
    const img = curImg();
    if (apply && img && state.cropDraft) img.geo.crop = { ...state.cropDraft };
    state.tool = null;
    state.cropDraft = null;
    document.body.classList.remove('mode-crop');
    state.view = { zoom: 1, px: 0, py: 0 };
    syncAll();
    markThumbs();
    rebuild();
  }
  function updateCropBox() {
    const d = state.cropDraft;
    if (!d) return;
    const b = $('cropBox').style;
    b.left = `${d.x * 100}%`; b.top = `${d.y * 100}%`;
    b.width = `${d.w * 100}%`; b.height = `${d.h * 100}%`;
  }
  function rotate(dir) {
    const g = geoOf();
    if (!g) return;
    g.rot = (g.rot + dir + 4) % 4;
    g.crop = FULL(); // ô crop gắn với khung sau khi xoay nên phải đặt lại
    if (state.tool === 'crop') { state.cropDraft = G.maxCrop(...frameDims(), cropAspectValue()); }
    state.view = { zoom: 1, px: 0, py: 0 };
    geoChanged();
  }
  function flip(axis) {
    const g = geoOf();
    if (!g) return;
    const mirror = (c) => { if (axis === 'H') c.x = 1 - c.x - c.w; else c.y = 1 - c.y - c.h; };
    if (axis === 'H') g.flipH = !g.flipH; else g.flipV = !g.flipV;
    mirror(g.crop);
    if (state.cropDraft) mirror(state.cropDraft);
    geoChanged();
  }

  function buildLayoutTab() {
    const panel = $('panel-layout');
    const D = FL.DEFAULT_RECIPE;
    panelHead(panel, 'layout', 'Bố cục', 'Xoá bố cục');

    const cropStart = button('Bắt đầu cắt', enterCrop, 'wide');
    const cropTools = el('div', null, [
      selectRow('Tỉ lệ cắt', Object.assign({ free: 'Tự do', orig: 'Theo ảnh gốc' }, Object.fromEntries(ASPECTS.map((a) => [a, a]))),
        () => state.cropAspect, (t, v) => { state.cropAspect = v; },
        { target: () => (state.tool === 'crop' ? state : null), after: () => {
          const a = cropAspectValue();
          if (a) state.cropDraft = G.maxCrop(...frameDims(), a);
          updateCropBox();
        } }),
      el('div', { class: 'btnRow' }, [button('Áp dụng', () => exitCrop(true), 'primary'), button('Huỷ', () => exitCrop(false))]),
      hint('Kéo góc để đổi kích thước, kéo bên trong để dời ô cắt.'),
    ]);
    const rotBtns = [button('↺ Trái', () => rotate(-1)), button('↻ Phải', () => rotate(1)),
      button('⇋ Ngang', () => flip('H')), button('⇅ Dọc', () => flip('V'))];
    controls.push({ sync: () => {
      const on = state.tool === 'crop';
      cropStart.style.display = on ? 'none' : '';
      cropTools.style.display = on ? '' : 'none';
      cropStart.disabled = !curImg();
      rotBtns.forEach((b) => { b.disabled = !curImg(); });
    } });
    const done = () => { syncAll(); geoChanged(); };
    const cropped = (g) => g.crop.w < 1 || g.crop.h < 1;
    const frame = (i) => FL.keysChanged(i.recipe, FL.FRAME_KEYS);

    buildPages(panel, [
      { title: 'Cắt', face: '✂', nodes: [cropStart, cropTools], changed: (i) => cropped(i.geo), reset: (i) => { exitCrop(false); i.geo.crop = FULL(); done(); } },
      { title: 'Xoay, lật', face: '↻', nodes: [el('div', { class: 'btnRow four' }, rotBtns)], changed: (i) => i.geo.rot !== 0 || i.geo.flipH || i.geo.flipV,
        reset: (i) => { exitCrop(false); Object.assign(i.geo, { rot: 0, flipH: false, flipV: false, crop: FULL() }); done(); } },
      { title: 'Nắn thẳng', value: (i) => i.geo.angle, max: 45, nodes: [
        sliderRow('Góc', [-45, 45], () => 0, (g) => g.angle, (g, v) => { g.angle = v; }, { target: geoOf, after: geoChanged })],
        changed: (i) => i.geo.angle !== 0, reset: (i) => { i.geo.angle = 0; done(); } },
      { title: 'Khung, nền', face: '▣', nodes: [
        selectRow('Khung', Object.assign({ none: 'Không (giữ tỉ lệ ảnh)' }, Object.fromEntries(ASPECTS.map((a) => [a, a]))),
          (r) => r.frameAspect, (r, v) => { r.frameAspect = v; }),
        selectRow('Nền', { blur: 'Mờ từ chính ảnh', color: 'Một màu', gradient: 'Dải màu lấy từ ảnh' },
          (r) => r.frameFill, (r, v) => { r.frameFill = v; }),
        colorRow('Màu nền', (r) => r.frameColor, (r, v) => { r.frameColor = v; r.frameFill = 'color'; syncAll(); }),
        sliderRow('Lề', FL.RANGES.framePad, () => D.framePad, (r) => r.framePad, (r, v) => { r.framePad = v; }),
        hint('Ảnh không đúng tỉ lệ khung sẽ nằm trọn trong khung, phần thừa được lấp bằng nền.')],
        changed: frame, reset: (i) => { FL.resetKeys(i.recipe, FL.FRAME_KEYS); done(); } },
    ]);
  }

  /* ---------- Tab có nhiều cọ: Cọ (nền mờ, xoá vật) và Make up (tô màu, tóc, kéo bóp) ---------- */
  function setMode(tab, id) {
    state.mode[tab] = id;
    state.tool = id;
    state.pick = null;
    state.hairActive = -1;
    syncAll();
    scheduleRender();
    placeHairBox();
    updateCursor();
  }
  function undoTool(tool) {
    const img = curImg();
    if (!img) return;
    if (tool === 'warp') { if (img.warpHist.length) img.warp.d = img.warpHist.pop(); }
    else {
      for (let i = img.strokes.length - 1; i >= 0; i--) if (img.strokes[i].tool === tool) { img.strokes.splice(i, 1); break; }
      touchStrokes(img);
    }
    syncAll();
    geoChanged();
  }
  function touchStrokes(img) { img.eraseVer++; img.sel = null; }
  function clearTool(tool) {
    const img = curImg();
    if (!img) return;
    img.strokes = img.strokes.filter((s) => s.tool !== tool);
    if (tool === 'blur') { img.subject = null; img.lens = LENS(); }
    if (tool === 'hair') { img.pieces = []; state.hairActive = -1; }
    if (tool === 'warp') { img.warp = null; img.warpHist = []; }
    touchStrokes(img);
  }
  const toolUsed = (img, tool) => img.strokes.some((s) => s.tool === tool)
    || (tool === 'blur' && (!!img.subject || img.lens.mode === 'center'))
    || (tool === 'hair' && img.pieces.length > 0)
    || (tool === 'warp' && FL.warpActive(img.warp));
  const lensOf = () => (curImg() ? curImg().lens : null);

  /** Tìm chủ thể của ảnh đang chọn rồi làm mờ phần còn lại. */
  async function detectSubject() {
    const img = curImg();
    if (!img || !state.src || state.busy || state.detecting) return;
    if (!FL.detect.available()) {
      status('Hãy mở app bằng Mo_Film_Lab.bat để dùng nhận diện.', true);
      return;
    }
    state.detecting = true;
    syncAll();
    const local = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
    status(local || state.detected ? 'Đang nhận diện chủ thể…' : 'Đang tải model (59 MB, chỉ lần đầu)…', false, true);
    try {
      const found = await FL.detect.run(state.src);
      if (!found) { status('Không thấy chủ thể rõ ràng trong ảnh này. Hãy chọn bằng cọ.', true); return; }
      state.detected = true;
      img.subject = found;
      img.sel = null;
      img.lens.mode = 'brush';
      img.lens.invert = false;
      state.brush.show = false;
      if (img === curImg()) rebuild();
      markThumbs();
      status('Đã nhận diện. Tô Thêm hoặc Bớt để sửa viền.');
    } catch (e) {
      status(`Không nhận diện được: ${e.message}`, true);
    } finally {
      state.detecting = false;
      syncAll();
    }
  }

  /** Hàng nút chọn một trong nhiều. */
  function seg(label, options, get, set, cls) {
    const btns = Object.entries(options).map(([id, text]) => {
      const b = el('button', { text, onclick: () => { set(id); syncAll(); } });
      return [id, b];
    });
    controls.push({ sync: () => { const v = get(); for (const [id, b] of btns) { b.setAttribute('aria-pressed', id === v ? 'true' : 'false'); b.disabled = !curImg(); } } });
    return el('div', { class: 'seg ' + (cls || ''), role: 'group', 'aria-label': label }, btns.map(([, b]) => b));
  }
  const sizeRow = (tool) => sliderRow('Cỡ cọ', [1, 40], () => SIZES()[tool], (s) => s[tool], (s, v) => { s[tool] = v; }, { target: () => (curImg() ? state.sizes : null), after: updateCursor });

  const pair = (a, b) => el('div', { class: 'pair' }, [a, b]);

  /** Bảng màu theo ngữ cảnh + chọn màu tự do + lấy màu từ ảnh. */
  function paletteRow(colors, get, set) {
    const inp = el('input', { type: 'color', 'aria-label': 'Chọn màu khác' });
    inp.addEventListener('input', () => set(inp.value));
    const box = el('div', { class: 'swatches' });
    const pick = el('button', { class: 'btn small', text: 'Lấy từ ảnh', title: 'Bấm rồi chạm vào chỗ có màu cần lấy', onclick: () => {
      state.pick = state.pick ? null : set;
      if (state.pick) status('Chạm vào ảnh để lấy màu.', false);
      syncAll(); updateCursor();
    } });
    let shown = '';
    controls.push({ sync: () => {
      const list = colors(), cur = get();
      if (shown !== list.join()) {
        shown = list.join();
        box.replaceChildren(...list.map((c) => el('button', { class: 'swatch', style: `--c:${c}`, 'data-c': c, 'aria-label': `Màu ${c}`, onclick: () => { set(c); syncAll(); } })));
      }
      for (const b of box.children) b.setAttribute('aria-pressed', b.dataset.c === cur ? 'true' : 'false');
      inp.value = cur;
      pick.disabled = !curImg();
      pick.setAttribute('aria-pressed', state.pick ? 'true' : 'false');
    } });
    return el('div', { class: 'palette' }, [inp, box, pick]);
  }

  /** Dựng tab gồm nhiều cọ. modes: [{id, title, clear, nodes}] */
  function buildModes(tab, title, clearText, modes) {
    const panel = $('panel-' + tab);
    panelHead(panel, tab, title, clearText);
    panel.append(seg(title, Object.fromEntries(modes.map((m) => [m.id, m.title])), () => state.mode[tab], (id) => setMode(tab, id), 'modes'));
    for (const m of modes) {
      const undo = button('Hoàn tác', () => undoTool(m.id), 'small'), clear = button(m.clear, () => { clearTool(m.id); syncAll(); geoChanged(); }, 'small');
      const body = el('div', { class: 'mode' }, [...m.nodes, el('div', { class: 'btnRow tail' }, [undo, ...(m.tail || []), clear])]);
      controls.push({ sync: () => {
        const img = curImg();
        body.style.display = state.mode[tab] === m.id ? '' : 'none';
        undo.disabled = !img || (m.id === 'warp' ? !img.warpHist.length : !img.strokes.some((s) => s.tool === m.id));
        clear.disabled = !img || !toolUsed(img, m.id);
      } });
      panel.append(body);
    }
  }

  function buildBrushTab() {
    const detectBtn = button('Tự nhận diện', detectSubject, 'primary');
    const viewBtn = button('', () => { state.brush.show = !state.brush.show; syncAll(); scheduleRender(); }, 'small');
    controls.push({ sync: () => {
      const img = curImg();
      detectBtn.disabled = !img || state.busy || state.detecting;
      detectBtn.textContent = state.detecting ? 'Đang nhận diện…' : 'Tự nhận diện';
      viewBtn.disabled = !img || !hasSelection(img) || img.lens.mode === 'center';
      viewBtn.textContent = state.brush.show ? 'Xem kết quả' : 'Xem vùng';
    } });
    const amtRow = sliderRow('Độ mờ nền', [0, 100], () => 60, (l) => l.amt, (l, v) => { l.amt = v; }, { target: lensOf, after: () => {
      if (state.brush.show) { state.brush.show = false; syncAll(); }
      onChange();
    } });
    const centerRow = sliderRow('Cỡ vùng giữa', [0, 100], () => 50, (l) => l.size, (l, v) => { l.size = v; }, { target: lensOf });
    controls.push({ sync: () => { centerRow.style.display = lensOf() && lensOf().mode === 'center' ? '' : 'none'; } });
    buildModes('brush', 'Cọ', 'Xoá hết', [
      { id: 'blur', title: 'Mờ nền', clear: 'Bỏ mờ nền', tail: [viewBtn], nodes: [
        el('div', { class: 'pickRow' }, [detectBtn,
          seg('Cọ chọn chủ thể', { add: '+ Thêm', sub: '− Bớt' }, () => (state.brush.sub ? 'sub' : 'add'), (v) => { state.brush.sub = v === 'sub'; })]),
        pair(sizeRow('blur'), amtRow),
        section('Tuỳ chọn', false, [
          checkRow('Cọ tự bám viền vật', () => state.brush.snap, (v) => { state.brush.snap = v; }, () => {}),
          checkRow('Làm mờ vùng chọn thay vì nền', () => lensOf() && lensOf().invert, (v) => { if (lensOf()) lensOf().invert = v; }, () => { state.brush.show = false; syncAll(); onChange(); }),
          checkRow('Không cần chọn: chỉ giữ rõ giữa ảnh', () => lensOf() && lensOf().mode === 'center', (v) => { if (lensOf()) lensOf().mode = v ? 'center' : 'brush'; }, () => { syncAll(); geoChanged(); }),
          centerRow,
        ]),
        hint('Tô lên người hoặc vật muốn giữ nét, phần còn lại sẽ mờ. Phóng to ảnh thì cọ mảnh lại để tô viền. Máy tính: phím cách rồi kéo để dời ảnh, [ và ] đổi cỡ cọ, Ctrl+Z hoàn tác.'),
      ] },
      { id: 'erase', title: 'Xoá vật nhỏ', clear: 'Bỏ hết nét xoá', nodes: [
        sizeRow('erase'),
        hint('Tô lên chi tiết cần xoá; chỗ đó được lấp bằng màu xung quanh. Hợp với nền đơn giản như trời, tường, da. Nền nhiều hoạ tiết sẽ để lại vệt mờ.'),
      ] },
    ]);
  }

  /* ---------- Tab Make up ---------- */
  const kindOf = () => FL.MAKEUP_KINDS.find((k) => k.id === state.paint.kind);
  function setKind(id) {
    const k = FL.MAKEUP_KINDS.find((x) => x.id === id);
    Object.assign(state.paint, { kind: id, color: k.colors[0], opacity: k.opacity, soft: k.soft, blend: k.blend, snap: k.snap });
    state.sizes.paint = k.size;
  }
  const HAIR_COLORS = ['#17120f', '#2b1d17', '#4a3021', '#7a4e2d', '#b98a55', '#6e2f2a'];

  function buildMakeupTab() {
    const P = { target: () => (curImg() ? state.paint : null), after: () => {} };
    // Màu và độ trong của tóc: sửa mẫu đang chọn, và nhớ cho lần sau
    const setHair = (key, v) => { state.hair[key] = v; if (activePiece()) { activePiece()[key] = v; pieceChanged(); } };
    const hairNow = () => activePiece() || state.hair;

    const strip = el('div', { class: 'hairs' }), minis = new Map();
    for (const h of FL.HAIR_PIECES) {
      const c = makeCanvas(120, 120), b = el('button', { class: 'tile', onclick: () => addPiece(h.id) }, [c, el('span', { text: h.name })]);
      minis.set(h.id, c);
      controls.push({ sync: () => { b.disabled = !curImg(); } });
      strip.append(b);
    }
    let drawn = '';
    controls.push({ sync: () => {
      if (state.tool !== 'hair' || drawn === hairNow().color) return;
      drawn = hairNow().color;
      for (const [id, c] of minis) {
        const x = c.getContext('2d');
        x.fillStyle = '#e9d9cc';
        x.fillRect(0, 0, 120, 120);
        x.drawImage(FL.hairSprite(id, drawn, 240), 0, 0, 120, 120);
      }
    } });
    const flip = button('Lật', () => { activePiece().flip = !activePiece().flip; pieceChanged(); }, 'small');
    const del = button('Bỏ mẫu', removePiece, 'small');
    const edit = el('div', { class: 'inner' }, [flip, del]), size = sizeRow('hair');
    controls.push({ sync: () => {
      const piece = state.hair.mode === 'piece';
      strip.style.display = piece ? '' : 'none';
      size.style.display = piece ? 'none' : '';
      size.parentNode.classList.toggle('single', piece);
      edit.style.display = piece && activePiece() ? '' : 'none';
    } });

    buildModes('makeup', 'Make up', 'Xoá hết', [
      { id: 'paint', title: 'Tô màu', clear: 'Xoá màu đã tô', nodes: [
        seg('Loại', Object.fromEntries(FL.MAKEUP_KINDS.map((k) => [k.id, k.name])), () => state.paint.kind, setKind, 'scroll'),
        paletteRow(() => kindOf().colors, () => state.paint.color, (c) => { state.paint.color = c; }),
        pair(sizeRow('paint'), sliderRow('Độ đậm', [1, 100], () => kindOf().opacity, (p) => p.opacity, (p, v) => { p.opacity = v; }, P)),
        section('Tuỳ chọn', false, [
          sliderRow('Mềm viền', [0, 100], () => kindOf().soft, (p) => p.soft, (p, v) => { p.soft = v; }, P),
          checkRow('Tự bám viền (hợp với môi)', () => state.paint.snap, (v) => { state.paint.snap = v; }, () => {}),
        ]),
        hint('Độ đậm thấp thì màu trong, thấy da bên dưới. Tô chồng nhiều nét để đậm dần.'),
      ] },
      { id: 'hair', title: 'Tóc', clear: 'Xoá hết tóc', tail: [edit], nodes: [
        seg('Cách thêm tóc', { piece: 'Dán mẫu tóc', brush: 'Vẽ từng lọn' }, () => state.hair.mode, (v) => { state.hair.mode = v; state.hairActive = -1; placeHairBox(); updateCursor(); }),
        strip,
        paletteRow(() => HAIR_COLORS, () => hairNow().color, (c) => setHair('color', c)),
        pair(size, sliderRow('Độ đậm', [5, 100], () => 95, (h) => h.opacity, (h, v) => setHair('opacity', v), { target: () => (curImg() ? hairNow() : null), after: () => {} })),
        hint('Bấm một mẫu để thêm, kéo để đặt vào đầu, kéo chấm tròn để phóng và xoay. Dùng "Lấy từ ảnh" để trùng màu tóc thật, "Kéo bóp" để nắn cho khớp.'),
      ] },
      { id: 'warp', title: 'Kéo bóp', clear: 'Trả đường nét gốc', nodes: [
        seg('Kiểu', { push: 'Kéo', pinch: 'Bóp nhỏ', bloat: 'Phình to', restore: 'Trả lại' }, () => state.warp.mode, (v) => { state.warp.mode = v; }),
        pair(sizeRow('warp'), sliderRow('Lực', [1, 100], () => 50, (w) => w.amt, (w, v) => { w.amt = v; }, { target: () => (curImg() ? state.warp : null), after: () => {} })),
        hint('Kéo: đẩy đường nét theo hướng tay. Bóp nhỏ và Phình to: giữ yên trên chỗ cần chỉnh. Trả lại: tô để về như cũ. Dùng cọ lớn cho mượt.'),
      ] },
    ]);
  }

  /* ---------- Con trỏ cọ, kính lúp ---------- */
  let lastPointer = null;
  const isBrush = () => state.tool in state.sizes && !(state.tool === 'hair' && state.hair.mode === 'piece');
  /** Đường kính cọ, % cạnh dài. Phóng ảnh to thì cọ mảnh lại theo, nên trên màn hình cọ giữ nguyên cỡ. */
  const brushSize = () => state.sizes[state.tool] / state.view.zoom;
  function brushDisplayDiameter() {
    if (!state.src || !state.m || !engine.width || !isBrush()) return 0;
    const rect = $('view').getBoundingClientRect();
    return brushSize() / 100 * Math.max(state.src.width, state.src.height) * G.scaleOf(state.m) * (rect.width / engine.width);
  }
  function updateCursor() {
    const vp = $('viewport');
    const tooling = isBrush() && !state.space && !state.pick;
    vp.classList.toggle('tool', tooling);
    vp.classList.toggle('pan', !tooling && !state.pick);
    vp.classList.toggle('pick', !!state.pick);
    if (!tooling || !lastPointer) return;
    const r = vp.getBoundingClientRect();
    const c = $('brushCursor').style;
    const d = brushDisplayDiameter();
    c.left = `${lastPointer.x - r.left}px`; c.top = `${lastPointer.y - r.top}px`;
    c.width = c.height = `${d}px`;
    c.visibility = 'visible';
  }
  /** Ngón tay che mất chỗ đang tô: hiện vùng dưới ngón ở góc, phóng to gấp đôi. */
  function drawLoupe() {
    const box = $('loupe'), on = !!drag && drag.touch && (drag.kind === 'stroke' || drag.kind === 'warp') && !!lastPointer;
    box.classList.toggle('on', on);
    if (!on) return;
    const wr = $('wrap').getBoundingClientRect(), st = $('stage').getBoundingClientRect(), v = $('view'), p = $('paint');
    const x = lastPointer.x - wr.left, y = lastPointer.y - wr.top;
    box.classList.toggle('right', lastPointer.x - st.left < st.width / 2 && lastPointer.y - st.top < 220);
    const S = box.width, ctx = box.getContext('2d'), half = 32, k = S / (half * 2);
    ctx.fillStyle = '#1d1e20';
    ctx.fillRect(0, 0, S, S);
    for (const c of [v, p]) {
      const q = c.width / wr.width;
      ctx.drawImage(c, (x - half) * q, (y - half) * q, half * 2 * q, half * 2 * q, 0, 0, S, S);
    }
    ctx.lineWidth = 2;
    for (const [col, d] of [['rgba(0,0,0,.6)', 2], ['#fff', 0]]) {
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.arc(S / 2, S / 2, brushDisplayDiameter() / 2 * k + d, 0, 7);
      ctx.stroke();
    }
  }

  /* ---------- Thao tác trên vùng xem: cọ, crop, tóc, kéo ảnh ---------- */
  let drag = null;
  /** Vị trí con trỏ trên ảnh sau khi kéo bóp, 0..1. */
  function toWarped(e) {
    const r = $('view').getBoundingClientRect();
    const cx = (e.clientX - r.left) / r.width * engine.width;
    const cy = (e.clientY - r.top) / r.height * engine.height;
    const [sx, sy] = G.apply(G.invert(state.m), cx, cy);
    return [sx / state.src.width, sy / state.src.height];
  }
  /** Vị trí con trỏ trên ảnh gốc: nét cọ bám theo ảnh dù trước hay sau khi kéo bóp. */
  const toSource = (e) => FL.warpPoint(curImg().warp, ...toWarped(e));

  function drawPaint() {
    const p = $('paint'), ctx = p.getContext('2d');
    ctx.clearRect(0, 0, p.width, p.height);
    if (drag && drag.kind === 'stroke') {
      const own = drag.tool === 'paint' ? state.paint : drag.tool === 'hair' ? state.hair : null;
      ctx.globalAlpha = own ? clamp(own.opacity / 100, 0.25, 0.8) : 0.5;
      ctx.strokeStyle = own ? own.color : drag.sub ? '#50a0ff' : '#ff4d3d';
      ctx.lineWidth = drag.dia;
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(drag.disp[0], drag.disp[1]);
      if (drag.disp.length === 2) ctx.lineTo(drag.disp[0] + 0.01, drag.disp[1]);
      for (let i = 2; i < drag.disp.length; i += 2) ctx.lineTo(drag.disp[i], drag.disp[i + 1]);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    drawLoupe();
  }

  /** Bỏ thao tác đang làm dở (khi đặt ngón thứ hai xuống để thu phóng). */
  function cancelDrag() {
    if (!drag) return;
    if (drag.kind === 'charm') collage.pointerCancel();
    if (drag.kind === 'warp') {
      clearInterval(drag.timer);
      const img = curImg();
      img.warp.d = img.warpHist.pop();
      queueRebuild();
    }
    drag = null;
    drawPaint();
  }

  function warpDab(u, v, du, dv) {
    const f = curImg().warp, mode = state.warp.mode, k = state.warp.amt / 100;
    FL.warpDab(f, mode, u, v, du, dv, drag.r, mode === 'push' ? 0.3 + 0.7 * k : k);
    queueRebuild();
  }

  /* Hai ngón: thu phóng và dời ảnh, huỷ nét đang vẽ dở */
  const touches = new Map();
  let pinch = null;
  function pinchState() {
    const [a, b] = [...touches.values()], r = $('viewport').getBoundingClientRect();
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2 - r.left - r.width / 2, y: (a.y + b.y) / 2 - r.top - r.height / 2 };
  }

  function pickColor(e) {
    const g = state.guide, [u, v] = toSource(e);
    const x = clamp(Math.floor(u * g.width) - 2, 0, g.width - 5), y = clamp(Math.floor(v * g.height) - 2, 0, g.height - 5);
    const d = g.getContext('2d', { willReadFrequently: true }).getImageData(x, y, 5, 5).data, sum = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += d[i + c];
    const set = state.pick;
    state.pick = null;
    set('#' + sum.map((s) => Math.round(s / (d.length / 4)).toString(16).padStart(2, '0')).join(''));
    syncAll();
    updateCursor();
    status('Đã lấy màu từ ảnh.');
  }

  function onPointerDown(e) {
    const touch = e.pointerType === 'touch';
    if (touch) {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) { cancelDrag(); pinch = pinchState(); }
      if (touches.size > 1) { e.preventDefault(); return; }
      lastPointer = { x: e.clientX, y: e.clientY };
      updateCursor();
    }
    const img = curImg();
    if (!img || state.busy || (e.button !== 0 && e.button !== 1)) return;
    const vp = $('viewport'), main = e.button === 0 && !state.space && state.tab !== 'collage';
    const handle = e.target.closest ? e.target.closest('#cropBox') : null;
    if (main && state.tool) setOriginal(false); // sắp vẽ: phải thấy bản đang chỉnh
    if (main && state.pick && state.src) { pickColor(e); e.preventDefault(); return; }
    if (state.tool === 'crop' && handle && e.button === 0) {
      drag = { kind: 'crop', h: e.target.dataset.h || 'move', x: e.clientX, y: e.clientY, d0: { ...state.cropDraft }, rect: $('wrap').getBoundingClientRect() };
    } else if (main && state.tool === 'hair' && state.hair.mode === 'piece' && pieceDown(e)) {
      // drag do pieceDown đặt
    } else if (main && state.tool === 'warp') {
      if (!img.warp) img.warp = FL.warpField(img.w, img.h);
      img.warpHist.push(img.warp.d.slice());
      if (img.warpHist.length > 15) img.warpHist.shift();
      drag = { kind: 'warp', touch, at: toWarped(e), r: brushSize() / 200 };
      if (state.warp.mode !== 'push') {
        const hold = () => warpDab(drag.at[0], drag.at[1], 0, 0);
        hold();
        drag.timer = setInterval(hold, 45); // giữ yên cũng tiếp tục bóp
      }
      drawLoupe();
    } else if (main && isBrush()) {
      if (state.tool === 'blur') {
        if (state.brush.sub && !hasSelection(img)) { status('Chưa có vùng nào để bớt. Hãy chọn thêm trước.', true); return; }
        if (img.lens.mode !== 'brush') img.lens.mode = 'brush';
        if (!state.brush.show) { state.brush.show = true; syncAll(); scheduleRender(); }
      }
      const wr = $('wrap').getBoundingClientRect();
      drag = { kind: 'stroke', touch, tool: state.tool, sub: state.tool === 'blur' && state.brush.sub, dia: brushDisplayDiameter(), r: brushSize() / 200,
        pts: toSource(e), disp: [e.clientX - wr.left, e.clientY - wr.top], wr };
      drawPaint();
    } else if (state.tab === 'collage' && e.button === 0 && !state.space && collage.pointerDown(e)) {
      drag = { kind: 'charm' };
    } else {
      drag = { kind: 'pan', x: e.clientX, y: e.clientY, px: state.view.px, py: state.view.py };
      vp.classList.add('panning');
    }
    vp.setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  function onPointerMove(e) {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) {
      if (touches.size < 2) return;
      const p = pinchState();
      if (state.tab === 'collage' && collage.scale(p.d / pinch.d)) { pinch = p; return; }
      state.view.px += p.x - pinch.x;
      state.view.py += p.y - pinch.y;
      zoomBy(p.d / pinch.d, p.x, p.y);
      pinch = p;
      return;
    }
    lastPointer = { x: e.clientX, y: e.clientY };
    updateCursor();
    if (!drag) return;
    if (drag.kind === 'charm') collage.pointerMove(e);
    else if (drag.kind === 'piece') pieceMove(e);
    else if (drag.kind === 'pan') {
      state.view.px = drag.px + e.clientX - drag.x;
      state.view.py = drag.py + e.clientY - drag.y;
      layoutView();
    } else if (drag.kind === 'warp') {
      const [u, v] = toWarped(e), [u0, v0] = drag.at;
      if (state.warp.mode === 'push') {
        const n = clamp(Math.ceil(Math.hypot(u - u0, v - v0) / (drag.r * 0.3)), 1, 30);
        for (let i = 0; i < n; i++) warpDab(u0 + (u - u0) * (i + 1) / n, v0 + (v - v0) * (i + 1) / n, (u - u0) / n, (v - v0) / n);
      }
      drag.at = [u, v];
      drawLoupe();
    } else if (drag.kind === 'stroke') {
      const all = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      for (const ev of all.length ? all : [e]) {
        const x = ev.clientX - drag.wr.left, y = ev.clientY - drag.wr.top;
        const n = drag.disp.length;
        if (Math.hypot(x - drag.disp[n - 2], y - drag.disp[n - 1]) < 1.5) continue;
        drag.disp.push(x, y);
        drag.pts.push(...toSource(ev));
      }
      drawPaint();
    } else if (drag.kind === 'crop') {
      const dx = (e.clientX - drag.x) / drag.rect.width, dy = (e.clientY - drag.y) / drag.rect.height;
      const s = drag.d0, d = state.cropDraft;
      if (drag.h === 'move') {
        d.x = clamp(s.x + dx, 0, 1 - s.w);
        d.y = clamp(s.y + dy, 0, 1 - s.h);
      } else {
        const ex = drag.h.includes('e') ? 1 : -1, ey = drag.h.includes('s') ? 1 : -1;
        const maxW = ex > 0 ? 1 - s.x : s.x + s.w, maxH = ey > 0 ? 1 - s.y : s.y + s.h;
        let w = clamp(s.w + ex * dx, 0.05, maxW), h = clamp(s.h + ey * dy, 0.05, maxH);
        const a = cropAspectValue();
        if (a) {
          const [w0, h0] = frameDims();
          const rn = a * h0 / w0; // tỉ lệ w/h trong toạ độ chuẩn hoá
          h = w / rn;
          if (h > maxH) { h = maxH; w = h * rn; }
        }
        d.w = w; d.h = h;
        d.x = ex > 0 ? s.x : s.x + s.w - w;
        d.y = ey > 0 ? s.y : s.y + s.h - h;
      }
      updateCropBox();
    }
  }

  function onPointerUp(e) {
    if (e && touches.delete(e.pointerId)) {
      if (!touches.size) { if (pinch && state.tab === 'collage') syncAll(); pinch = null; lastPointer = null; $('brushCursor').style.visibility = 'hidden'; }
    }
    if (!drag) return;
    const d = drag;
    drag = null;
    $('viewport').classList.remove('panning');
    drawLoupe();
    if (d.kind === 'charm') { collage.pointerUp(); return; }
    if (d.kind === 'warp') { clearInterval(d.timer); syncAll(); geoChanged(); return; }
    if (d.kind === 'piece') { syncAll(); return; }
    if (d.kind !== 'stroke') return;
    drawPaint();
    const img = curImg();
    if (!img) return;
    const s = { tool: d.tool, sub: d.sub, r: d.r, pts: d.pts.map((v) => +v.toFixed(5)) };
    if (d.tool === 'paint') Object.assign(s, { color: state.paint.color, opacity: state.paint.opacity, soft: state.paint.soft, blend: state.paint.blend });
    if (d.tool === 'hair') Object.assign(s, { color: state.hair.color, opacity: state.hair.opacity, seed: (Math.random() * 1e9) | 0 });
    if (d.tool === 'blur' || (d.tool === 'paint' && state.paint.snap)) {
      const long = Math.max(img.w, img.h), rx = s.r * long / img.w, ry = s.r * long / img.h;
      const xs = s.pts.filter((_, i) => i % 2 === 0), ys = s.pts.filter((_, i) => i % 2 === 1);
      const box = [Math.min(...xs) - rx, Math.min(...ys) - ry, Math.max(...xs) + rx, Math.max(...ys) + ry];
      s.patch = FL.strokePatch(state.guide, box, (ctx, w, h, k) => strokePath(ctx, { ...s, r: s.r * k }, w, h), d.tool === 'paint' || state.brush.snap);
      s.gw = state.guide.width; s.gh = state.guide.height;
      if (!s.patch) return; // tô hẳn ra ngoài ảnh
    }
    img.strokes.push(s);
    if (d.tool === 'erase') img.eraseVer++;
    if (d.tool === 'blur') img.sel = null;
    syncAll();
    geoChanged();
  }

  /* ---------- Mẫu tóc: đặt, kéo, phóng, xoay ---------- */
  const activePiece = () => (curImg() && state.tool === 'hair' ? curImg().pieces[state.hairActive] || null : null);
  const longSide = () => Math.max(state.src.width, state.src.height);
  function placeHairBox() {
    const b = $('hairBox'), p = activePiece();
    const on = !!p && !!state.m && state.hair.mode === 'piece';
    b.style.display = on ? 'block' : 'none';
    if (!on) return;
    const [cx, cy] = G.apply(state.m, p.x * state.src.width, p.y * state.src.height);
    const t = p.rot * Math.PI / 180, [ax, ay] = G.apply(state.m, p.x * state.src.width + Math.cos(t), p.y * state.src.height + Math.sin(t));
    const px = p.size / 100 * longSide() * G.scaleOf(state.m);
    b.style.left = `${cx / engine.width * 100}%`;
    b.style.top = `${cy / engine.height * 100}%`;
    b.style.width = `${px / engine.width * 100}%`;
    b.style.height = `${px / engine.height * 100}%`;
    b.style.transform = `translate(-50%, -50%) rotate(${Math.atan2(ay - cy, ax - cx)}rad)`;
  }
  const pieceChanged = () => { markThumbs(); queueRebuild(); placeHairBox(); };
  function addPiece(id) {
    const img = curImg();
    if (!img || !state.src) return;
    img.pieces.push({ id, x: 0.5, y: 0.3, size: 40, rot: 0, flip: false, color: state.hair.color, opacity: state.hair.opacity });
    state.hairActive = img.pieces.length - 1;
    syncAll();
    pieceChanged();
  }
  function removePiece() {
    curImg().pieces.splice(state.hairActive, 1);
    state.hairActive = -1;
    syncAll();
    pieceChanged();
  }
  function pieceDown(e) {
    const img = curImg(), h = e.target.dataset ? e.target.dataset.hair : '', W = state.src.width, H = state.src.height;
    const [u, v] = toWarped(e), x = u * W, y = v * H;
    if (h === 'del') { removePiece(); drag = { kind: 'none' }; return true; }
    if (h === 'turn' && activePiece()) {
      const p = activePiece(), dx = x - p.x * W, dy = y - p.y * H;
      drag = { kind: 'piece', turn: true, p, d0: Math.hypot(dx, dy) || 1, a0: Math.atan2(dy, dx), size: p.size, rot: p.rot };
      return true;
    }
    const inside = (p) => {
      const half = p.size / 200 * longSide(), t = -p.rot * Math.PI / 180, dx = x - p.x * W, dy = y - p.y * H;
      return Math.abs(dx * Math.cos(t) - dy * Math.sin(t)) <= half && Math.abs(dx * Math.sin(t) + dy * Math.cos(t)) <= half;
    };
    let i = activePiece() && inside(activePiece()) ? state.hairActive : -1;
    for (let k = img.pieces.length - 1; k >= 0 && i < 0; k--) if (inside(img.pieces[k])) i = k;
    if (i !== state.hairActive) { state.hairActive = i; syncAll(); placeHairBox(); }
    if (i < 0) return false;
    const p = img.pieces[i];
    drag = { kind: 'piece', p, u, v, x: p.x, y: p.y };
    return true;
  }
  function pieceMove(e) {
    const p = drag.p, [u, v] = toWarped(e);
    if (drag.turn) {
      const dx = u * state.src.width - p.x * state.src.width, dy = v * state.src.height - p.y * state.src.height;
      p.size = Math.round(clamp(drag.size * Math.hypot(dx, dy) / drag.d0, 5, 150));
      p.rot = Math.round((((drag.rot + (Math.atan2(dy, dx) - drag.a0) * 180 / Math.PI) + 540) % 360 + 360) % 360 - 180);
    } else {
      p.x = clamp(drag.x + u - drag.u, 0, 1);
      p.y = clamp(drag.y + v - drag.v, 0, 1);
    }
    pieceChanged();
  }

  /* ---------- Tab Ghép: xem collage.js ---------- */
  /** Vẽ một ảnh (đã chỉnh, không khung) bằng engine và trả về canvas kết quả. */
  async function renderContent(img, maxSide) {
    const bmp = await decode(img, Math.min(Math.max(64, Math.round(maxSide)), engine.maxSize));
    try {
      const st = buildStage(img, bmp, {});
      engine.setImage(st.content);
      engine.setMask(st.mask);
      engine.render(img.recipe, { noFrame: true, lens: img.lens });
      return engine.canvas;
    } finally {
      bmp.close();
    }
  }

  /* ---------- Tab ---------- */
  const TAB_MODES = { brush: ['blur', 'erase'], makeup: ['paint', 'hair', 'warp'] };
  function setTab(t) {
    if (state.busy) return;
    if (state.tool === 'crop') exitCrop(false);
    setOriginal(false);
    state.tab = t;
    state.tool = TAB_MODES[t] ? state.mode[t] : null;
    state.pick = null;
    state.hairActive = -1;
    for (const b of document.querySelectorAll('.tab')) {
      const on = b.dataset.tab === t;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    for (const p of document.querySelectorAll('.panel')) p.classList.toggle('on', p.id === 'panel-' + t);
    document.body.classList.toggle('mode-collage', t === 'collage');
    state.view = { zoom: 1, px: 0, py: 0 };
    if (t === 'collage') collage.enter();
    else {
      syncAll();
      markThumbs();
      rebuild();
      if (t === 'filter') drawFilterThumbs();
    }
    layoutView();
    updateCursor();
  }

  function syncAll() {
    for (const c of controls) c.sync();
    syncParts();
    const has = !!curImg();
    for (const id of ['btnApplyAll', 'btnReset', 'btnExportOne', 'btnExportAll', 'btnCompare']) $(id).disabled = !has || state.busy;
    const inCollage = state.tab === 'collage';
    if (inCollage) $('btnExportOne').disabled = state.busy || !collage.ready();
    $('shutterLabel').textContent = inCollage ? 'Xuất ghép' : 'Xuất ảnh';
  }

  /* ---------- Xuất ---------- */
  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  const exportQuality = () => clamp(parseInt($('quality').value, 10) || 92, 50, 100) / 100;

  /** Render một ảnh ở kích thước gốc. Trả về {blob, shrunk}. */
  async function renderFull(img, ext, quality) {
    const bmp = await decode(img, engine.maxSize);
    try {
      const st = buildStage(img, bmp, {});
      engine.setImage(st.content);
      engine.setMask(st.mask);
      engine.render(img.recipe, { lens: img.lens });
      const blob = await engine.toBlob(MIME[ext], quality);
      return { blob, shrunk: bmp.width < img.w };
    } finally {
      bmp.close();
    }
  }

  function setBusy(b) {
    state.busy = b;
    $('btnAdd').disabled = b;
    syncAll();
    if (!b) { if (state.tab === 'collage') collage.changed(false); else rebuild(); }
  }

  /* Giao ảnh cho user. Máy tính: tải ngay, ảnh nhỏ nhả ra ở khe. Điện thoại: mở khay có nút lưu,
     vì trình duyệt chỉ cho chia sẻ vào Ảnh khi user vừa bấm nút. */
  let printTimer = 0, trayItems = [];
  function thumbOf(blob, img, done) {
    const url = URL.createObjectURL(blob);
    img.onload = () => done(url);
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  }
  function deliver(items, saved) {
    if (!items.length) return;
    const last = items[items.length - 1];
    if (TOUCH && !saved) {
      const tray = $('tray');
      trayItems = items;
      thumbOf(last.blob, tray.querySelector('img'), () => {});
      tray.querySelector('figcaption').textContent = items.length > 1 ? `${items.length} ảnh đã xuất` : last.name;
      $('traySave').textContent = items.length > 1 ? `Lưu ${items.length} ảnh` : 'Lưu ảnh';
      if (!tray.open) tray.showModal();
      return;
    }
    if (!saved) items.forEach((x, i) => setTimeout(() => download(x.blob, x.name), i * 300));
    const p = $('print');
    thumbOf(last.blob, p.querySelector('img'), (url) => {
      p.querySelector('span').textContent = items.length > 1 ? `${items.length} ảnh` : 'Đã xuất';
      p.classList.remove('go');
      void p.offsetWidth; // chạy lại hoạt ảnh từ đầu
      p.classList.add('go');
      clearTimeout(printTimer);
      printTimer = setTimeout(() => { p.classList.remove('go'); URL.revokeObjectURL(url); }, 3700);
    });
  }
  async function saveTray() {
    const files = trayItems.map((x) => new File([x.blob], x.name, { type: x.blob.type }));
    if (navigator.canShare && navigator.canShare({ files })) {
      try { await navigator.share({ files }); closeTray(); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    trayItems.forEach((x, i) => setTimeout(() => download(x.blob, x.name), i * 400));
    closeTray();
  }
  function closeTray() { $('tray').close(); }

  async function exportImages(list, dirHandle) {
    if (state.tool === 'crop') exitCrop(false);
    const ext = $('fmt').value;
    const q = exportQuality();
    const names = FL.uniqueNames(list.map((img) => FL.outName(img.name, ext)));
    const failed = [], done = [];
    let shrunk = 0;
    setBusy(true);
    try {
      for (let i = 0; i < list.length; i++) {
        status(`Đang xuất ${i + 1}/${list.length}: ${names[i]}`, false, true);
        try {
          const out = await renderFull(list[i], ext, q);
          if (out.shrunk) shrunk++;
          if (dirHandle) {
            const fh = await dirHandle.getFileHandle(names[i], { create: true });
            const w = await fh.createWritable();
            await w.write(out.blob);
            await w.close();
            done.splice(0, 1, { blob: out.blob, name: names[i] }); // đã ghi ra folder, chỉ giữ ảnh cuối để hiện
          } else done.push({ blob: out.blob, name: names[i] });
        } catch (e) {
          failed.push(`${list[i].name} (${e.message})`);
        }
      }
    } finally {
      setBusy(false);
    }
    if (done.length) deliver(done, !!dirHandle);
    const ok = list.length - failed.length;
    if (failed.length) status(`Xuất được ${ok}/${list.length}. Lỗi: ${failed.slice(0, 2).join('; ')}`, true);
    else status(`Đã xuất ${ok} ảnh${shrunk ? `, ${shrunk} ảnh bị thu nhỏ vì vượt giới hạn GPU` : ''}.`);
  }

  async function exportAll() {
    if (!state.images.length || state.busy) return;
    let dir = null;
    if (window.showDirectoryPicker && !TOUCH) { // điện thoại dùng khay chia sẻ
      try {
        dir = await window.showDirectoryPicker({ mode: 'readwrite' });
      } catch (e) {
        if (e.name === 'AbortError') return; // user huỷ hộp chọn folder
        dir = null; // trình duyệt chặn: chuyển sang tải từng file
      }
    }
    await exportImages(state.images.slice(), dir);
  }

  /* ---------- Sự kiện ---------- */
  function setBody(name) {
    document.documentElement.dataset.body = name;
    for (const b of document.querySelectorAll('#bodies button')) b.setAttribute('aria-pressed', b.dataset.body === name ? 'true' : 'false');
    document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--body').trim();
    try { localStorage.setItem('filmlab.body', name); } catch (e) { /* chế độ riêng tư: chỉ đổi cho lần mở này */ }
  }
  function setOriginal(v) {
    if (state.original === v) return;
    state.original = v;
    $('btnCompare').setAttribute('aria-pressed', v ? 'true' : 'false');
    $('btnCompare').textContent = v ? 'Bản đã chỉnh' : 'Ảnh gốc';
    rebuild();
  }

  function bind() {
    for (const id of ['btnAdd', 'empty']) $(id).addEventListener('click', () => $('fileInput').click());
    for (const b of document.querySelectorAll('#bodies button')) b.addEventListener('click', () => setBody(b.dataset.body));
    $('btnHelp').addEventListener('click', () => {
      const on = document.body.classList.toggle('show-help');
      $('btnHelp').setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $('traySave').addEventListener('click', saveTray);
    $('trayClose').addEventListener('click', closeTray);
    $('tray').addEventListener('close', () => { trayItems = []; URL.revokeObjectURL($('tray').querySelector('img').src); });
    $('fmt').addEventListener('change', () => { $('fmtLabel').textContent = $('fmt').selectedOptions[0].textContent; });
    document.addEventListener('pointerdown', (e) => { if (!$('fmtBox').contains(e.target)) $('fmtBox').open = false; });
    if (!makeCanvas(1, 1).toDataURL('image/webp').startsWith('data:image/webp')) $('fmt').querySelector('[value=webp]').remove(); // Safari không ghi được WebP
    $('fileInput').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
    for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => setTab(b.dataset.tab));

    let depth = 0;
    const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; document.body.classList.add('dragging'); } });
    window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging'); });
    window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
    window.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      document.body.classList.remove('dragging');
      if (!state.busy) addFiles(e.dataTransfer.files);
    });

    const vp = $('viewport');
    vp.addEventListener('pointerdown', onPointerDown);
    vp.addEventListener('pointermove', onPointerMove);
    vp.addEventListener('pointerup', onPointerUp);
    vp.addEventListener('pointercancel', onPointerUp);
    vp.addEventListener('pointerleave', () => { if (!drag) { lastPointer = null; $('brushCursor').style.visibility = 'hidden'; } });
    vp.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = vp.getBoundingClientRect();
      if (state.tab === 'collage' && collage.wheel(e, Math.exp(-e.deltaY * 0.0015))) return;
      zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
    }, { passive: false });
    vp.addEventListener('dblclick', () => { if (state.tool === null) resetView(); });
    $('btnAdd2').addEventListener('click', () => $('fileInput').click());
    $('count').addEventListener('click', () => $('count').setAttribute('aria-expanded', document.body.classList.toggle('film-open') ? 'true' : 'false'));
    $('btnMore').addEventListener('click', () => $('btnMore').setAttribute('aria-expanded', document.body.classList.toggle('menu-open') ? 'true' : 'false'));
    document.addEventListener('click', (e) => {
      if (e.target.closest('#btnMore, #fmtBox')) return;
      document.body.classList.remove('menu-open');
      $('btnMore').setAttribute('aria-expanded', 'false');
    });
    $('zoomIn').addEventListener('click', () => zoomBy(1.25, 0, 0));
    $('zoomOut').addEventListener('click', () => zoomBy(0.8, 0, 0));
    $('zoomFit').addEventListener('click', resetView);
    new ResizeObserver(layoutView).observe(vp);

    const cmp = $('btnCompare');
    let press = null; // bấm: bật hoặc tắt; giữ: chỉ xem trong lúc giữ
    const flip = (on) => { setOriginal(on); if (on && !isEdited(curImg())) status('Ảnh này chưa chỉnh gì, đang là ảnh gốc.'); };
    cmp.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; press = { on: state.original, t: e.timeStamp }; flip(!press.on); });
    cmp.addEventListener('pointerup', (e) => { if (press && e.timeStamp - press.t > 400) setOriginal(false); press = null; });
    for (const ev of ['pointerleave', 'pointercancel']) cmp.addEventListener(ev, () => { if (press) setOriginal(false); press = null; });
    cmp.addEventListener('click', (e) => { if (e.detail === 0) flip(!state.original); }); // bàn phím
    const typing = (e) => /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox';
    window.addEventListener('keydown', (e) => {
      if (typing(e)) return;
      if (state.tab === 'collage' && !state.busy && collage.key(e)) { e.preventDefault(); return; }
      if (e.key === '\\') setOriginal(true);
      else if (e.key === ' ') { e.preventDefault(); if (!state.space) { state.space = true; updateCursor(); } }
      else if (e.key === '[' || e.key === ']') { if (state.tool in state.sizes) { state.sizes[state.tool] = clamp(state.sizes[state.tool] + (e.key === ']' ? 1 : -1), 1, 40); syncAll(); updateCursor(); } }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && activePiece()) removePiece();
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && state.tool && state.tool !== 'crop') { e.preventDefault(); undoTool(state.tool); }
      else if (e.key === 'Escape' && state.tool === 'crop') exitCrop(false);
      else if (e.key === 'Enter' && state.tool === 'crop') exitCrop(true);
    });
    window.addEventListener('keyup', (e) => {
      if (e.key === '\\') setOriginal(false);
      if (e.key === ' ') { state.space = false; updateCursor(); }
    });

    $('btnApplyAll').addEventListener('click', () => {
      const r = recipe();
      if (!r) return;
      for (const img of state.images) if (img !== curImg()) img.recipe = clone(r);
      markThumbs();
      if (state.tab === 'collage') collage.changed(false);
      status(`Đã áp filter, chỉnh màu, chất liệu và khung cho ${state.images.length} ảnh.`);
    });
    $('btnReset').addEventListener('click', () => {
      const img = curImg();
      if (!img) return;
      for (const keys of Object.values(FL.PARTS)) FL.resetKeys(img.recipe, keys);
      syncAll(); onChange();
      status('Đã bỏ filter, chỉnh màu và chất liệu.');
    });
    $('btnExportOne').addEventListener('click', () => { if (state.busy) return; if (state.tab === 'collage') collage.export(); else if (curImg()) exportImages([curImg()], null); });
    $('btnExportAll').addEventListener('click', exportAll);
  }

  function init() {
    try {
      engine = new FL.Engine($('view'));
    } catch (e) {
      $('empty').replaceChildren(el('p', { class: 'big', text: 'Không khởi động được' }), el('p', { class: 'muted', text: e.message }));
      $('btnAdd').disabled = true;
      return;
    }
    collage = FL.initCollage({
      $, el, state, status, clamp, makeCanvas, ASPECTS, syncAll, markThumbs, layoutView, resetView, renderContent, setBusy, deliver,
      maxSize: () => engine.maxSize,
      exportFormat: () => ({ ext: $('fmt').value, mime: MIME[$('fmt').value], quality: exportQuality() }),
      ui: { sliderRow, selectRow, colorRow, checkRow, button, section, seg, pair, hint, controls },
    });
    if (TOUCH) engine.maxSize = Math.min(engine.maxSize, 4096); // iPhone giới hạn canvas ~16,7 triệu điểm ảnh
    setBody(document.documentElement.dataset.body);
    loadSaved();
    setKind('lip');
    buildFilterTab();
    buildAdjustTab();
    buildTextureTab();
    buildLayoutTab();
    buildBrushTab();
    buildMakeupTab();
    collage.build();
    bind();
    setTab('filter');
  }

  init();
})();
