/* Film Lab — giao diện: danh sách ảnh, 4 tab công cụ (Màu, Bố cục, Cọ, Ghép), thu phóng, xuất. */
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

  /* Bảng mô tả tab Màu: thêm thông số = thêm một dòng ở đây. */
  const GROUPS = [
    { title: 'Ánh sáng', open: true, items: [
      ['exposure', 'Phơi sáng'], ['contrast', 'Tương phản'], ['highlights', 'Vùng sáng'],
      ['shadows', 'Vùng tối'], ['fade', 'Phai màu']] },
    { title: 'Màu', open: true, items: [
      ['temp', 'Nhiệt độ'], ['tint', 'Tông màu'], ['saturation', 'Bão hòa'], ['vibrance', 'Độ rực']] },
    { title: 'HSL', hsl: true },
    { title: 'Tách tông', items: [
      ['splitShadowHue', 'Màu vùng tối', 'hue'], ['splitShadowAmt', 'Lượng vùng tối'],
      ['splitHighHue', 'Màu vùng sáng', 'hue'], ['splitHighAmt', 'Lượng vùng sáng']] },
    { title: 'Hạt', open: true, items: [
      ['grainAmt', 'Lượng hạt'], ['grainSize', 'Kích cỡ'], ['grainRough', 'Độ thô']] },
    { title: 'Chất liệu', open: true, items: [
      ['texType', 'Kiểu', 'select', { none: 'Không', linen: 'Vải sờn', canvas: 'Canvas', paper: 'Giấy' }],
      ['texAmt', 'Độ mạnh'], ['texScale', 'Tỉ lệ'],
      ['texBlend', 'Hòa trộn', 'select', { overlay: 'Overlay', softlight: 'Soft light', multiply: 'Multiply' }]] },
    { title: 'Hiệu ứng', open: true, items: [
      ['halAmt', 'Quầng sáng'], ['halThreshold', 'Ngưỡng quầng'], ['halSpread', 'Độ lan quầng'],
      ['vignette', 'Tối góc'], ['dust', 'Bụi xước']] },
  ];
  const HSL_PARTS = ['Sắc độ', 'Bão hòa', 'Độ sáng'];

  const state = {
    images: [],      // {file, name, url, recipe, w, h, geo, strokes, lens, eraseVer}
    cur: -1,
    src: null,       // ImageBitmap xem trước của ảnh đang chọn
    m: null,         // ma trận nguồn -> nội dung của lần dựng gần nhất
    tab: 'color',
    tool: null,      // null | 'crop' | 'erase' | 'blur'
    brush: { size: 6, sub: false, show: true },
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
    if (!sticky) statusTimer = setTimeout(() => { statusBusy = false; idleStatus(); }, isErr ? 9000 : 3000);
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

  function buildStage(img, src, opts) {
    const o = opts || {};
    const sw = src.width, sh = src.height;
    const g = o.cropFull ? { ...img.geo, crop: FULL() } : img.geo;
    const base = eraseBase(img, src, !!o.cache);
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
    const blurs = img.strokes.filter((s) => s.tool === 'blur');
    const subject = img.lens.mode === 'auto' ? img.subject : null;
    if (subject || (blurs.length && img.lens.mode !== 'center')) {
      const k = Math.min(1, MASK_MAX / Math.max(cs.w, cs.h));
      mask = makeCanvas(Math.max(1, Math.round(cs.w * k)), Math.max(1, Math.round(cs.h * k)));
      const ctx = mask.getContext('2d');
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, mask.width, mask.height);
      if (subject) { // mờ mọi chỗ trừ chủ thể; nét cọ bên dưới sửa thêm lên trên
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, mask.width, mask.height);
        ctx.setTransform(k * m[0], k * m[1], k * m[2], k * m[3], k * m[4], k * m[5]);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(subject, 0, 0, sw, sh);
      }
      ctx.filter = `blur(${Math.max(1, Math.max(mask.width, mask.height) * 0.006).toFixed(1)}px)`;
      ctx.setTransform(k * m[0], k * m[1], k * m[2], k * m[3], k * m[4], k * m[5]);
      for (const s of blurs) { ctx.strokeStyle = s.sub ? '#000' : '#fff'; strokePath(ctx, s, sw, sh); }
    }
    return { content, mask, m };
  }

  /** Dựng lại ảnh nội dung của ảnh đang chọn rồi vẽ. Gọi khi bố cục hoặc nét cọ đổi. */
  function rebuild() {
    const img = curImg();
    if (!img || !state.src || state.busy || state.tab === 'collage') return;
    try {
      const st = buildStage(img, state.src, { cropFull: state.tool === 'crop', cache: true });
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
    const same = JSON.stringify({ ...img.recipe, preset: 0 }) === JSON.stringify({ ...FL.DEFAULT_RECIPE, preset: 0 });
    return !same || !G.isIdentity(img.geo) || img.strokes.length > 0 || img.lens.mode === 'center' || (img.lens.mode === 'auto' && !!img.subject);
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
          subject: null, // vùng chủ thể do model nhận diện, theo toạ độ ảnh gốc
          lens: { amt: 60, mode: 'brush', size: 50, invert: false },
        });
        bmp.close();
      } catch (e) {
        bad.push(f.name);
      }
    }
    renderThumbs();
    if (state.images.length > first) await select(state.cur < 0 ? first : state.cur);
    if (state.tab === 'collage') collage.changed(true);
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
      state.baseCache = { key: '', canvas: null };
      computeSuggest();
      syncAll();
      state.view = { zoom: 1, px: 0, py: 0 };
      rebuild();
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
    markThumbs();
  }

  function markThumbs() {
    idleStatus();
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

  /* ---------- Tab Màu ---------- */
  function buildColorTab() {
    const panel = $('panel-color');
    const D = FL.DEFAULT_RECIPE;

    // Gợi ý theo ảnh
    const sugBox = el('div');
    controls.push({ sync: () => {
      sugBox.replaceChildren();
      const s = state.sug;
      if (!curImg() || !s) { sugBox.append(note('Nạp ảnh để xem gợi ý.')); return; }
      sugBox.append(note(s.desc));
      if (s.auto) sugBox.append(button('Tự chỉnh ánh sáng và màu', () => {
        Object.assign(recipe(), s.auto);
        syncAll(); onChange();
      }, 'wide'));
      const list = el('div', { class: 'sug' });
      for (const p of s.picks) {
        const preset = FL.PRESETS.find((x) => x.id === p.id);
        if (!preset) continue;
        list.append(el('button', { class: 'btn', onclick: () => applyPreset(preset) },
          [el('b', { text: preset.name }), el('span', { text: p.why })]));
      }
      sugBox.append(list);
    } });
    panel.append(section('Gợi ý cho ảnh này', true, [sugBox]));

    // Preset theo nhóm
    const grid = el('div', { class: 'presets' });
    const presetBtns = new Map();
    for (const cat of FL.PRESET_CATS) {
      grid.append(el('div', { class: 'catTitle', text: cat.name }));
      for (const p of FL.PRESETS.filter((x) => x.cat === cat.id)) {
        const b = button(p.name, () => applyPreset(p));
        presetBtns.set(p.id, b);
        grid.append(b);
      }
    }
    controls.push({ sync: () => {
      const r = recipe();
      for (const [id, b] of presetBtns) { b.classList.toggle('on', !!r && r.preset === id); b.disabled = !r; }
    } });
    panel.append(section(`Preset film (${FL.PRESETS.length})`, true, [
      sliderRow('Cường độ', FL.RANGES.strength, () => D.strength, (r) => r.strength, (r, v) => { r.strength = v; }),
      grid,
    ]));

    for (const g of GROUPS) {
      if (g.hsl) { panel.append(buildHsl()); continue; }
      panel.append(section(g.title, g.open, g.items.map(([key, label, kind, options]) => (kind === 'select'
        ? selectRow(label, options, (r) => r[key], (r, v) => { r[key] = v; })
        : sliderRow(label, FL.RANGES[key], () => D[key], (r) => r[key], (r, v) => { r[key] = v; }, { kind })))));
    }
    panel.append(buildMine());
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
    return section('HSL', false, [bands, ...HSL_PARTS.map((label, j) => sliderRow(label, [-100, 100], () => 0,
      (r) => r.hsl[state.band][j], (r, v) => { r.hsl[state.band][j] = v; }))]);
  }

  function applyPreset(p) {
    const img = curImg();
    if (!img) return;
    // Preset thay toàn bộ phần màu và hiệu ứng; giữ Cường độ và khung.
    const full = FL.normalizeRecipe(p.recipe);
    for (const k of ['strength', ...FL.FRAME_KEYS]) full[k] = img.recipe[k];
    full.preset = p.id;
    img.recipe = full;
    syncAll();
    onChange();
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
    return section('Công thức của tôi', true, [
      el('div', { class: 'saveRow' }, [name, save]), mineList, tools,
      hint('Công thức lưu trong trình duyệt này. Xuất JSON để giữ lâu dài hoặc chuyển máy.'),
    ]);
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

    const cropStart = button('Cắt ảnh (crop)', enterCrop, 'wide');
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
    controls.push({ sync: () => {
      const on = state.tool === 'crop';
      cropStart.style.display = on ? 'none' : '';
      cropTools.style.display = on ? '' : 'none';
      cropStart.disabled = !curImg();
    } });

    const rotBtns = [button('↺ Trái 90°', () => rotate(-1)), button('↻ Phải 90°', () => rotate(1)),
      button('⇋ Lật ngang', () => flip('H')), button('⇅ Lật dọc', () => flip('V'))];
    controls.push({ sync: () => rotBtns.forEach((b) => { b.disabled = !curImg(); }) });

    panel.append(section('Xoay và cắt', true, [
      el('div', { class: 'btnRow' }, rotBtns.slice(0, 2)),
      el('div', { class: 'btnRow' }, rotBtns.slice(2)),
      sliderRow('Nắn thẳng', [-45, 45], () => 0, (g) => g.angle, (g, v) => { g.angle = v; }, { target: geoOf, after: geoChanged }),
      cropStart, cropTools,
    ]));

    panel.append(section('Khung và nền', true, [
      selectRow('Khung', Object.assign({ none: 'Không (giữ tỉ lệ ảnh)' }, Object.fromEntries(ASPECTS.map((a) => [a, a]))),
        (r) => r.frameAspect, (r, v) => { r.frameAspect = v; }),
      selectRow('Nền', { blur: 'Mờ từ chính ảnh', color: 'Một màu', gradient: 'Dải màu lấy từ ảnh' },
        (r) => r.frameFill, (r, v) => { r.frameFill = v; }),
      colorRow('Màu nền', (r) => r.frameColor, (r, v) => { r.frameColor = v; r.frameFill = 'color'; syncAll(); }),
      sliderRow('Lề', FL.RANGES.framePad, () => D.framePad, (r) => r.framePad, (r, v) => { r.framePad = v; }),
      hint('Ảnh không đúng tỉ lệ khung sẽ nằm trọn trong khung, phần thừa được lấp bằng nền. Khung tạm ẩn khi đang cắt hoặc dùng cọ.'),
    ]));

    const reset = button('Đặt lại bố cục', () => {
      const img = curImg();
      if (!img) return;
      exitCrop(false);
      img.geo = G.defaults();
      for (const k of FL.FRAME_KEYS) img.recipe[k] = D[k];
      syncAll(); geoChanged();
    }, 'wide');
    controls.push({ sync: () => { reset.disabled = !curImg(); } });
    panel.append(el('div', { class: 'pad' }, [reset]));
  }

  /* ---------- Tab Cọ: bút xóa và làm mờ nền ---------- */
  function setTool(t) {
    if (state.tool === 'crop') exitCrop(false);
    state.tool = state.tool === t ? null : t;
    syncAll();
    scheduleRender();
    updateCursor();
  }
  function undoStroke(tool) {
    const img = curImg();
    if (!img) return;
    for (let i = img.strokes.length - 1; i >= 0; i--) {
      if (img.strokes[i].tool === tool) { img.strokes.splice(i, 1); break; }
    }
    if (tool === 'erase') img.eraseVer++;
    geoChanged();
  }
  function clearStrokes(tool) {
    const img = curImg();
    if (!img) return;
    img.strokes = img.strokes.filter((s) => s.tool !== tool);
    if (tool === 'erase') img.eraseVer++;
    geoChanged();
  }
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
      if (!found) { status('Không thấy chủ thể rõ ràng trong ảnh này. Hãy chọn vùng bằng cọ.', true); return; }
      state.detected = true;
      img.subject = found;
      img.lens.mode = 'auto';
      img.lens.invert = false;
      if (img === curImg()) rebuild();
      markThumbs();
      status('Đã nhận diện. Dùng cọ để sửa chỗ chưa đúng.');
    } catch (e) {
      status(`Không nhận diện được: ${e.message}`, true);
    } finally {
      state.detecting = false;
      syncAll();
    }
  }

  function buildBrushTab() {
    const panel = $('panel-brush');
    const bErase = button('Bút xóa', () => setTool('erase'));
    const bBlur = button('Cọ làm mờ', () => setTool('blur'));
    controls.push({ sync: () => {
      bErase.classList.toggle('on', state.tool === 'erase');
      bBlur.classList.toggle('on', state.tool === 'blur');
      bErase.disabled = bBlur.disabled = !curImg();
    } });
    panel.append(section('Cọ', true, [
      el('div', { class: 'btnRow' }, [bErase, bBlur]),
      sliderRow('Kích cỡ cọ', [1, 30], () => 6, (b) => b.size, (b, v) => { b.size = v; }, { target: () => state.brush, after: updateCursor }),
      hint('Bấm lại nút cọ để tắt. Lăn chuột để thu phóng, giữ phím cách rồi kéo để dời ảnh. Phím [ và ] đổi cỡ cọ, Ctrl+Z hoàn tác nét vừa tô.'),
    ]));

    panel.append(section('Bút xóa', true, [
      el('div', { class: 'btnRow' }, [button('Hoàn tác nét', () => undoStroke('erase')), button('Bỏ hết nét xóa', () => clearStrokes('erase'))]),
      hint('Tô lên chi tiết cần xóa; vùng tô được lấp bằng màu xung quanh. Hợp với chi tiết nhỏ trên nền đơn giản (trời, tường, da, mặt nước). Trên nền nhiều hoạ tiết sẽ để lại vệt mờ.'),
    ]));

    const subBtns = [button('Tô vùng mờ', () => { state.brush.sub = false; syncAll(); }), button('Xoá bớt vùng', () => { state.brush.sub = true; syncAll(); })];
    controls.push({ sync: () => { subBtns[0].classList.toggle('on', !state.brush.sub); subBtns[1].classList.toggle('on', state.brush.sub); } });
    const detectBtn = button('Tự nhận diện chủ thể', detectSubject, 'primary wide');
    controls.push({ sync: () => {
      detectBtn.disabled = !curImg() || state.busy || !!state.detecting;
      detectBtn.textContent = state.detecting ? 'Đang nhận diện…' : 'Tự nhận diện chủ thể';
    } });
    panel.append(section('Làm mờ nền', true, [
      detectBtn,
      selectRow('Chọn vùng', { auto: 'Chủ thể nhận diện được', brush: 'Tô bằng cọ', center: 'Giữ rõ vùng giữa ảnh' }, (l) => l.mode, (l, v) => {
        l.mode = v;
        if (v === 'auto' && !curImg().subject) detectSubject();
      }, { target: lensOf, after: geoChanged }),
      sliderRow('Độ mờ', [0, 100], () => 60, (l) => l.amt, (l, v) => { l.amt = v; }, { target: lensOf }),
      sliderRow('Cỡ vùng giữa', [0, 100], () => 50, (l) => l.size, (l, v) => { l.size = v; }, { target: lensOf }),
      el('div', { class: 'btnRow' }, subBtns),
      checkRow('Đảo vùng mờ', () => lensOf() && lensOf().invert, (v) => { if (lensOf()) lensOf().invert = v; }, onChange),
      checkRow('Hiện vùng mờ màu đỏ khi đang tô', () => state.brush.show, (v) => { state.brush.show = v; }, scheduleRender),
      el('div', { class: 'btnRow' }, [button('Hoàn tác nét', () => undoStroke('blur')), button('Bỏ hết vùng mờ', () => clearStrokes('blur'))]),
      hint('Nhận diện xong mà còn sai: bật "Cọ làm mờ", chọn "Tô vùng mờ" để làm mờ thêm hoặc "Xoá bớt vùng" để giữ rõ lại.'),
      ...(FL.detect.available() ? [] : [note('Mở app bằng Mo_Film_Lab.bat để dùng nhận diện.')]),
    ]));
  }

  /* Con trỏ cọ */
  let lastPointer = null;
  function brushDisplayDiameter() {
    if (!state.src || !state.m || !engine.width) return 0;
    const rect = $('view').getBoundingClientRect();
    return state.brush.size / 100 * Math.max(state.src.width, state.src.height) * G.scaleOf(state.m) * (rect.width / engine.width);
  }
  function updateCursor() {
    const vp = $('viewport');
    const tooling = (state.tool === 'erase' || state.tool === 'blur') && !state.space;
    vp.classList.toggle('tool', tooling);
    vp.classList.toggle('pan', !tooling);
    if (!tooling || !lastPointer) return;
    const r = vp.getBoundingClientRect();
    const c = $('brushCursor').style;
    const d = brushDisplayDiameter();
    c.left = `${lastPointer.x - r.left}px`; c.top = `${lastPointer.y - r.top}px`;
    c.width = c.height = `${d}px`;
  }

  /* ---------- Thao tác chuột trên vùng xem: cọ, crop, kéo ảnh ---------- */
  let drag = null;
  function toSource(e) {
    const r = $('view').getBoundingClientRect();
    const cx = (e.clientX - r.left) / r.width * engine.width;
    const cy = (e.clientY - r.top) / r.height * engine.height;
    const [sx, sy] = G.apply(G.invert(state.m), cx, cy);
    return [sx / state.src.width, sy / state.src.height];
  }
  function drawPaint() {
    const p = $('paint'), ctx = p.getContext('2d');
    ctx.clearRect(0, 0, p.width, p.height);
    if (!drag || drag.kind !== 'stroke') return;
    ctx.strokeStyle = drag.sub ? 'rgba(80,160,255,.5)' : 'rgba(255,80,60,.5)';
    ctx.lineWidth = drag.dia;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(drag.disp[0], drag.disp[1]);
    if (drag.disp.length === 2) ctx.lineTo(drag.disp[0] + 0.01, drag.disp[1]);
    for (let i = 2; i < drag.disp.length; i += 2) ctx.lineTo(drag.disp[i], drag.disp[i + 1]);
    ctx.stroke();
  }

  /* Hai ngón: thu phóng và dời ảnh, huỷ nét cọ đang vẽ dở */
  const touches = new Map();
  let pinch = null;
  function pinchState() {
    const [a, b] = [...touches.values()], r = $('viewport').getBoundingClientRect();
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2 - r.left - r.width / 2, y: (a.y + b.y) / 2 - r.top - r.height / 2 };
  }

  function onPointerDown(e) {
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        if (drag && drag.kind === 'charm') collage.pointerUp();
        drag = null;
        drawPaint();
        pinch = pinchState();
      }
      if (touches.size > 1) { e.preventDefault(); return; }
      lastPointer = { x: e.clientX, y: e.clientY };
      updateCursor();
    }
    if (!curImg() || state.busy || (e.button !== 0 && e.button !== 1)) return;
    const vp = $('viewport');
    const handle = e.target.closest ? e.target.closest('#cropBox') : null;
    if (state.tool === 'crop' && handle && e.button === 0) {
      drag = { kind: 'crop', h: e.target.dataset.h || 'move', x: e.clientX, y: e.clientY, d0: { ...state.cropDraft }, rect: $('wrap').getBoundingClientRect() };
    } else if ((state.tool === 'erase' || state.tool === 'blur') && e.button === 0 && !state.space && state.tab !== 'collage') {
      const wr = $('wrap').getBoundingClientRect();
      drag = { kind: 'stroke', tool: state.tool, sub: state.tool === 'blur' && state.brush.sub, dia: brushDisplayDiameter(),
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
    else if (drag.kind === 'pan') {
      state.view.px = drag.px + e.clientX - drag.x;
      state.view.py = drag.py + e.clientY - drag.y;
      layoutView();
    } else if (drag.kind === 'stroke') {
      const x = e.clientX - drag.wr.left, y = e.clientY - drag.wr.top;
      const n = drag.disp.length;
      if (Math.hypot(x - drag.disp[n - 2], y - drag.disp[n - 1]) < 1.5) return;
      drag.disp.push(x, y);
      drag.pts.push(...toSource(e));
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
      if (!touches.size) { pinch = null; lastPointer = null; $('brushCursor').style.width = '0'; }
    }
    if (!drag) return;
    const d = drag;
    drag = null;
    $('viewport').classList.remove('panning');
    if (d.kind === 'charm') { collage.pointerUp(); return; }
    if (d.kind !== 'stroke') return;
    drawPaint();
    const img = curImg();
    if (!img) return;
    img.strokes.push({ tool: d.tool, sub: d.sub, r: state.brush.size / 200, pts: d.pts.map((v) => +v.toFixed(5)) });
    if (d.tool === 'erase') img.eraseVer++;
    if (d.tool === 'blur' && (img.lens.mode === 'center' || (img.lens.mode === 'auto' && !img.subject))) { img.lens.mode = 'brush'; syncAll(); }
    geoChanged();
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
  function setTab(t) {
    if (state.busy) return;
    if (state.tool === 'crop') exitCrop(false);
    if (t !== 'brush') state.tool = null;
    state.tab = t;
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
    }
    layoutView();
    updateCursor();
  }

  function syncAll() {
    for (const c of controls) c.sync();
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
    scheduleRender();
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
    vp.addEventListener('pointerleave', () => { if (!drag) { lastPointer = null; $('brushCursor').style.width = '0'; } });
    vp.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = vp.getBoundingClientRect();
      zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
    }, { passive: false });
    vp.addEventListener('dblclick', () => { if (state.tool === null) resetView(); });
    $('zoomIn').addEventListener('click', () => zoomBy(1.25, 0, 0));
    $('zoomOut').addEventListener('click', () => zoomBy(0.8, 0, 0));
    $('zoomFit').addEventListener('click', resetView);
    new ResizeObserver(layoutView).observe(vp);

    const cmp = $('btnCompare');
    cmp.addEventListener('pointerdown', () => setOriginal(true));
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) cmp.addEventListener(ev, () => setOriginal(false));
    const typing = (e) => /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox';
    window.addEventListener('keydown', (e) => {
      if (typing(e)) return;
      if (state.tab === 'collage' && !state.busy && collage.key(e)) { e.preventDefault(); return; }
      if (e.key === '\\') setOriginal(true);
      else if (e.key === ' ') { e.preventDefault(); if (!state.space) { state.space = true; updateCursor(); } }
      else if (e.key === '[' || e.key === ']') { state.brush.size = clamp(state.brush.size + (e.key === ']' ? 1 : -1), 1, 30); syncAll(); updateCursor(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && (state.tool === 'erase' || state.tool === 'blur')) { e.preventDefault(); undoStroke(state.tool); }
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
      status(`Đã áp màu, hiệu ứng và khung cho ${state.images.length} ảnh.`);
    });
    $('btnReset').addEventListener('click', () => {
      const img = curImg();
      if (!img) return;
      const fresh = FL.normalizeRecipe(null);
      for (const k of FL.FRAME_KEYS) fresh[k] = img.recipe[k];
      img.recipe = fresh;
      syncAll(); onChange();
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
      ui: { sliderRow, selectRow, colorRow, checkRow, button, section, hint, controls },
    });
    if (TOUCH) engine.maxSize = Math.min(engine.maxSize, 4096); // iPhone giới hạn canvas ~16,7 triệu điểm ảnh
    setBody(document.documentElement.dataset.body);
    loadSaved();
    buildColorTab();
    buildLayoutTab();
    buildBrushTab();
    collage.build();
    bind();
    setTab('color');
  }

  init();
})();
