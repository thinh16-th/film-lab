/* Film Lab — giao diện: danh sách ảnh, các tab công cụ, thu phóng, xuất. Tab Ghép ở collage.js. */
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
    tab: 'camera',
    framed: false,   // đang xem bản đã đặt vào khung film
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
    ref: null,       // ảnh mẫu để lấy màu: {id, name, canvas, read}
    baseCache: { key: '', canvas: null },
    paintCache: { key: '', n: 0, canvas: null },
    collage: null,   // do collage.js khởi tạo
  };
  const controls = []; // {sync()}
  let engine = null;
  /** Bộ vẽ chính; nếu bị hệ thống thu hồi thì thay canvas và dựng bộ mới. */
  function liveEngine() {
    if (engine.lost) {
      const old = engine.canvas, c = old.cloneNode(false), fresh = new FL.Engine(c);
      fresh.maxSize = Math.min(fresh.maxSize, engine.maxSize);
      old.replaceWith(c);
      engine = fresh;
      watchLost();
    }
    return engine;
  }
  const heal = () => { if (engine && engine.lost && !document.hidden) rebuild(); };
  const watchLost = () => engine.canvas.addEventListener('webglcontextlost', () => setTimeout(heal, 300));
  document.addEventListener('visibilitychange', heal);
  let collage = null;
  let shoot = null;
  /** Tab tự vẽ vùng xem riêng (Ghép), hoặc null. */
  const own = () => (state.tab === 'collage' ? collage : null);

  /* ---------- Thông báo ---------- */
  let statusTimer = 0, statusBusy = false;
  /** Màn LCD khi rảnh: cho biết ảnh đang dùng công thức nào. */
  function idleStatus() {
    if (statusBusy) return;
    const img = curImg(), s = $('status');
    const p = img && FL.presetById(img.recipe.preset), cam = img && FL.cameraById(img.recipe.cam), lut = img && !p && FL.luts.get(img.recipe.lut);
    s.classList.remove('err');
    s.textContent = !img ? 'Sẵn sàng' : cam && FL.camExact(img.recipe, cam) ? `Máy ${cam.name}` : p ? `${p.name}, ${img.recipe.strength}%` : lut ? `LUT ${lut.name}, ${img.recipe.strength}%` : isEdited(img) ? 'Công thức riêng' : 'Ảnh chưa chỉnh';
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
    if (!img || !state.src || state.busy || own()) return;
    try {
      // xem ảnh gốc: bỏ cả nét cọ, make up, tóc và kéo bóp; giữ xoay và crop để so đúng chỗ
      const shown = state.original ? { ...img, strokes: [], pieces: [], warp: null, subject: null, sel: null } : img;
      const st = buildStage(shown, state.src, { cropFull: state.tool === 'crop', cache: !state.original });
      liveEngine().setImage(st.content);
      engine.setMask(st.mask);
      state.m = st.m;
      scheduleRender();
    } catch (e) {
      status(`Không dựng được ảnh: ${e.message}`, true);
    }
  }

  /** Có vẽ khung không: ẩn khi đang dùng cọ, crop, hoặc đang đặt đèn trên ảnh. */
  const bare = () => state.tool === null && state.tab !== 'light';
  function scheduleRender() {
    if (state.raf || state.busy || own()) return;
    state.raf = requestAnimationFrame(() => {
      state.raf = 0;
      const img = curImg();
      if (state.busy || !img || !state.src || own()) return;
      const styled = img.recipe.frameStyle !== 'none';
      if (engine.lost) { rebuild(); if (engine.lost) return; }
      if (!engine.ready) { scheduleRender(); return; } // vừa mở trang, bộ màu còn đang biên dịch: không đứng chờ
      engine.render(img.recipe, {
        original: state.original,
        noFrame: !bare() || styled,
        stamp: state.tool === 'crop' ? null : stampOf(img, bare()),
        lens: { ...img.lens, show: state.tool === 'blur' && state.brush.show },
      });
      state.framed = styled && bare(); // xem ảnh gốc vẫn giữ khung để so đúng chỗ
      document.body.classList.toggle('framed', state.framed);
      if (state.framed) { drawFrame($('frameView'), img, 2000); if (!fontsOk.has(img.recipe.frameStyle)) loadFrameFonts(img.recipe.frameStyle).then(scheduleRender); }
      layoutView();
    });
  }

  /* ---------- Khung film và dấu ngày ---------- */
  /** Giờ chụp của ảnh, hoặc ngày user tự chọn. */
  function dateOf(img) {
    const m = /^(\d{4})-(\d\d)-(\d\d)(?: (\d\d):(\d\d))?$/.exec(img.recipe.stampDate);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : img.shot.getHours(), m[5] ? +m[5] : img.shot.getMinutes()) : img.shot;
  }
  const stampCache = new Map(); // khoá -> dấu ngày; giữ vài cái gần nhất
  /** framed: ảnh sẽ vào khung che bớt mép, nên ngày phải nằm trong phần còn thấy. */
  function stampOf(img, framed) {
    const q = img.recipe;
    if (q.stampFmt === 'none') return null;
    const area = framed && q.frameStyle !== 'none' ? FL.frames.layout(q.frameStyle, engine.width, engine.height, { pad: q.framePad, fit: q.frameFit, shift: q.frameShift }).crop : null;
    const key = [JSON.stringify(area), q.stampFmt, q.stampColor, q.stampPos, +dateOf(img), engine.width, engine.height].join();
    if (!stampCache.has(key)) {
      if (stampCache.size > 5) stampCache.clear();
      stampCache.set(key, FL.stamp.make(q, dateOf(img), engine.width, engine.height, area));
    }
    return stampCache.get(key);
  }
  const fontsOk = new Set();
  const loadFrameFonts = (id) => Promise.all(FL.frames.fonts(id).map((f) => document.fonts.load(f, 'aăâđêôơưậệộẢ1').catch(() => {}))).then(() => { fontsOk.add(id); });
  function frameMeta(img) {
    const q = img.recipe, p = FL.presetById(q.preset), show = q.frameExif === 'on', day = img.exif.date ? img.exif.date.slice(0, 10).split('-').reverse().join('.') : '';
    return { paper: q.frameColor, text: q.frameText, label: p ? p.name.toUpperCase() : 'FILM LAB', n: state.images.indexOf(img) + 1, mono: FL.effective(q).saturation <= -99,
      lines: [q.frameText || (show ? FL.cameraName(img.exif) : ''), show ? [FL.exposureLine(img.exif), day].filter(Boolean).join('   ') : ''] };
  }
  /** Đặt ảnh engine vừa vẽ vào khung, vẽ lên canvas c. */
  function drawFrame(c, img, maxSize) {
    const q = img.recipe, L = FL.frames.layout(q.frameStyle, engine.width, engine.height, { pad: q.framePad, fit: q.frameFit, shift: q.frameShift, maxSize });
    if (c.width !== L.W || c.height !== L.H) { c.width = L.W; c.height = L.H; }
    FL.frames.draw(c.getContext('2d'), engine.canvas, L, q.frameStyle, frameMeta(img));
  }

  /* ---------- Hoàn tác cho filter, chỉnh, chất liệu, khung, bố cục (nét cọ có hoàn tác riêng) ---------- */
  const HIST_MAX = 60;
  const snap = (img) => JSON.stringify({ recipe: img.recipe, geo: img.geo, match: img.match || null });
  let histTimer = 0, histFor = null;
  /** Ghi một bước nếu có gì đổi. */
  function commit(img) {
    const h = img.hist, now = snap(img);
    if (h.list[h.at] === now) return;
    h.list.splice(h.at + 1, Infinity, now);
    if (h.list.length > HIST_MAX) h.list.shift();
    h.at = h.list.length - 1;
  }
  function flushHist() { clearTimeout(histTimer); if (histFor) { commit(histFor); histFor = null; syncHist(); } }
  /** Gọi mỗi khi chỉnh: các thay đổi liền nhau (đang kéo thanh trượt) gộp thành một bước. */
  function touchHist() {
    const img = curImg();
    if (!img) return;
    if (histFor && histFor !== img) flushHist();
    histFor = img;
    clearTimeout(histTimer);
    histTimer = setTimeout(flushHist, 450);
    syncHist();
  }
  function syncHist() {
    const img = curImg(), h = img && img.hist;
    const brush = isBrushTool();
    $('btnUndo').disabled = !h || state.busy || (brush ? !canUndoTool(img, state.tool) : h.at === 0 && histFor !== img);
    $('btnRedo').disabled = !h || state.busy || brush || h.at >= h.list.length - 1 || histFor === img;
    drawSteps(img, h, brush || state.busy);
  }
  /** Tên một bước: cái gì đã đổi so với bước trước. a, b: chuỗi do snap tạo. */
  function stepName(a, b) {
    const x = JSON.parse(a), y = JSON.parse(b), q = y.recipe;
    const keys = Object.keys(q).filter((k) => JSON.stringify(q[k]) !== JSON.stringify(x.recipe[k])), has = (list) => keys.some((k) => list.includes(k));
    const p = FL.presetById(q.preset), cam = FL.cameraById(q.cam), lut = q.lut && FL.luts.get(q.lut);
    if (keys.includes('cam')) return cam ? cam.name : 'Bỏ máy';
    if (y.match && JSON.stringify(x.match) !== JSON.stringify(y.match)) return 'Theo ảnh mẫu';
    if (keys.includes('preset') || keys.includes('lut')) return p ? p.name : lut ? lut.name : 'Bỏ filter';
    if (keys.length === 1 && LABELS[keys[0]]) return `${LABELS[keys[0]]} ${q[keys[0]]}`;
    if (keys.length === 1 && keys[0] === 'strength') return `Cường độ ${q.strength}`;
    if (!keys.length) return 'Bố cục';
    const hit = [['Chỉnh', FL.PARTS.adjust], ['Nét mờ', FL.PARTS.blur], ['Đánh đèn', FL.PARTS.light], ['Khung', FL.FRAME_KEYS], ['Chất liệu', [...FL.PARTS.texture, 'seed']]].filter((g) => has(g[1]));
    return hit.length === 1 ? hit[0][0] : 'Nhiều phần';
  }
  const stepNames = new WeakMap(); // lịch sử -> {list, names}: chỉ tính tên cho bước mới
  let stepsNow = [];
  /** Dải bước chỉnh của ảnh đang mở; bấm để về đúng bước đó. Được gọi mỗi nhịp kéo thanh nên không đổi thì thôi. */
  function drawSteps(img, h, locked) {
    const now = [h, h && h.at, h && h.list.length, h && h.list[h.list.length - 1], locked];
    if (now.every((v, i) => v === stepsNow[i])) return;
    stepsNow = now;
    const box = $('steps');
    if (!h) { box.replaceChildren(); return; }
    const old = stepNames.get(h) || { list: [], names: [] };
    const names = h.list.map((s, i) => { const k = old.list.indexOf(s); return k > 0 && i > 0 && old.list[k - 1] === h.list[i - 1] ? old.names[k] : i ? stepName(h.list[i - 1], s) : JSON.parse(s).recipe.cam === 'none' && h.list.length < HIST_MAX ? 'Gốc' : 'Ban đầu'; });
    stepNames.set(h, { list: h.list.slice(), names });
    box.replaceChildren(...names.map((text, i) => {
      const b = el('button', { text, title: i === h.at ? 'Bước đang xem' : 'Về bước này', onclick: () => travel(i - h.at) });
      if (i === h.at) b.setAttribute('aria-current', 'step');
      b.disabled = locked;
      return b;
    }));
    const on = box.children[h.at];
    if (on) box.scrollLeft = on.offsetLeft - box.offsetLeft - (box.clientWidth - on.offsetWidth) / 2;
  }
  /** Ở tab Cọ và Make up, hoàn tác là bỏ nét vừa vẽ. */
  const isBrushTool = () => !!state.tool && state.tool !== 'crop';
  const canUndoTool = (img, tool) => (tool === 'warp' ? img.warpHist.length > 0 : img.strokes.some((s) => s.tool === tool));
  function undo() { if (isBrushTool()) undoTool(state.tool); else travel(-1); }
  function travel(step) {
    const img = curImg();
    if (!img || state.busy || own() || isBrushTool()) return;
    flushHist();
    const h = img.hist;
    if (!step || h.at + step < 0 || h.at + step >= h.list.length) return;
    h.at += step;
    exitCrop(false);
    setOriginal(false);
    const old = JSON.parse(h.list[h.at]);
    img.recipe = old.recipe; img.geo = old.geo; img.match = old.match;
    syncAll(); markThumbs(); rebuild();
    status(step < 0 ? 'Đã hoàn tác.' : 'Đã làm lại.');
  }

  function isEdited(img) {
    return Object.values(TAB_PARTS).some((p) => p.used(img));
  }

  /* ---------- Thu phóng và kéo ảnh ---------- */
  function viewCanvas() { return $(state.tab === 'collage' ? 'collageView' : state.framed ? 'frameView' : 'view'); }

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
    document.body.classList.toggle('zoomed', state.view.zoom > 1.001);
    $('zoomLabel').textContent = `${Math.round(state.view.zoom * 100)}%`;
    updateCropBox();
    if (collage) collage.placeBox();
    placeHairBox();
    placeLamps();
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
  /** Đọc một file ảnh thành mục trong danh sách. */
  /** first: sẽ mở ngay, nên giữ ảnh đã giải mã ở img.bmp cho select dùng. light: chỉ để vẽ ra một lần (tab Chụp): giữ ảnh đã giải mã ở img.bmp, bỏ ảnh nhỏ và lịch sử. */
  async function makeImage(f, light, first) {
    const bmp = await toBitmap(f, { imageOrientation: 'from-image' });
    const side = Math.min(bmp.width, bmp.height), tc = makeCanvas(light ? 1 : 168, light ? 1 : 168), tx = tc.getContext('2d', { willReadFrequently: true }); // vẽ bằng CPU: đọc ra ngay, không phải chờ GPU
    tx.imageSmoothingQuality = 'high';
    if (!light) tx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 168, 168);
    const exif = f.type === 'image/jpeg' ? FL.readExif(await f.slice(0, 262144).arrayBuffer()) : {};
    const shot = exif.date ? new Date(exif.date.replace(' ', 'T')) : new Date(f.lastModified);
    const img = {
      thumb: light ? '' : tc.toDataURL('image/jpeg', 0.85),
      file: f, name: f.name, url: URL.createObjectURL(f),
      recipe: FL.normalizeRecipe(null), w: bmp.width, h: bmp.height,
      geo: G.defaults(), strokes: [], eraseVer: 0,
      subject: null,             // vùng chủ thể do model nhận diện, theo toạ độ ảnh gốc
      sel: null,                 // vùng chọn đã gộp, dựng lại khi null
      pieces: [],                // mẫu tóc đã dán
      match: null,               // {ref, full, amt}: phần Chỉnh dò theo ảnh mẫu và mức giống
      warp: null, warpHist: [],  // lưới kéo bóp và các bước để hoàn tác
      lens: LENS(),
      exif, shot,                // thông tin chụp, chỉ đọc máy, thông số và giờ
    };
    if (light) { img.bmp = bmp; return img; }
    img.hist = freshHist(img);
    if (first) img.bmp = bmp; else bmp.close();
    return img;
  }
  const freshHist = (img) => ({ list: [snap(img)], at: 0 });

  async function addFiles(fileList) {
    const files = Array.from(fileList);
    if (!files.length) return;
    const bad = [];
    const fresh = files.filter((f) => ACCEPT.includes(f.type) || (bad.push(f.name), false)), again = [], taken = [];
    const isNew = async (file) => { // gọi lần lượt theo thứ tự file, để tấm trùng luôn là tấm sau
      const x = { file, hash: await FL.saved.fingerprint(file) }, d = FL.saved.dedupe([x], [...state.images, ...taken]);
      if (d.again.length) { again.push(...d.again); return null; }
      taken.push(x);
      return x;
    };
    // Ảnh nào xong hiện ngay ảnh đó, vẫn đúng thứ tự. Máy tính giải mã vài ảnh cùng lúc; điện thoại từng ảnh một vì ít bộ nhớ.
    const slots = [], added = [];
    let next = 0, shown = 0, opening = null, turn = Promise.resolve();
    const flush = () => {
      for (; shown in slots; shown++) {
        const img = slots[shown];
        if (!img) continue;
        state.images.push(img);
        added.push(img);
        appendThumb(img);
        if (state.cur < 0) opening = select(state.images.length - 1); // đang chỉnh ảnh khác thì để yên
        else if (img.bmp) { img.bmp.close(); img.bmp = null; }
      }
    };
    const lane = async () => {
      while (next < fresh.length) {
        const k = next++, f = fresh[k], mine = turn = turn.then(() => isNew(f)), x = await mine;
        let img = null;
        if (x) try { img = await makeImage(f, false, k === 0 && state.cur < 0); img.hash = x.hash; } catch (e) { bad.push(f.name); }
        slots[k] = img; // chỉ điền khi xong hẳn: flush dừng ở ô còn thiếu
        flush();
      }
    };
    await Promise.all(Array.from({ length: TOUCH ? 1 : 3 }, lane));
    await opening;
    const here = (x) => state.images.includes(x);
    if (state.tab === 'collage') collage.added([...again, ...added].filter(here)); // ảnh đã nạp sẵn vẫn được đưa vào ô
    const dup = again.length ? `Bỏ qua ${again.length} ảnh trùng, đã có trong danh sách.` : '', n = added.length;
    if (bad.length) status(`Bỏ qua ${bad.length} file không đọc được: ${bad.slice(0, 3).join(', ')}${bad.length > 3 ? '…' : ''}${dup ? `. ${dup}` : ''}`, true);
    else status([n || !dup ? `Đã nạp ${n} ảnh.` : '', dup].filter(Boolean).join(' '));
  }

  /** from: ảnh đã giải mã sẵn, nếu có thì chỉ thu nhỏ chứ không đọc lại file. */
  async function decode(img, maxSide, from) {
    const k = Math.min(1, maxSide / Math.max(img.w, img.h));
    const opts = { imageOrientation: 'from-image' };
    if (k < 1) {
      opts.resizeWidth = Math.max(1, Math.round(img.w * k));
      opts.resizeHeight = Math.max(1, Math.round(img.h * k));
      opts.resizeQuality = 'high';
    }
    if (from) { if (k === 1) return from; try { return await createImageBitmap(from, { ...opts, imageOrientation: 'none' }); } catch (e) { /* Safari cũ: đọc lại file */ } }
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
    flushHist();
    setOriginal(false);
    state.cur = i;
    const img = curImg();
    document.body.classList.toggle('has-image', !!img);
    markThumbs();
    if (!img) { state.sug = null; $('imgInfo').textContent = ''; syncAll(); return; }
    $('imgInfo').textContent = `${img.name} · ${img.w}×${img.h}`;
    try {
      const ready = img.bmp, side = Math.min(PREVIEW_MAX, engine.maxSize);
      img.bmp = null;
      const bmp = await decode(img, side, ready);
      if (ready && ready !== bmp) ready.close();
      if (token !== selectToken) { bmp.close(); return; }
      if (state.src) state.src.close();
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
      drawThumbs();
    } catch (e) {
      status(`Không mở được ${img.name}: ${e.message}`, true);
    }
  }

  function removeImage(i) {
    if (state.busy) return;
    const [gone] = state.images.splice(i, 1);
    URL.revokeObjectURL(gone.url);
    collage.forget(gone);
    if (histFor === gone) histFor = null;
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

  function thumbNode(img) {
    const open = () => onThumb(state.images.indexOf(img));
    return el('div', { class: 'thumb', role: 'button', tabindex: '0', title: img.name,
      onclick: open,
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } } }, [
      el('img', { src: img.thumb, alt: img.name, draggable: 'false' }),
      el('button', { class: 'rm', title: 'Bỏ ảnh này', 'aria-label': `Bỏ ${img.name}`, text: '×',
        onclick: (e) => { e.stopPropagation(); removeImage(state.images.indexOf(img)); } }),
    ]);
  }
  function appendThumb(img) { $('thumbs').append(thumbNode(img)); countThumbs(); }
  function renderThumbs() { $('thumbs').replaceChildren(...state.images.map(thumbNode)); countThumbs(); }
  function countThumbs() {
    $('count').textContent = `${state.images.length} ảnh`;
    $('count').classList.toggle('many', state.images.length > 1);
    markThumbs();
  }

  const marks = []; // cập nhật dấu "đã chỉnh" và các nút xoá riêng
  function syncParts() {
    for (const f of marks) f();
    const img = curImg();
    for (const b of document.querySelectorAll('.tab')) b.classList.toggle('used', !!img && !!TAB_PARTS[b.dataset.tab] && TAB_PARTS[b.dataset.tab].used(img));
    for (const g of document.querySelectorAll('#groups button')) g.classList.toggle('used', !!document.querySelector(`.tab.used[data-group="${g.dataset.group}"]`));
  }
  function markThumbs() {
    idleStatus();
    syncParts();
    const inCollage = state.tab === 'collage';
    [...$('thumbs').children].forEach((t, i) => {
      const img = state.images[i];
      t.classList.toggle('sel', inCollage ? state.collage.sel.includes(img) : i === state.cur);
      const at = inCollage ? state.collage.sel.indexOf(img) : -1, mark = at >= 0 ? String(at + 1) : !inCollage && isEdited(img) ? 'dot' : '';
      if ((t.dataset.mark || '') === mark) return; // gọi mỗi nhịp kéo thanh: không đổi thì không đụng vào trang
      t.dataset.mark = mark;
      t.querySelectorAll('.dot, .order').forEach((n) => n.remove());
      if (mark) t.append(at >= 0 ? el('span', { class: 'order', text: mark }) : el('span', { class: 'dot', title: 'Đã chỉnh' }));
    });
  }

  /* ---------- Thành phần bảng chỉnh ---------- */
  function onChange() {
    setOriginal(false);
    touchHist();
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
    camera: { used: (i) => i.recipe.cam !== 'none', clear: (i) => clearCamera(i.recipe) },
    filter: { used: (i) => i.recipe.preset !== 'none' || !!i.recipe.lut, clear: (i) => FL.resetKeys(i.recipe, FL.PARTS.filter) },
    adjust: { used: (i) => FL.keysChanged(i.recipe, FL.PARTS.adjust), clear: (i) => { FL.resetKeys(i.recipe, FL.PARTS.adjust); i.match = null; } },
    texture: { used: (i) => TEXTURE_ON(i.recipe), clear: (i) => FL.resetKeys(i.recipe, FL.PARTS.texture) },
    brush: { used: (i) => TAB_MODES.brush.some((t) => toolUsed(i, t)), clear: () => TAB_MODES.brush.forEach(clearTool) },
    makeup: { used: (i) => TAB_MODES.makeup.some((t) => toolUsed(i, t)), clear: () => TAB_MODES.makeup.forEach(clearTool) },
    blur: { used: (i) => i.recipe.blurType !== 'none', clear: (i) => FL.resetKeys(i.recipe, FL.PARTS.blur) },
    light: { used: (i) => i.recipe.lightType !== 'none', clear: (i) => FL.resetKeys(i.recipe, FL.PARTS.light) },
    frame: { used: (i) => FL.keysChanged(i.recipe, FL.FRAME_KEYS), clear: (i) => FL.resetKeys(i.recipe, FL.FRAME_KEYS) },
    layout: { used: (i) => !G.isIdentity(i.geo), clear: (i) => { exitCrop(false); i.geo = G.defaults(); } },
  };
  const TEXTURE_ON = (r) => r.texType !== 'none' || ['grainAmt', 'halAmt', 'vignette', 'dust', 'soft', 'aberr', 'flash', 'leak', 'lofi'].some((k) => r[k] > 0);

  function panelHead(panel, tab, title, clearText) {
    const b = button('', () => {
      const img = curImg();
      if (!img) return;
      TAB_PARTS[tab].clear(img);
      syncAll();
      geoChanged();
    }, 'small clear');
    marks.push(() => { b.disabled = !curImg() || !TAB_PARTS[tab].used(curImg()); });
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>';
    b.append(el('span', { text: clearText }));
    b.setAttribute('aria-label', clearText);
    b.title = `Đưa phần ${title} về gốc, các phần khác giữ nguyên`;
    panel.append(el('div', { class: 'panelHead quick' }, [el('h2', { text: title }), b]));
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
      let was = '';
      const back = el('button', { class: 'back', text: 'Về gốc', 'aria-label': `Đưa ${p.title} về gốc`, onclick: () => { const i = curImg(); if (i) { p.reset(i); syncAll(); } } });
      marks.push(() => {
        const img = curImg(), on = !!img && p.changed(img), v = img && p.value ? p.value(img) : 0;
        if (was === `${on}${v}`) return;
        was = `${on}${v}`;
        back.style.visibility = on ? 'visible' : 'hidden';
        btn.classList.toggle('changed', on);
        if (!p.value) return;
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

  const LABELS = {}; // tên thanh trượt, để gọi tên bước trong lịch sử
  const param = (key, label, kind) => (LABELS[key] = label, sliderRow(label, FL.RANGES[key], () => FL.DEFAULT_RECIPE[key], (r) => r[key], (r, v) => { r[key] = v; }, { kind }));
  /** Mục gắn với một nhóm trường của công thức. */
  const recipePage = (title, keys, nodes, main, more) => ({ title, nodes,
    changed: (i) => FL.keysChanged(i.recipe, keys),
    reset: (i) => { FL.resetKeys(i.recipe, keys); onChange(); },
    ...(main ? { value: (i) => i.recipe[main] } : {}), ...(more || {}) });

  /* ---------- Ảnh thu nhỏ của chính ảnh đang mở, cho filter, máy ảnh và khung ---------- */
  const THUMB = 132, CARD = 200;
  let thumbEngine = null;
  const jobs = {}; // tab -> {tiles: () => [...{btn, canvas}], source(src) -> canvas, paint(tile, source), done, from}
  function shrink(src, w, h, square) {
    const c = makeCanvas(w, h), ctx = c.getContext('2d'), side = Math.min(src.width, src.height);
    ctx.imageSmoothingQuality = 'high';
    if (square) ctx.drawImage(src, (src.width - side) / 2, (src.height - side) / 2, side, side, 0, 0, w, h); else ctx.drawImage(src, 0, 0, w, h);
    return c;
  }
  /* Chỉ vẽ ô đang thấy hoặc sắp cuộn tới; 161 ô filter mà màn hình chỉ thấy một phần nhỏ. */
  let near = [], nearTimer = 0;
  const tileOf = new WeakMap(); // nút -> ô
  const sight = new IntersectionObserver((list) => {
    for (const e of list) if (e.isIntersecting) { sight.unobserve(e.target); near.push(tileOf.get(e.target)); }
    if (near.length && !nearTimer) paintNear();
  }, { rootMargin: '300px', scrollMargin: '300px' });
  /** Bắt đầu vẽ ảnh mẫu cho tab đang mở. Gọi khi đổi ảnh, đổi tab, hoặc có ô mới. */
  function drawThumbs() {
    const job = jobs[state.tab], src = state.src;
    sight.disconnect();
    clearTimeout(nearTimer);
    near = []; nearTimer = 0;
    if (!src || !job) return;
    if (job.done !== src) { job.done = src; job.from = job.source(src); }
    for (const t of job.tiles()) if (t.drawn !== src) { tileOf.set(t.btn, t); sight.observe(t.btn); }
  }
  /** Vẽ bằng engine riêng, chia nhỏ để không giật. */
  function paintNear() {
    nearTimer = 0;
    const job = jobs[state.tab], src = state.src;
    if (!src || !job || job.done !== src) return;
    const later = () => { nearTimer = setTimeout(paintNear, 30); };
    if (!engine.ready) { later(); return; } // dựng sau bộ vẽ chính thì dùng lại được phần đã biên dịch
    if (!thumbEngine || thumbEngine.lost) {
      try { thumbEngine = new FL.Engine(makeCanvas(1, 1)); } catch (e) { return; } // thiếu bộ nhớ GPU: vẫn chọn được, chỉ không có ảnh mẫu
    }
    if (!thumbEngine.ready) { later(); return; }
    thumbEngine.setImage(job.from);
    thumbEngine.setMask(null);
    for (const t of near.splice(0, 5)) { job.paint(t, job.from); t.drawn = src; }
    if (near.length) nearTimer = setTimeout(paintNear, 0);
  }
  const fitThumb = (src) => { const k = 176 / Math.max(src.width, src.height); return shrink(src, Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k))); };
  /** Đặt ảnh nhỏ vào khung rồi vẽ gọn trong ô vuông của thẻ. */
  function paintCard(canvas, photo, q) {
    let pic = photo;
    if (q.frameStyle !== 'none') {
      const L = FL.frames.layout(q.frameStyle, photo.width, photo.height, { pad: q.framePad, fit: q.frameFit, shift: q.frameShift, maxSize: 400 });
      pic = makeCanvas(L.W, L.H);
      FL.frames.draw(pic.getContext('2d'), photo, L, q.frameStyle, { paper: q.frameColor, text: '', lines: ['', ''], label: '', n: 1, mono: q.preset === 'trix' });
    }
    const ctx = canvas.getContext('2d'), k = (CARD - 16) / Math.max(pic.width, pic.height), w = pic.width * k, h = pic.height * k;
    ctx.fillStyle = '#5a5d60';
    ctx.fillRect(0, 0, CARD, CARD);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(pic, (CARD - w) / 2, (CARD - h) / 2, w, h);
  }

  /** Dải nhóm + dải ô; điện thoại bấm tên nhóm để nhảy tới. */
  function tileStrip(panel) {
    const chips = el('div', { class: 'catChips' }), strip = el('div', { class: 'filters' });
    const jump = (node, b) => {
      panel.classList.remove('show-mine', 'show-ref');
      for (const c of chips.children) c.setAttribute('aria-pressed', c === b ? 'true' : 'false');
      const left = node.offsetLeft - strip.offsetLeft - 12;
      strip.scrollTo({ left, behavior: Math.abs(left - strip.scrollLeft) < strip.clientWidth * 2 ? 'smooth' : 'instant' }); // nhóm ở xa thì nhảy thẳng, cuộn mượt mất vài giây
    };
    const group = (name, btns) => {
      const g = el('div', { class: 'fgroup' }, [el('div', { class: 'catTitle', text: name }), ...btns]);
      const b = el('button', { class: 'chip', text: name, onclick: () => jump(g, b) });
      chips.append(b);
      strip.append(g);
      return { g, b };
    };
    return { chips, strip, group };
  }

  /* ---------- Tab Máy ảnh ---------- */
  function clearCamera(q) {
    for (const p of Object.keys(FL.CAM_PARTS)) FL.setCamPart(q, null, p, false);
    q.cam = 'none';
  }
  function shuffle() {
    const q = recipe();
    if (!q) return;
    let n = q.seed;
    while (n === q.seed) n = 1 + Math.floor(Math.random() * 999);
    q.seed = n;
    syncAll(); onChange();
  }
  /** Nút đổi vị trí ngẫu nhiên của hạt, bụi, vệt sáng; không đổi màu hay độ mạnh. */
  function shuffleBtn() {
    const b = button('Ngẫu nhiên ⟳', shuffle, 'small');
    b.title = 'Đổi vị trí hạt, bụi và vệt lọt sáng; giữ nguyên màu và độ mạnh';
    marks.push(() => { const q = recipe(); b.disabled = !q || !(q.grainAmt || q.dust || q.leak); });
    return b;
  }
  function buildCameraTab() {
    const panel = $('panel-camera'), cards = [];
    panelHead(panel, 'camera', 'Máy film', 'Bỏ máy');
    const pick = (cam) => {
      const q = recipe();
      if (!q || (!cam && q.cam === 'none')) return; // chưa dùng máy nào: không xoá những gì user tự chọn
      if (cam) FL.applyCamera(q, cam); else clearCamera(q);
      syncAll(); onChange();
    };
    const card = (cam) => {
      const canvas = makeCanvas(CARD, CARD), b = el('button', { class: 'tile cam', title: cam ? cam.line : 'Không dùng máy', onclick: () => pick(cam) }, [el('div', { class: 'shot' }, [canvas]), el('b', { text: cam ? cam.name : 'Không máy' }), el('span', { text: cam ? cam.line : 'Ảnh như cũ' })]);
      const box = cam ? cam.body.c : '#8b8271', lin = [1, 3, 5].map((i) => (parseInt(box.slice(i, i + 2), 16) / 255) ** 2.2);
      b.style.cssText = `--box:${box};--stripe:${cam ? cam.body.t : '#cdc4b0'};--on-box:${lin[0] * 0.21 + lin[1] * 0.72 + lin[2] * 0.07 > 0.18 ? '#1a1714' : '#fffaf0'}`; // chữ trên nắp: chọn màu tương phản hơn
      if (cam) b.firstChild.insertAdjacentHTML('beforeend', FL.cameraSvg(cam));
      cards.push({ cam, canvas, btn: b });
      return b;
    };
    const { chips, strip, group } = tileStrip(panel);
    FL.CAM_CATS.forEach((c, i) => group(c.name, [...(i ? [] : [card(null)]), ...FL.CAMERAS.filter((x) => x.cat === c.id).map(card)]));
    controls.push({ sync: () => { const q = recipe(); for (const c of cards) { c.btn.setAttribute('aria-pressed', q && q.cam === (c.cam ? c.cam.id : 'none') ? 'true' : 'false'); c.btn.disabled = !q; } } });

    // Máy đang dùng gồm những gì: bấm để bỏ hoặc lấy lại từng phần
    const parts = el('div', { class: 'camParts' }), btns = Object.entries(FL.CAM_PARTS).map(([id, p]) => {
      const b = el('button', { class: 'chip', onclick: () => {
        const q = recipe(), cam = q && FL.cameraById(q.cam);
        if (!cam) return;
        FL.setCamPart(q, cam, id, !FL.camPartOn(q, id));
        syncAll(); onChange();
      } });
      parts.append(b);
      return [id, p, b];
    });
    const mix = shuffleBtn(), tip = note('Chọn một máy, rồi bật tắt từng phần ở đây.');
    parts.append(mix, tip);
    marks.push(() => {
      const q = recipe(), cam = q && FL.cameraById(q.cam);
      tip.style.display = cam ? 'none' : '';
      mix.style.display = cam ? '' : 'none';
      for (const [id, p, b] of btns) {
        if (!cam) { b.style.display = 'none'; continue; }
        const f = FL.presetById(q.preset), on = FL.camPartOn(q, id);
        b.style.display = FL.camHasPart(cam, id) ? '' : 'none';
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.textContent = id === 'look' && f ? f.name : id === 'frame' && q.frameStyle !== 'none' ? FL.frames.STYLES[q.frameStyle].name : p.name;
        b.title = on ? 'Bấm để bỏ phần này' : 'Bấm để lấy lại phần này';
      }
    });
    jobs.camera = { tiles: () => cards, source: fitThumb, paint: (t) => {
      const q = FL.normalizeRecipe({ v: 2 });
      if (t.cam) FL.applyCamera(q, t.cam);
      const stamp = FL.stamp.make({ ...q }, curImg().shot, thumbEngine.width, thumbEngine.height, q.frameStyle === 'none' ? null : FL.frames.layout(q.frameStyle, thumbEngine.width, thumbEngine.height, { pad: q.framePad, fit: q.frameFit }).crop);
      thumbEngine.render(q, { noFrame: true, stamp });
      paintCard(t.canvas, thumbEngine.canvas, q);
    } };
    panel.append(chips, parts, strip, hint('Mỗi máy gồm màu film, chất liệu, khung và dấu ngày. Chọn máy không cắt ảnh gốc và không đụng phần Chỉnh; đổi tiếp ở các tab khác được. Riêng khung lấy liền và slide có tỉ lệ cố định nên che bớt mép ảnh, đổi ở tab Khung.'));
  }

  /* ---------- Tab Filter ---------- */
  const FAV_KEY = 'filmlab.fav';
  let favs = [];
  function loadFavs() {
    try { const x = JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); favs = Array.isArray(x) ? x.filter((id) => FL.presetById(id)) : []; } catch (e) { favs = []; }
  }
  const filterTiles = []; // {id, canvas, btn}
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
    const { chips, strip, group } = tileStrip(panel);
    const none = filterTile('none', 'Ảnh gốc'), picks = [0, 1, 2, 3].map(() => filterTile('none', ''));
    group('Hợp ảnh này', [none, ...picks].map((t) => t.btn));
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

    // Yêu thích: chép ảnh mẫu từ ô cùng filter
    const fav = group('Yêu thích', []);
    const syncFavs = () => {
      for (let i = filterTiles.length - 1; i >= 0; i--) if (filterTiles[i].fav) { filterTiles[i].btn.remove(); filterTiles.splice(i, 1); }
      for (const id of favs) {
        const twin = filterTiles.find((t) => t.id === id && !t.fav), t = filterTile(id, FL.presetById(id).name);
        t.fav = true;
        t.drawn = twin.drawn;
        t.canvas.getContext('2d').drawImage(twin.canvas, 0, 0);
        fav.g.append(t.btn);
      }
      fav.g.style.display = fav.b.style.display = favs.length ? '' : 'none';
    };
    group('Nổi bật', FL.HOT.map((id) => filterTile(id, FL.presetById(id).name).btn));
    for (const cat of FL.PRESET_CATS) group(cat.name, [...FL.PRESETS.filter((p) => p.cat === cat.id), ...(cat.also || []).map(FL.presetById)].map((p) => filterTile(p.id, p.name).btn));
    syncFavs();

    // điện thoại: hai mục này thay chỗ dải ô filter
    const viewChip = (text, cls) => {
      const chip = el('button', { class: 'chip', text, onclick: () => {
        for (const c of chips.children) c.setAttribute('aria-pressed', c === chip ? 'true' : 'false');
        panel.classList.remove('show-mine', 'show-ref');
        panel.classList.add(cls);
      } });
      return chip;
    };
    chips.prepend(viewChip('Theo ảnh mẫu', 'show-ref'));
    chips.append(viewChip('Của tôi', 'show-mine'));
    const star = el('button', { class: 'btn small star', onclick: () => {
      const id = recipe().preset, i = favs.indexOf(id);
      if (i >= 0) favs.splice(i, 1); else favs.unshift(id);
      try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch (e) { status('Trình duyệt không cho lưu, mục yêu thích chỉ giữ trong lần mở này.', true); }
      syncFavs(); syncAll(); drawThumbs();
      status(i >= 0 ? 'Đã bỏ khỏi Yêu thích.' : 'Đã thêm vào Yêu thích.');
    } });
    controls.push({ sync: () => {
      const q = recipe();
      for (const t of filterTiles) { t.btn.setAttribute('aria-pressed', q && q.preset === t.id && (t.id !== 'none' || !q.lut) ? 'true' : 'false'); t.btn.disabled = !q; }
      const on = !!q && favs.includes(q.preset);
      star.disabled = !q || q.preset === 'none';
      star.textContent = on ? '★' : '☆';
      star.setAttribute('aria-pressed', on ? 'true' : 'false');
      star.title = on ? 'Bỏ filter này khỏi Yêu thích' : 'Thêm filter này vào Yêu thích';
      star.setAttribute('aria-label', star.title);
    } });
    const strength = el('div', { class: 'strength' }, [sliderRow('Cường độ', FL.RANGES.strength, () => 100, (q) => q.strength, (q, v) => { q.strength = v; },
      { target: () => (recipe() && (recipe().preset !== 'none' || recipe().lut) ? recipe() : null) }), star]);
    jobs.filter = { tiles: () => filterTiles, source: (src) => shrink(src, THUMB, THUMB, true), paint: (t) => {
      thumbEngine.render(FL.normalizeRecipe({ v: 2, preset: t.id }), {});
      t.canvas.getContext('2d').drawImage(thumbEngine.canvas, 0, 0);
    } };
    panel.append(chips, buildMatch(), strength, strip, buildMine(), hint('Filter chỉ đổi màu, không đụng phần Chỉnh và Chất liệu.'));
  }

  /* ---------- Theo ảnh mẫu (tính toán ở match.js) ---------- */
  let matchEngine = null, refId = 0;
  const boxed = (src, side) => { const k = Math.min(1, side / Math.max(src.width, src.height)); return shrink(src, Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k))); };
  const pixels = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  /** Chỉ phần màu của công thức: hạt, nét mờ, đèn, khung không tính vào % giống. */
  const lookOf = (q) => { const o = FL.normalizeRecipe({ v: 2 }); for (const k of [...FL.PARTS.filter, ...FL.PARTS.adjust]) o[k] = q[k]; return o; };
  /** Ghép ảnh mẫu đang chọn với một ảnh. shot(recipe) vẽ ảnh đó ở cỡ nhỏ và đọc lại điểm ảnh. */
  function pairWith(src) {
    const small = boxed(src, 96);
    if (!matchEngine || matchEngine.lost) matchEngine = new FL.Engine(makeCanvas(1, 1));
    let e = matchEngine;
    const shot = (q) => {
      if (e.lost) { if (matchEngine.lost) matchEngine = new FL.Engine(makeCanvas(1, 1)); e = matchEngine; }
      if (e.owner !== small) { e.setImage(small); e.owner = small; }
      e.render(q, { noFrame: true });
      const buf = new Uint8Array(e.width * e.height * 4);
      e.gl.readPixels(0, 0, e.width, e.height, e.gl.RGBA, e.gl.UNSIGNED_BYTE, buf);
      return buf;
    };
    const base = shot(FL.normalizeRecipe({ v: 2 })), m = FL.look.matcher(state.ref.read, base);
    return { m, shot, before: m.score(base) };
  }
  /** Bản ghép của ảnh đang mở, giữ lại để chấm % ngay khi kéo thanh trượt. */
  function currentPair() {
    if (!state.ref || !state.src) return null;
    const c = state.pair;
    if (!c || c.src !== state.src || c.ref !== state.ref) state.pair = { src: state.src, ref: state.ref, ...pairWith(state.src) };
    return state.pair;
  }
  function setAdjust(img, adj) { for (const k of FL.PARTS.adjust) img.recipe[k] = clone(adj[k]); }

  async function setRef(file) {
    if (state.busy) return;
    if (!ACCEPT.includes(file.type)) { status('Ảnh mẫu phải là JPEG, PNG hoặc WebP.', true); return; }
    try {
      const bmp = await toBitmap(file, { imageOrientation: 'from-image' }), canvas = boxed(bmp, 400);
      bmp.close();
      state.ref = { id: ++refId, name: file.name || 'Ảnh mẫu', canvas, read: FL.look.read(pixels(canvas), pixels(boxed(canvas, 96))) };
    } catch (e) { status(`Không đọc được ảnh mẫu: ${e.message}`, true); return; }
    syncAll();
    if (curImg()) await runMatch();
    else status('Đã nhận ảnh mẫu. Hãy thêm ảnh của bạn để áp màu.');
  }
  async function runMatch() {
    const img = curImg();
    if (!img || !state.src || !state.ref || state.busy) return;
    setOriginal(false);
    flushHist();
    setBusy(true);
    status('Đang dò màu theo ảnh mẫu…', false, true);
    try {
      const p = currentPair(), full = await FL.look.solve(p.m, p.shot);
      FL.resetKeys(img.recipe, FL.PARTS.filter);
      setAdjust(img, full);
      img.match = { ref: state.ref.id, full, amt: 100 };
      commit(img);
      status(`Đã áp màu ảnh mẫu: giống ${p.before.total}% → ${p.m.score(p.shot(lookOf(img.recipe))).total}%.`);
    } catch (e) {
      status(`Không dò được màu: ${e.message}`, true);
    } finally {
      setBusy(false);
      markThumbs();
    }
  }
  /** Áp cả lô: dò riêng cho từng ảnh để cả bộ ra cùng tông, rồi cộng phần user tự chỉnh thêm ở ảnh đang mở. */
  async function matchAll(from) {
    const base = FL.look.at(from.match.full, from.match.amt), mine = {}, failed = [];
    for (const k of FL.PARTS.adjust) mine[k] = from.recipe[k];
    let sum = 0, n = 0;
    setBusy(true);
    try {
      for (const [i, img] of state.images.entries()) {
        if (img === from) continue;
        status(`Đang dò màu ảnh ${i + 1}/${state.images.length}…`, false, true);
        try {
          const bmp = await decode(img, 400), p = pairWith(bmp);
          bmp.close();
          const full = await FL.look.solve(p.m, p.shot);
          setAdjust(img, FL.look.move(mine, base, FL.look.at(full, from.match.amt)));
          img.match = { ref: state.ref.id, full, amt: from.match.amt };
          sum += p.m.score(p.shot(lookOf(img.recipe))).total; n++;
        } catch (e) { failed.push(img.name); }
        commit(img);
      }
    } finally {
      setBusy(false);
      markThumbs();
    }
    if (failed.length) status(`Dò được ${n} ảnh. Không dò được, đang dùng công thức của ảnh đang mở: ${failed.slice(0, 3).join(', ')}`, true);
    else status(`Đã dò riêng cho ${n} ảnh, giống ảnh mẫu trung bình ${Math.round(sum / n)}%.`);
  }

  function buildMatch() {
    const input = el('input', { type: 'file', accept: ACCEPT.join(), hidden: '' });
    input.addEventListener('change', () => { const f = input.files[0]; input.value = ''; if (f) setRef(f); });
    const pic = makeCanvas(1, 1), choose = button('Chọn ảnh mẫu', () => input.click());
    pic.className = 'refPic';
    const run = button('Áp màu ảnh mẫu', runMatch, 'primary'), off = button('Bỏ màu mẫu', () => {
      TAB_PARTS.adjust.clear(curImg());
      syncAll(); onChange();
    });
    const amt = sliderRow('Mức giống', [0, 100], () => 100, (m) => m.amt, (m, v) => {
      const now = {};
      for (const k of FL.PARTS.adjust) now[k] = recipe()[k];
      setAdjust(curImg(), FL.look.move(now, FL.look.at(m.full, m.amt), FL.look.at(m.full, v)));
      m.amt = v;
    }, { target: () => (curImg() && curImg().match) || null, after: () => { syncAll(); onChange(); } });
    const intro = note(TOUCH ? 'Chọn một ảnh có màu bạn thích, app dò ra công thức cho ảnh của bạn.' : 'Chọn hoặc dán (Ctrl+V) một ảnh có màu bạn thích, app dò ra công thức cho ảnh của bạn.');
    const total = el('b'), rows = el('div'), miss = el('p', { class: 'hint lead' });
    const table = el('div', { class: 'scores' }, [el('div', { class: 'scoreTop' }, [el('span', { text: 'Giống ảnh mẫu' }), total]), rows, miss]);
    const arrow = (a, b) => (a === b ? `${b}%` : `${a}% → ${b}%`);
    let timer = 0;
    const show = () => {
      timer = 0;
      let p = null;
      try { p = !state.busy && state.tab === 'filter' && curImg() ? currentPair() : null; } catch (e) { /* thiếu bộ nhớ GPU: không chấm điểm được */ }
      if (!p) return;
      const now = p.m.score(p.shot(lookOf(recipe()))), was = new Map(p.before.rows.map((r) => [r.id, r.pct]));
      total.textContent = arrow(p.before.total, now.total);
      rows.replaceChildren(...now.rows.map((r) => {
        const a = was.has(r.id) ? was.get(r.id) : r.pct;
        return el('div', { class: 'score', title: `Trước ${a}%, sau ${r.pct}%` }, [el('span', { text: r.name }), el('i', { style: `--a:${a}%;--b:${r.pct}%`, 'aria-hidden': 'true' }), el('span', { text: arrow(a, r.pct) })]);
      }));
      const names = p.m.missing.map((k) => FL.HSL_BANDS.find((b) => b.key === k).label.toLowerCase());
      miss.textContent = names.length ? `Ảnh mẫu không có màu ${names.join(', ')} nên không tính các màu này.` : '';
      table.style.display = '';
    };
    marks.push(() => {
      const img = curImg(), ref = state.ref;
      if (!ref || !img) table.style.display = 'none';
      else if (!timer) timer = setTimeout(show, 60);
    });
    controls.push({ sync: () => {
      const img = curImg(), ref = state.ref, vis = (n, v) => { n.style.display = v ? '' : 'none'; };
      if (ref && pic.of !== ref) { pic.width = ref.canvas.width; pic.height = ref.canvas.height; pic.getContext('2d').drawImage(ref.canvas, 0, 0); pic.of = ref; }
      vis(pic, ref); vis(intro, !ref); vis(run, ref); vis(off, img && img.match); vis(amt, img && img.match);
      choose.textContent = ref ? 'Đổi ảnh mẫu' : 'Chọn ảnh mẫu';
      choose.disabled = off.disabled = state.busy;
      run.disabled = !img || state.busy;
      run.textContent = img && img.match && ref && img.match.ref === ref.id ? 'Dò lại' : 'Áp màu ảnh mẫu';
    } });
    window.addEventListener('paste', (e) => {
      if (state.tab !== 'filter' || !e.clipboardData) return;
      const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/'));
      if (f) { e.preventDefault(); setRef(f); }
    });
    return el('div', { class: 'refBox' }, [el('h3', { text: 'Theo ảnh mẫu' }), intro,
      el('div', { class: 'refRow' }, [pic, el('div', { class: 'btnRow' }, [choose, run, off]), input]), amt, table,
      hint('Kết quả nằm ở các thanh trượt trong tab Chỉnh, sửa tiếp được; nó thay filter và phần chỉnh đang có. 100% là trùng với ảnh mẫu ở mục đó. Hai ảnh khác cảnh thì khó lên 100%. Hạt, đèn, nét mờ và khung không tính.')]);
  }

  function applyPreset(id) {
    const r = recipe();
    if (!r) return;
    if (id === 'none') FL.resetKeys(r, FL.PARTS.filter);
    else { r.preset = id; r.lut = ''; }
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
      one('temp', 'Nhiệt độ'), one('tint', 'Tông màu'), one('saturation', 'Bão hòa'), one('vibrance', 'Độ rực'), one('density', 'Đậm film'), one('burn', 'Cháy sáng'),
      one('whites', 'Trắng'), one('blacks', 'Đen'), one('clarity', 'Độ rõ nét'), one('sharp', 'Sắc nét'), one('dehaze', 'Khử mù'),
      recipePage('Đường cong', ['curve'], [buildCurve()], null, { cls: 'curve', face: ' ' }),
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
      recipePage('Bụi xước', ['dust'], [param('dust', 'Lượng bụi'), el('div', { class: 'btnRow' }, [shuffleBtn()])], 'dust'),
      recipePage('Lọt sáng', ['leak'], [param('leak', 'Độ mạnh'), el('div', { class: 'btnRow' }, [shuffleBtn()])], 'leak'),
      recipePage('Ống kính', ['soft', 'aberr'], [param('soft', 'Mềm nét'), param('aberr', 'Lệch màu mép')], 'soft'),
      recipePage('Ảnh nén', ['lofi'], [param('lofi', 'Độ vỡ'), hint('Giống máy ảnh số tí hon: ít nét, viền gắt, màu bệt theo ô.')], 'lofi'),
      recipePage('Đèn flash', ['flash'], [param('flash', 'Độ gắt'), hint('Giữa ảnh sáng lên, xung quanh tối đi như đèn gắn trên máy.')], 'flash'),
    ], { text: 'Dùng hạt và quầng hợp filter đang chọn', short: 'Theo filter', ready: () => !!recipe() && recipe().preset !== 'none', run: () => {
      const p = FL.presetById(recipe().preset);
      Object.assign(recipe(), FL.presetTexture(p));
      syncAll(); onChange();
      status(`Đã thêm chất liệu của ${p.name}.`);
    } });
  }

  /** Đường cong tông màu: chạm để thêm điểm, kéo để uốn. */
  function buildCurve() {
    const INK = { m: null, r: '#e2574c', g: '#4caf63', b: '#5b8def' }, NAME = { m: 'Chung', r: 'Đỏ', g: 'Lục', b: 'Lam' }, R = 10;
    let ch = 'm', at = -1, drag = false;
    const cv = el('canvas', { class: 'curveView', tabindex: '0', role: 'application', 'aria-label': 'Đường cong. Phím trái phải chọn điểm, lên xuống đổi độ sáng, Delete xoá điểm.' });
    const points = () => { const r = recipe(), p = r ? r.curve[ch] : []; return p.length ? p : [[0, 0], [255, 255]]; };
    const put = (p) => { const r = recipe(); if (!r) return; r.curve[ch] = FL.curvePoints(p); };
    let work = null; // điểm đang kéo, giữ nguyên số thứ tự cả khi đường về thẳng
    const draw = () => {
      const w = cv.clientWidth, h = cv.clientHeight, k = window.devicePixelRatio || 1;
      if (!w || !h) return;
      if (cv.width !== Math.round(w * k) || cv.height !== Math.round(h * k)) { cv.width = Math.round(w * k); cv.height = Math.round(h * k); }
      const c = cv.getContext('2d'), css = getComputedStyle(cv), X = (v) => R + v / 255 * (w - 2 * R), Y = (v) => h - R - v / 255 * (h - 2 * R), pts = work || points(), f = FL.curveFn(pts);
      c.setTransform(k, 0, 0, k, 0, 0);
      c.clearRect(0, 0, w, h);
      c.lineWidth = 1; c.strokeStyle = css.getPropertyValue('--seam');
      c.beginPath();
      for (let i = 0; i <= 4; i++) { const v = i * 63.75; c.moveTo(X(v), Y(0)); c.lineTo(X(v), Y(255)); c.moveTo(X(0), Y(v)); c.lineTo(X(255), Y(v)); }
      c.moveTo(X(0), Y(0)); c.lineTo(X(255), Y(255)); c.stroke();
      c.lineWidth = 2; c.strokeStyle = c.fillStyle = INK[ch] || css.color;
      c.beginPath();
      for (let v = 0; v <= 255; v += 3) c.lineTo(X(v), Y(clamp(f(v), 0, 255)));
      c.stroke();
      pts.forEach(([x, y], i) => { c.beginPath(); c.arc(X(x), Y(y), i === at ? 7 : 4.5, 0, 7); c.fill(); });
      del.disabled = !(at > 0 && at < pts.length - 1);
    };
    const from = (e) => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left - R) / (b.width - 2 * R) * 255, 255 - (e.clientY - b.top - R) / (b.height - 2 * R) * 255].map((v) => clamp(Math.round(v), 0, 255)); };
    const moveTo = (x, y) => {
      const lo = at ? work[at - 1][0] + 4 : 0, hi = at < work.length - 1 ? work[at + 1][0] - 4 : 255;
      work[at] = [clamp(x, lo, Math.max(lo, hi)), y];
      put(work); draw(); onChange();
    };
    cv.addEventListener('pointerdown', (e) => {
      if (!recipe() || state.busy) return;
      const [x, y] = from(e), b = cv.getBoundingClientRect(), reach = (p) => Math.hypot((p[0] - x) / 255 * b.width, (p[1] - y) / 255 * b.height);
      work = points().map((p) => p.slice());
      at = work.reduce((best, p, i) => (reach(p) < 24 && (best < 0 || reach(p) < reach(work[best])) ? i : best), -1);
      if (at < 0) {
        const near = work.some((p) => Math.abs(p[0] - x) < 5), last = work.length >= 16 && 'Đường cong tối đa 16 điểm.';
        if (near || last) { work = null; if (last) status(last, true); return; }
        work.push([x, y]); work.sort((p, q) => p[0] - q[0]); at = work.findIndex((p) => p[0] === x);
        put(work); onChange();
      }
      drag = true; cv.setPointerCapture(e.pointerId); cv.focus({ preventScroll: true }); draw();
    });
    cv.addEventListener('pointermove', (e) => { if (drag) moveTo(...from(e)); });
    const end = () => { if (!drag) return; drag = false; if (!recipe() || !recipe().curve[ch].length) at = -1; work = null; syncAll(); };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    const remove = () => { const p = points().slice(); if (!(at > 0 && at < p.length - 1)) return; p.splice(at, 1); at = -1; put(p); syncAll(); onChange(); };
    cv.addEventListener('keydown', (e) => {
      if (!recipe()) return;
      const n = points().length, step = e.shiftKey ? 10 : 2;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { at = clamp(at + (e.key === 'ArrowLeft' ? -1 : 1), 0, n - 1); draw(); }
      else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && at >= 0) { work = points().map((p) => p.slice()); moveTo(work[at][0], clamp(work[at][1] + (e.key === 'ArrowUp' ? step : -step), 0, 255)); work = null; syncAll(); }
      else if (e.key === 'Delete' || e.key === 'Backspace') remove();
      else return;
      e.preventDefault(); e.stopPropagation();
    });
    const tabs = Object.keys(NAME).map((k) => el('button', { class: 'btn small', text: NAME[k], onclick: () => { ch = k; at = -1; syncAll(); } }));
    const del = button('Xoá điểm', remove, 'small');
    controls.push({ sync: () => {
      const r = recipe();
      if (at >= points().length) at = -1;
      tabs.forEach((b, i) => { const k = Object.keys(NAME)[i]; b.setAttribute('aria-pressed', String(k === ch)); b.classList.toggle('changed', !!r && r.curve[k].length > 0); });
      draw();
    } });
    new ResizeObserver(draw).observe(cv); // vừa mở mục này mới có kích thước
    return el('div', { class: 'curveBox' }, [el('div', { class: 'btnRow' }, [...tabs, del]), cv]);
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
        .map(savedItem);
    } catch (e) { state.saved = []; }
  }
  function storeSaved() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state.saved)); }
    catch (e) { status('Trình duyệt không cho lưu công thức. Hãy dùng "Xuất JSON" để giữ.', true); }
  }

  /** only: các trường mà mục này thay đổi (preset Lightroom, LUT); không có thì Áp thay cả công thức. */
  function savedItem(x) {
    const only = Array.isArray(x.only) ? x.only.filter((k) => k in FL.DEFAULT_RECIPE) : [];
    return { name: x.name.trim().slice(0, 40), recipe: FL.normalizeRecipe(x.recipe), ...(only.length ? { only } : {}) };
  }
  const lackLut = (r) => !!r.lut && r.preset === 'none' && !FL.luts.has(r.lut);
  const keepItem = (item) => { const i = state.saved.findIndex((s) => s.name === item.name); if (i >= 0) state.saved[i] = item; else state.saved.push(item); };
  /** Nhập JSON của Film Lab, preset Lightroom (XMP) hoặc LUT (.cube), nhiều file một lần. */
  async function importLooks(files) {
    const bad = [], notes = [];
    let n = 0;
    for (const f of files) {
      try {
        if (f.size > 4e7) throw new Error('file quá lớn');
        const text = await f.text(), ext = (/\.([^.]+)$/.exec(f.name) || [])[1];
        if (/^cube$/i.test(ext)) {
          const c = FL.imports.parseCube(text, f.name), id = await FL.saved.fingerprint(f);
          if (!id) throw new Error('trình duyệt không tạo được mã cho LUT');
          try { await FL.imports.shelf.put({ id, ...c }); } catch (e) { notes.push(`${c.name}: không cất được, LUT chỉ dùng tới khi đóng trang.`); }
          // trùng tên với công thức khác thì đánh số, không đè
          const taken = (t) => state.saved.some((s) => s.name === t && s.recipe.lut !== id);
          let name = c.name;
          for (let i = 2; taken(name); i++) name = `${c.name.slice(0, 36)} ${i}`;
          keepItem({ name, recipe: FL.normalizeRecipe({ v: 2, lut: id }), only: FL.PARTS.filter.slice() });
          n++;
        } else if (/^(xmp|xml)$/i.test(ext) || /^\s*<|crs:/.test(text.slice(0, 2000))) {
          const x = FL.imports.parseXmp(text, f.name);
          let name = x.name;
          for (let i = 2; state.saved.some((s) => s.name === name && JSON.stringify(s.recipe) !== JSON.stringify(x.recipe)); i++) name = `${x.name.slice(0, 36)} ${i}`;
          keepItem({ name, recipe: x.recipe, only: x.only });
          if (x.missing.length) notes.push(`${name}: chưa có ${x.missing.join(', ')}.`);
          n++;
        } else {
          let data;
          try { data = JSON.parse(text); } catch (e) { throw new Error('không phải file JSON, XMP hoặc CUBE'); }
          const list = (Array.isArray(data) ? data : data && data.recipe ? [data] : []).filter((x) => x && typeof x.name === 'string' && x.name.trim());
          if (!list.length) throw new Error('không có công thức nào');
          for (const x of list) { const item = savedItem(x); keepItem(item); if (lackLut(item.recipe)) notes.push(`${item.name}: cần nhập thêm file .cube của nó.`); n++; }
        }
      } catch (e) { bad.push(`${f.name} (${e.message})`); }
    }
    if (n) { storeSaved(); renderMine(); rebuild(); }
    importNote.textContent = notes.join(' ');
    importNote.style.display = notes.length ? '' : 'none';
    if (bad.length) status(`${n ? `Đã nhập ${n}. ` : ''}Không nhập được ${bad.slice(0, 2).join('; ')}${bad.length > 2 ? '…' : ''}`, true);
    else status(`Đã nhập ${n} công thức.${notes.length ? ' Có phần chưa hỗ trợ, xem dưới danh sách.' : ' Bấm Áp để dùng.'}`);
  }

  let mineList = null, importNote = null;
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
    const importInput = el('input', { type: 'file', multiple: '', hidden: '', 'aria-label': 'File công thức, XMP hoặc CUBE' }); // không lọc đuôi: iPhone làm mờ đuôi lạ
    importInput.addEventListener('change', () => { const files = Array.from(importInput.files); importInput.value = ''; if (files.length) importLooks(files); });
    importNote = el('p', { class: 'hint lead', style: 'display:none' });
    const tools = el('div', { class: 'saveRow' }, [
      button('Xuất JSON', () => {
        if (!state.saved.length) return status('Chưa có công thức nào để xuất.', true);
        download(new Blob([JSON.stringify(state.saved, null, 2)], { type: 'application/json' }), 'filmlab_cong_thuc.json');
      }, 'small'),
      button('Nhập file', () => importInput.click(), 'small'),
      importInput,
    ]);
    renderMine();
    const box = section('Công thức của tôi', true, [
      el('div', { class: 'saveRow' }, [name, save]), mineList, importNote, tools,
      hint('Nhập file nhận JSON của Film Lab, preset Lightroom (.xmp) và LUT (.cube). Preset và LUT chỉ thay phần màu, giữ khung và hiệu ứng khác; màu preset gần giống Lightroom, không khớp hẳn. Công thức tự lưu gồm toàn bộ: máy, filter, chỉnh, chất liệu, nét mờ, khung và dấu ngày; bấm Áp sẽ thay hết các phần này của ảnh. Công thức nằm trong trình duyệt này; Xuất JSON để giữ lâu dài hoặc chuyển máy (không kèm LUT, hãy giữ file .cube).'),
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
          if (s.only) for (const k of s.only) img.recipe[k] = clone(s.recipe[k]); else img.recipe = clone(s.recipe);
          img.match = null;
          syncAll(); onChange();
          if (lackLut(img.recipe)) status(`"${s.name}" cần file .cube chưa có trên máy này. Hãy nhập lại file đó.`, true);
        }, 'small'),
        el('button', { class: 'btn small', text: 'Xoá', 'aria-label': `Xoá ${s.name}`, onclick: () => {
          state.saved.splice(i, 1); storeSaved(); renderMine();
          if (s.recipe.lut && !state.saved.some((x) => x.recipe.lut === s.recipe.lut)) FL.imports.shelf.del(s.recipe.lut).catch(() => {});
        } }),
      ]));
    });
  }

  /* ---------- Tab Bố cục: xoay, lật, nắn, crop, khung ---------- */
  const geoOf = () => (curImg() ? curImg().geo : null);
  const geoChanged = () => { touchHist(); markThumbs(); rebuild(); };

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
    if (apply && img && state.cropDraft) { img.geo.crop = { ...state.cropDraft }; touchHist(); }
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

    buildPages(panel, [
      { title: 'Cắt', face: '✂', nodes: [cropStart, cropTools], changed: (i) => cropped(i.geo), reset: (i) => { exitCrop(false); i.geo.crop = FULL(); done(); } },
      { title: 'Xoay, lật', face: '↻', nodes: [el('div', { class: 'btnRow four' }, rotBtns)], changed: (i) => i.geo.rot !== 0 || i.geo.flipH || i.geo.flipV,
        reset: (i) => { exitCrop(false); Object.assign(i.geo, { rot: 0, flipH: false, flipV: false, crop: FULL() }); done(); } },
      { title: 'Nắn thẳng', value: (i) => i.geo.angle, max: 45, nodes: [
        sliderRow('Góc', [-45, 45], () => 0, (g) => g.angle, (g, v) => { g.angle = v; }, { target: geoOf, after: geoChanged })],
        changed: (i) => i.geo.angle !== 0, reset: (i) => { i.geo.angle = 0; done(); } },
    ]);
  }

  /* ---------- Tab Nét mờ ---------- */
  const BLURS = {
    none: { name: 'Không', note: '' },
    shake: { name: 'Rung tay', note: 'Cả ảnh nhoè theo một hướng, đèn kéo thành vệt', angle: true },
    ghost: { name: 'Bóng ma', note: 'Hình rõ kèm vệt kéo phía sau, như chụp flash màn trập chậm', angle: true },
    zoom: { name: 'Phóng', note: 'Nhoè toả ra từ tâm', center: true },
    spin: { name: 'Xoáy', note: 'Nhoè xoay quanh tâm', center: true },
    soft: { name: 'Lệch nét', note: 'Mờ đều như lấy nét trượt' },
    dream: { name: 'Mơ màng', note: 'Còn nét bên dưới, phủ lớp sáng mềm' },
  };
  function buildBlurTab() {
    const panel = $('panel-blur'), D = FL.DEFAULT_RECIPE, tiles = [];
    panelHead(panel, 'blur', 'Nét mờ', 'Bỏ nét mờ');
    const now = () => BLURS[(recipe() || D).blurType];
    const box = el('div', { class: 'frames' });
    for (const [id, b] of Object.entries(BLURS)) {
      const canvas = makeCanvas(CARD, CARD);
      const btn = el('button', { class: 'tile', title: b.note || 'Không dùng nét mờ', onclick: () => { const q = recipe(); if (q) { q.blurType = id; syncAll(); onChange(); } } }, [canvas, el('span', { text: b.name })]);
      tiles.push({ id, canvas, btn });
      box.append(btn);
    }
    jobs.blur = { tiles: () => tiles, source: fitThumb, paint: (t) => {
      const q = FL.normalizeRecipe({ v: 2, blurType: t.id, blurAmt: 50 });
      thumbEngine.render(q, { noFrame: true });
      paintCard(t.canvas, thumbEngine.canvas, q);
    } };
    const info = note(''), target = { target: () => (recipe() && recipe().blurType !== 'none' ? recipe() : null) };
    const row = (key, label, o) => sliderRow(label, FL.RANGES[key], () => D[key], (q) => q[key], (q, v) => { q[key] = v; }, { ...target, ...o });
    const angle = row('blurAngle', 'Hướng'), trail = row('blurTrail', 'Vệt đèn'), cx = row('blurX', 'Tâm ngang'), cy = row('blurY', 'Tâm dọc'), keep = row('blurKeep', 'Vùng giữ rõ', { after: () => { syncAll(); onChange(); } });
    const more = [row('blurAmt', 'Độ mờ'), angle, trail, keep, cx, cy];
    controls.push({ sync: () => {
      const q = recipe(), on = !!q && q.blurType !== 'none', b = now(), show = (n, v) => { n.style.display = v ? '' : 'none'; };
      for (const t of tiles) { t.btn.setAttribute('aria-pressed', q && q.blurType === t.id ? 'true' : 'false'); t.btn.disabled = !q; }
      more.forEach((n) => show(n, on));
      show(angle, on && b.angle);
      show(cx, on && (b.center || q.blurKeep > 0)); show(cy, on && (b.center || q.blurKeep > 0));
      info.textContent = on ? b.note + '.' : 'Chọn một kiểu để làm ảnh nhoè như lúc tay rung hoặc máy đang di chuyển.';
    } });
    panel.append(el('div', { class: 'mode' }, [el('h3', { class: 'phoneHead', text: 'Kiểu nhoè' }), box, info, ...more, hint('Khác với Mờ nền ở tab Cọ: nét mờ phủ cả ảnh. "Vùng giữ rõ" để lại một vùng rõ, dời vùng đó bằng Tâm ngang và Tâm dọc. Hạt, dấu ngày và khung vẫn nét.')]));
  }

  /* ---------- Tab Đánh đèn ---------- */
  function buildLightTab() {
    const panel = $('panel-light'), D = FL.DEFAULT_RECIPE, tiles = [];
    panelHead(panel, 'light', 'Đánh đèn', 'Tắt đèn');
    const box = el('div', { class: 'frames' });
    for (const [id, name, tip] of [['none', 'Không', 'Không thêm đèn'], ...Object.entries(FL.LIGHTS).map(([k, l]) => [k, l.name, l.note])]) {
      const canvas = makeCanvas(CARD, CARD);
      const btn = el('button', { class: 'tile', title: tip, onclick: () => { const q = recipe(); if (q && q.lightType !== id) { FL.setLight(q, id); syncAll(); onChange(); } } }, [canvas, el('span', { text: name })]);
      tiles.push({ id, canvas, btn });
      box.append(btn);
    }
    jobs.light = { tiles: () => tiles, source: fitThumb, paint: (t) => {
      const q = FL.normalizeRecipe({ v: 2 });
      FL.setLight(q, t.id);
      thumbEngine.render(q, { noFrame: true });
      paintCard(t.canvas, thumbEngine.canvas, q);
    } };
    const lit = () => FL.LIGHTS[(recipe() || D).lightType];
    // "về mặc định" là về thông số của loại đèn đang chọn
    const def = (key) => { const L = lit(); return L && key in L.set ? L.set[key] : D[key]; };
    const row = (key, label, kind) => sliderRow(label, FL.RANGES[key], () => def(key), (q) => Math.round(q[key]), (q, v) => { q[key] = v; }, { kind, target: () => (lit() ? recipe() : null) });
    const amt = row('lightAmt', 'Độ sáng'), warm = row('lightWarm', 'Lạnh / ấm'), hue = row('lightHue', 'Màu đèn', 'hue'), hue2 = row('lightHue2', 'Màu đèn 2', 'hue');
    const rest = [row('lightSat', 'Độ đậm màu'), row('lightSize', 'Độ rộng'), row('lightSoft', 'Độ mềm'), row('lightDark', 'Tối xung quanh'), row('lightX', 'Đèn ngang'), row('lightY', 'Đèn dọc')];
    const two = [row('lightX2', 'Đèn 2 ngang'), row('lightY2', 'Đèn 2 dọc')];
    const info = note('');
    controls.push({ sync: () => {
      const q = recipe(), L = lit(), show = (n, v) => { n.style.display = v ? '' : 'none'; };
      for (const t of tiles) { t.btn.setAttribute('aria-pressed', q && q.lightType === t.id ? 'true' : 'false'); t.btn.disabled = !q; }
      [amt, ...rest].forEach((n) => show(n, !!L));
      show(warm, !!L && !L.hue); show(hue, !!L && !!L.hue);
      [hue2, ...two].forEach((n) => show(n, !!L && !!L.two));
      info.textContent = L ? `${L.note}. Kéo chấm tròn trên ảnh để dời đèn.` : 'Chọn một loại đèn để chiếu thêm sáng lên ảnh, rồi kéo đèn tới chỗ muốn sáng.';
      placeLamps();
    } });
    panel.append(el('div', { class: 'mode' }, [el('h3', { class: 'phoneHead', text: 'Loại đèn' }), box, info, amt, warm, hue, hue2, ...rest, ...two,
      hint('Đèn chiếu trước lớp film nên filter vẫn phủ lên trên; với filter đen trắng, đèn chỉ thêm sáng. Khung film tạm ẩn trong tab này để đặt đèn cho đúng chỗ.')]));
  }
  /** Chấm tròn trên ảnh, mỗi đèn một chấm. */
  function placeLamps() {
    const q = recipe(), lamps = q && state.tab === 'light' && !state.original ? FL.lamps(q) : [];
    document.querySelectorAll('.lamp').forEach((n, i) => {
      const l = lamps[i];
      n.style.display = l ? 'block' : 'none';
      if (!l) return;
      n.style.left = `${l.x * 100}%`;
      n.style.top = `${l.y * 100}%`;
      n.style.setProperty('--c', `rgb(${l.rgb.map((v) => Math.round(v * 255)).join()})`);
    });
  }
  function lampMove(e) {
    const q = recipe(), r = $('wrap').getBoundingClientRect(), at = (v) => Math.round(clamp(v, 0, 1) * 1000) / 10;
    q['lightX' + drag.n] = at((e.clientX - drag.dx - r.left) / r.width);
    q['lightY' + drag.n] = at((e.clientY - drag.dy - r.top) / r.height);
    placeLamps();
    onChange();
  }

  /* ---------- Tab Khung: khung film, dấu ngày, nền theo tỉ lệ ---------- */
  function textRow(label, placeholder, get, set) {
    const inp = el('input', { type: 'text', maxlength: '60', 'aria-label': label });
    inp.addEventListener('input', () => { const q = recipe(); if (q) { set(q, inp.value.replace(/\s+/g, ' ')); onChange(); } });
    controls.push({ sync: () => { const q = recipe(); inp.placeholder = placeholder(); inp.disabled = !q; if (document.activeElement !== inp) inp.value = q ? get(q) : ''; } });
    return el('div', { class: 'row' }, [el('label', { text: label }), inp]);
  }
  function buildFrameTab() {
    const panel = $('panel-frame'), D = FL.DEFAULT_RECIPE, tiles = [];
    panelHead(panel, 'frame', 'Khung', 'Bỏ khung, ngày');
    const styleOf = () => FL.frames.STYLES[(recipe() || D).frameStyle] || null;
    const show = (n, on) => { n.style.display = on ? '' : 'none'; };
    const box = el('div', { class: 'frames' });
    for (const id of FL.ENUMS.frameStyle) {
      const S = FL.frames.STYLES[id], canvas = makeCanvas(CARD, CARD);
      const btn = el('button', { class: 'tile', title: S ? S.note : 'Không khung', onclick: () => {
        const q = recipe();
        if (!q || q.frameStyle === id) return;
        q.frameStyle = id;
        q.framePad = (S && S.pad) || 0;
        q.frameShift = 0;
        if (S) q.frameAspect = 'none';
        syncAll(); onChange();
      } }, [canvas, el('span', { text: S ? S.name : 'Không khung' })]);
      tiles.push({ id, canvas, btn });
      box.append(btn);
    }
    controls.push({ sync: () => { const q = recipe(); for (const t of tiles) { t.btn.setAttribute('aria-pressed', q && q.frameStyle === t.id ? 'true' : 'false'); t.btn.disabled = !q; } } });
    jobs.frame = { tiles: () => tiles, source: fitThumb, paint: (t, from) => paintCard(t.canvas, from, { ...D, frameStyle: t.id, framePad: (FL.frames.STYLES[t.id] || {}).pad || 0 }) };

    const note = el('p', { class: 'hint lead' });
    const paper = colorRow('Màu viền', (q) => q.frameColor, (q, v) => { q.frameColor = v; });
    const wide = sliderRow('Độ rộng viền', [0, 20], () => (styleOf() && styleOf().pad) || 0, (q) => Math.min(20, q.framePad), (q, v) => { q.framePad = v; });
    const words = textRow('Chữ trên viền', () => (styleOf() && styleOf().text) || '', (q) => q.frameText, (q, v) => { q.frameText = v; });
    const fit = seg('Ảnh trong khung', { cover: 'Lấp kín ô', contain: 'Giữ trọn ảnh' }, () => (recipe() || D).frameFit, (v) => { recipe().frameFit = v; onChange(); });
    const shift = sliderRow('Dời ảnh', FL.RANGES.frameShift, () => 0, (q) => q.frameShift, (q, v) => { q.frameShift = v; });
    const info = checkRow('Ghi máy, thông số và ngày chụp', () => (recipe() || D).frameExif === 'on', (v) => { if (recipe()) recipe().frameExif = v ? 'on' : 'off'; }, onChange);
    controls.push({ sync: () => {
      const S = styleOf(), q = recipe(), id = q && q.frameStyle, card = !!S && !!S.card, img = curImg();
      show(paper, !!S); show(wide, !!S && !card); show(words, !!S && !!S.text); show(fit, card); show(shift, card && q.frameFit === 'cover'); show(info, id === 'caption');
      note.textContent = !S ? '' : id === 'caption' && q.frameExif === 'on' && !FL.cameraName(img.exif) && !FL.exposureLine(img.exif) ? 'Ảnh này không có thông tin chụp. Hãy gõ chữ bạn muốn.' : S.note + '.';
      show(note, !!S);
    } });

    const dated = [];
    const optRow = (label, key, options) => { const n = el('div', { class: 'ratio' }, [el('span', { text: label }), seg(label, options, () => (recipe() || D)[key], (v) => { recipe()[key] = v; onChange(); })]); return n; };
    dated.push(optRow('Màu', 'stampColor', { orange: 'Cam', red: 'Đỏ', green: 'Lục', white: 'Trắng' }), optRow('Góc', 'stampPos', { bl: '↙', br: '↘', tl: '↖', tr: '↗' }));
    const day = el('input', { type: 'date', 'aria-label': 'Ngày in lên ảnh' });
    day.addEventListener('change', () => { const q = recipe(); if (q && (!day.value || +day.value.slice(0, 4) >= 1900)) { q.stampDate = day.value; syncAll(); onChange(); } }); // gõ dở năm thì chưa nhận
    day.addEventListener('blur', () => syncAll());
    const auto = button('Ngày chụp', () => { recipe().stampDate = ''; syncAll(); onChange(); }, 'small');
    dated.push(el('div', { class: 'row dayRow' }, [el('label', { text: 'Ngày' }), day, auto]));
    controls.push({ sync: () => {
      const q = recipe(), on = !!q && q.stampFmt !== 'none';
      dated.forEach((n) => show(n, on));
      if (!q) return;
      if (document.activeElement !== day) day.value = FL.dayString(dateOf(curImg()));
      auto.disabled = !q.stampDate;
      auto.title = curImg().exif.date ? 'Lấy từ thông tin chụp trong ảnh' : 'Ảnh không ghi ngày chụp, dùng ngày của file';
    } });

    const film = ['frameStyle', 'frameFit', 'frameShift', 'frameText', 'frameExif', 'frameColor', 'framePad'], date = ['stampFmt', 'stampColor', 'stampPos', 'stampDate'], back = ['frameAspect', 'frameFill', 'frameColor', 'framePad'];
    const done = (keys) => (i) => { FL.resetKeys(i.recipe, keys); onChange(); };
    buildPages(panel, [
      { title: 'Khung film', face: '▣', nodes: [box, note, words, wide, shift, fit, paper, info], changed: (i) => i.recipe.frameStyle !== 'none', reset: done(film) },
      { title: 'Dấu ngày', face: '26', nodes: [seg('Kiểu ngày', { none: 'Không', dmy: "27 12 '26", ymd: "'26 12 27", time: '27 12 21:05' }, () => (recipe() || D).stampFmt, (v) => { recipe().stampFmt = v; onChange(); }, 'scroll'), ...dated], changed: (i) => FL.keysChanged(i.recipe, date), reset: done(date) },
      { title: 'Nền tỉ lệ', face: '4:5', nodes: [
        selectRow('Khung', Object.assign({ none: 'Không (giữ tỉ lệ ảnh)' }, Object.fromEntries(ASPECTS.map((a) => [a, a]))),
          (q) => q.frameAspect, (q, v) => { if (q.frameStyle !== 'none') { q.frameStyle = 'none'; q.framePad = 0; } q.frameAspect = v; syncAll(); }),
        selectRow('Nền', { blur: 'Mờ từ chính ảnh', color: 'Một màu', gradient: 'Dải màu lấy từ ảnh' },
          (q) => q.frameFill, (q, v) => { q.frameFill = v; }),
        colorRow('Màu nền', (q) => q.frameColor, (q, v) => { q.frameColor = v; q.frameFill = 'color'; syncAll(); }),
        sliderRow('Lề', FL.RANGES.framePad, () => D.framePad, (q) => q.framePad, (q, v) => { q.framePad = v; }, { target: () => (recipe() && recipe().frameAspect !== 'none' ? recipe() : null) }),
        hint('Đưa ảnh vào tỉ lệ của mạng xã hội mà không cắt; phần thừa được lấp bằng nền.')],
        changed: (i) => i.recipe.frameAspect !== 'none', reset: done(back) },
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
    if (drag.kind === 'charm') own().pointerCancel();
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
    const vp = $('viewport'), main = e.button === 0 && !state.space && !own();
    const handle = e.target.closest ? e.target.closest('#cropBox') : null;
    if (main && state.tool) setOriginal(false); // sắp vẽ: phải thấy bản đang chỉnh
    if (main && state.pick && state.src) { pickColor(e); e.preventDefault(); return; }
    const lamp = main && e.target.closest ? e.target.closest('.lamp') : null;
    if (lamp) {
      const b = lamp.getBoundingClientRect(); // giữ khoảng lệch giữa ngón tay và tâm chấm
      drag = { kind: 'lamp', n: lamp.dataset.lamp, dx: e.clientX - b.left - b.width / 2, dy: e.clientY - b.top - b.height / 2 };
    } else if (state.tool === 'crop' && handle && e.button === 0) {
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
    } else if (own() && e.button === 0 && !state.space && own().pointerDown(e)) {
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
      if (own() && own().scale(p.d / pinch.d)) { pinch = p; return; }
      state.view.px += p.x - pinch.x;
      state.view.py += p.y - pinch.y;
      zoomBy(p.d / pinch.d, p.x, p.y);
      pinch = p;
      return;
    }
    lastPointer = { x: e.clientX, y: e.clientY };
    updateCursor();
    if (!drag) return;
    if (drag.kind === 'charm') own().pointerMove(e);
    else if (drag.kind === 'piece') pieceMove(e);
    else if (drag.kind === 'lamp') lampMove(e);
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
      if (!touches.size) { if (pinch && own()) syncAll(); pinch = null; lastPointer = null; $('brushCursor').style.visibility = 'hidden'; }
    }
    if (!drag) return;
    const d = drag;
    drag = null;
    $('viewport').classList.remove('panning');
    drawLoupe();
    if (d.kind === 'charm') { own().pointerUp(); return; }
    if (d.kind === 'warp') { clearInterval(d.timer); syncAll(); geoChanged(); return; }
    if (d.kind === 'piece' || d.kind === 'lamp') { syncAll(); return; }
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
  /** how: {stamp: có in dấu ngày không, alive(): lượt vẽ này còn cần không}. Trả về null nếu không còn cần. */
  async function renderContent(img, maxSide, how) {
    const bmp = await decode(img, Math.min(Math.max(64, Math.round(maxSide)), engine.maxSize));
    try {
      if (!how.alive()) return null;
      const st = buildStage(img, bmp, {});
      liveEngine().setImage(st.content);
      engine.setMask(st.mask);
      engine.render(img.recipe, { noFrame: true, lens: img.lens, stamp: how.stamp ? stampOf(img) : null });
      return engine.canvas;
    } finally {
      bmp.close();
    }
  }

  /* ---------- Tab ---------- */
  const TAB_MODES = { brush: ['blur', 'erase'], makeup: ['paint', 'hair', 'warp'] };
  /* Điện thoại: thanh dưới có nhóm, mỗi nhóm nhớ công cụ dùng gần nhất. */
  const lastOf = { look: 'filter', fx: 'texture', fix: 'layout', mix: 'collage' };
  let lastEdit = 'filter', collageBuilt = false;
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
    const home = document.querySelector('.tab.on').dataset.group;
    document.body.dataset.group = home || '';
    if (home) { lastOf[home] = t; lastEdit = t; }
    for (const b of document.querySelectorAll('#groups button')) b.setAttribute('aria-pressed', String(b.dataset.group === home));
    for (const p of document.querySelectorAll('.panel')) p.classList.toggle('on', p.id === 'panel-' + t);
    document.body.classList.toggle('mode-collage', t === 'collage');
    document.body.classList.toggle('mode-shoot', t === 'shoot');
    const tb = document.querySelector('.tab.on'), bar = $('tabs');
    bar.scrollTo({ left: tb.offsetLeft - (bar.clientWidth - tb.offsetWidth) / 2, behavior: 'smooth' });
    state.view = { zoom: 1, px: 0, py: 0 };
    flushHist();
    collage.leave();
    if (t === 'collage' && !collageBuilt) { collageBuilt = true; collage.build(); } // 14 mẫu và phông của chúng: chỉ dựng khi cần
    if (own()) own().enter();
    else {
      syncAll();
      markThumbs();
      rebuild();
      drawThumbs();
    }
    layoutView();
    updateCursor();
    if (t === 'shoot') shoot.enter(); else shoot.leave();
  }

  function syncAll() {
    for (const c of controls) c.sync();
    syncParts();
    syncHist();
    const has = !!curImg();
    for (const id of ['btnApplyAll', 'btnReset', 'btnExportOne', 'btnExportAll', 'btnCompare']) $(id).disabled = !has || state.busy;
    if (own()) $('btnExportOne').disabled = state.busy || !own().ready();
    document.body.classList.toggle('no-collage', !!own() && !state.collage.sel.length);
    $('shutterLabel').textContent = state.tab === 'collage' ? 'Xuất ghép' : 'Xuất ảnh';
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

  /** Render một ảnh ở kích thước gốc. Trả về {blob, shrunk}. how.bmp: ảnh đã giải mã sẵn; how.peek(canvas): xem kết quả trước khi nén. */
  async function renderFull(img, ext, quality, how) {
    const out = await drawFull(img, ext, quality, how);
    return { blob: await out.blob, shrunk: out.shrunk };
  }
  /** Như renderFull nhưng xong ngay khi vẽ xong; blob là lời hứa, file còn đang nén. */
  async function drawFull(img, ext, quality, how) {
    const styled = img.recipe.frameStyle !== 'none';
    if (styled) await loadFrameFonts(img.recipe.frameStyle); // tải trước: từ lúc đọc xong ảnh phải vẽ một mạch, vì tab Chụp dùng chung bộ vẽ
    const ready = how && how.bmp;
    const bmp = ready && Math.max(ready.width, ready.height) <= engine.maxSize ? ready : await decode(img, engine.maxSize);
    if (ready && ready !== bmp) ready.close();
    try {
      const st = buildStage(img, bmp, {}), shrunk = bmp.width < img.w;
      liveEngine().setImage(st.content);
      engine.setMask(st.mask);
      bmp.close(); // đã nằm trong GPU: trả gần 50 MB trước khi vẽ và nén
      engine.render(img.recipe, { lens: img.lens, noFrame: styled, stamp: stampOf(img, true) });
      let blob;
      if (styled) {
        const c = makeCanvas(1, 1);
        drawFrame(c, img, engine.maxSize);
        if (engine.lost) throw new Error('bộ vẽ bị hệ thống thu hồi');
        if (how && how.peek) how.peek(c);
        if (state.tab !== 'shoot') rebuild();
        blob = new Promise((res, rej) => c.toBlob((b) => {
          c.width = c.height = 1; // trả vùng vẽ ngay (khung của ảnh 12 MP gần 100 MB), không đợi trình duyệt dọn
          if (b) res(b); else rej(new Error('Không tạo được file ảnh.'));
        }, MIME[ext], quality));
      } else {
        if (how && how.peek) how.peek(engine.canvas);
        blob = engine.toBlob(MIME[ext], quality); // canvas đã được chép: trả ngay bộ vẽ cho ảnh đang chỉnh
        if (state.tab !== 'shoot') rebuild();
      }
      blob.catch(() => {}); // lỗi được báo ở nơi chờ blob
      return { blob, shrunk };
    } finally {
      bmp.close();
    }
  }

  function setBusy(b) {
    state.busy = b;
    $('btnAdd').disabled = b;
    syncAll();
    if (!b) { if (own()) own().changed(false); else rebuild(); }
  }

  /* Giao ảnh cho user. Máy tính: tải ngay, ảnh nhỏ nhả ra ở khe. Điện thoại: mở khay có nút lưu,
     vì trình duyệt chỉ cho chia sẻ vào Ảnh khi user vừa bấm nút. */
  let printTimer = 0, trayItems = [], trayFresh = [], askYes = null;
  const book = FL.saved.ledger({ getItem: (k) => localStorage.getItem(k), setItem: (k, v) => localStorage.setItem(k, v) });
  /** Hỏi lại trước khi lưu thêm bản nữa. yes chạy ngay trong cú chạm, vì Safari chỉ mở bảng chia sẻ lúc đó. */
  function ask(text, label, yes) {
    askYes = yes;
    $('askText').textContent = text;
    $('askYes').textContent = label;
    $('ask').showModal();
  }
  function saveFiles(items) {
    items.forEach((x, i) => setTimeout(() => download(x.blob, x.name), i * 400));
    book.add(items.map((x) => x.hash));
  }
  function thumbOf(blob, img, done) {
    const url = URL.createObjectURL(blob);
    img.onload = () => done(url);
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  }
  /** saved: đã ghi ra folder. Trả về số ảnh chưa lưu vì đã lưu trước đó (máy tính; điện thoại thì khay tự báo). */
  async function deliver(items, saved) {
    if (!items.length) return 0;
    if (!saved) for (const x of items) x.hash = await FL.saved.fingerprint(x.blob); // tính xong trước khi hiện khay: lúc bấm Lưu không được chờ
    const { fresh, old } = saved ? { fresh: items, old: [] } : book.split(items);
    const last = (fresh.length ? fresh : items)[(fresh.length || items.length) - 1];
    const oldText = old.length > 1 ? `${old.length} ảnh này đã lưu rồi.` : old.length ? `Ảnh này đã lưu ${FL.saved.when(book.at(old[0].hash))}.` : '';
    if (TOUCH && !saved) {
      const tray = $('tray');
      trayItems = items;
      trayFresh = fresh;
      thumbOf(last.blob, tray.querySelector('img'), () => {});
      tray.querySelector('figcaption').textContent = !old.length ? (items.length > 1 ? `${items.length} ảnh đã xuất` : last.name) : fresh.length ? `${items.length} ảnh đã xuất. Bỏ qua ${old.length} ảnh đã lưu.` : `${oldText} Lưu thêm bản nữa?`;
      $('traySave').textContent = old.length && fresh.length ? `Lưu ${fresh.length} ảnh mới` : old.length ? 'Lưu thêm bản nữa' : items.length > 1 ? `Lưu ${items.length} ảnh` : 'Lưu ảnh';
      $('trayAll').textContent = `Lưu cả ${items.length}`;
      $('trayAll').style.display = old.length && fresh.length ? '' : 'none';
      if (!tray.open) tray.showModal();
      return 0;
    }
    if (!saved) saveFiles(fresh);
    if (old.length) ask(`${oldText} Lưu thêm bản nữa?`, 'Lưu thêm bản nữa', () => { saveFiles(old); status(`Đã lưu thêm ${old.length} ảnh.`); });
    if (!fresh.length) return old.length;
    const p = $('print');
    thumbOf(last.blob, p.querySelector('img'), (url) => {
      p.querySelector('span').textContent = fresh.length > 1 ? `${fresh.length} ảnh` : 'Đã xuất';
      p.classList.remove('go');
      void p.offsetWidth; // chạy lại hoạt ảnh từ đầu
      p.classList.add('go');
      clearTimeout(printTimer);
      printTimer = setTimeout(() => { p.classList.remove('go'); URL.revokeObjectURL(url); }, 3700);
    });
    return old.length;
  }
  async function saveTray(all) {
    const list = all || !trayFresh.length ? trayItems : trayFresh;
    const files = list.map((x) => new File([x.blob], x.name, { type: x.blob.type }));
    if (navigator.canShare && navigator.canShare({ files })) {
      try { await navigator.share({ files }); book.add(list.map((x) => x.hash)); closeTray(); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    saveFiles(list);
    closeTray();
  }
  function closeTray() { $('tray').close(); }

  async function exportImages(list, dirHandle) {
    if (state.tool === 'crop') exitCrop(false);
    collage.leave();
    const ext = $('fmt').value;
    const q = exportQuality();
    const names = FL.uniqueNames(list.map((img) => FL.outName(img.name, ext)));
    const failed = [], done = [];
    let shrunk = 0, last = null; // last: ảnh vừa vẽ xong, file còn đang nén
    const fail = (i, e) => failed.push(`${list[i].name} (${e.message})`);
    const finish = async () => {
      if (!last) return;
      const { i, out } = last;
      last = null;
      try {
        const blob = await out.blob;
        if (dirHandle) {
          const fh = await dirHandle.getFileHandle(names[i], { create: true });
          const w = await fh.createWritable();
          await w.write(blob);
          await w.close();
          done.splice(0, 1, { blob, name: names[i] }); // đã ghi ra folder, chỉ giữ ảnh cuối để hiện
        } else done.push({ blob, name: names[i] });
        if (out.shrunk) shrunk++;
      } catch (e) { fail(i, e); }
    };
    setBusy(true);
    try {
      for (let i = 0; i < list.length; i++) {
        status(`Đang xuất ${i + 1}/${list.length}: ${names[i]}`, false, true);
        let out = null;
        try { out = await drawFull(list[i], ext, q); } catch (e) { await finish(); fail(i, e); continue; }
        await finish(); // máy tính: ảnh trước nén trong lúc ảnh này giải mã và vẽ
        last = { i, out };
        if (TOUCH) await finish(); // điện thoại ít bộ nhớ: từng ảnh một
      }
      await finish();
    } finally {
      setBusy(false);
    }
    const skip = done.length ? await deliver(done, !!dirHandle) : 0;
    const ok = list.length - failed.length;
    if (failed.length) status(`Xuất được ${ok}/${list.length}. Lỗi: ${failed.slice(0, 2).join('; ')}`, true);
    else if (skip) status(`${ok > skip ? `Đã xuất ${ok - skip} ảnh. ` : ''}Bỏ qua ${skip} ảnh đã lưu.`);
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
    $('emptyShoot').addEventListener('click', () => setTab('shoot'));
    for (const b of document.querySelectorAll('#bodies button')) b.addEventListener('click', () => setBody(b.dataset.body));
    $('btnHelp').addEventListener('click', () => {
      const on = document.body.classList.toggle('show-help');
      $('btnHelp').setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $('traySave').addEventListener('click', () => saveTray(false));
    $('trayAll').addEventListener('click', () => saveTray(true));
    $('askYes').addEventListener('click', () => { const yes = askYes; $('ask').close(); if (yes) yes(); });
    $('askNo').addEventListener('click', () => $('ask').close());
    $('ask').addEventListener('close', () => { askYes = null; });
    $('trayClose').addEventListener('click', closeTray);
    $('tray').addEventListener('close', () => { trayItems = []; trayFresh = []; URL.revokeObjectURL($('tray').querySelector('img').src); });
    $('fmt').addEventListener('change', () => { $('fmtLabel').textContent = $('fmt').selectedOptions[0].textContent; });
    document.addEventListener('pointerdown', (e) => { if (!$('fmtBox').contains(e.target)) $('fmtBox').open = false; });
    if (!makeCanvas(1, 1).toDataURL('image/webp').startsWith('data:image/webp')) $('fmt').querySelector('[value=webp]').remove(); // Safari không ghi được WebP
    $('fileInput').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
    for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => setTab(b.dataset.tab));
    for (const b of document.querySelectorAll('#groups button')) b.addEventListener('click', () => setTab(b.dataset.group === 'shoot' ? 'shoot' : lastOf[b.dataset.group]));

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
      if (own() && own().wheel(e, Math.exp(-e.deltaY * 0.0015))) return;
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
      if (own() && !state.busy && own().key(e)) { e.preventDefault(); return; }
      if (e.key === '\\') setOriginal(true);
      else if (e.key === ' ') { e.preventDefault(); if (!state.space) { state.space = true; updateCursor(); } }
      else if (e.key === '[' || e.key === ']') { if (state.tool in state.sizes) { state.sizes[state.tool] = clamp(state.sizes[state.tool] + (e.key === ']' ? 1 : -1), 1, 40); syncAll(); updateCursor(); } }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && activePiece()) removePiece();
      else if ((e.ctrlKey || e.metaKey) && !own() && ['z', 'y'].includes(e.key.toLowerCase())) { e.preventDefault(); if (e.key.toLowerCase() === 'y' || e.shiftKey) travel(1); else undo(); }
      else if (e.key === 'Escape' && state.tool === 'crop') exitCrop(false);
      else if (e.key === 'Enter' && state.tool === 'crop') exitCrop(true);
    });
    window.addEventListener('keyup', (e) => {
      if (e.key === '\\') setOriginal(false);
      if (e.key === ' ') { state.space = false; updateCursor(); }
    });

    $('btnApplyAll').addEventListener('click', async () => {
      const r = recipe(), from = curImg();
      if (!r || state.busy) return;
      const byRef = !!from.match && !!state.ref && from.match.ref === state.ref.id && state.images.length > 1;
      flushHist();
      state.images.forEach((img, i) => {
        if (img === curImg()) return;
        img.recipe = clone(r);
        img.match = null;
        if (r.seed || r.leak) img.recipe.seed = (r.seed + (i + 1) * 37) % 1000; // vệt sáng, bụi mỗi ảnh một chỗ
        if (!byRef) commit(img);
      });
      if (byRef) { await matchAll(from); return; }
      markThumbs();
      if (own()) own().changed(false);
      status(`Đã áp filter, chỉnh màu, chất liệu, nét mờ, đèn và khung cho ${state.images.length} ảnh.`);
    });
    $('btnReset').addEventListener('click', () => {
      const img = curImg();
      if (!img) return;
      if (img.recipe.cam !== 'none') clearCamera(img.recipe); // bỏ cả khung và ngày do máy mang theo
      for (const keys of Object.values(FL.PARTS)) FL.resetKeys(img.recipe, keys);
      img.match = null;
      syncAll(); onChange();
      status('Đã bỏ filter, chỉnh màu, chất liệu, nét mờ và đèn.');
    });
    $('btnExportOne').addEventListener('click', () => { if (state.busy) return; if (own()) own().export(); else if (curImg()) exportImages([curImg()], null); });
    $('btnExportAll').addEventListener('click', exportAll);
    $('btnUndo').addEventListener('click', undo);
    $('btnRedo').addEventListener('click', () => travel(1));
  }

  function init() {
    try {
      engine = new FL.Engine($('view'));
      watchLost();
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
    shoot = FL.initShoot({ $, el, state, status, makeCanvas, makeImage, freshHist, renderFull, rebuild, download, ask,
      close: () => setTab(lastEdit),
      paintLook: (src, r) => { // vẽ thử một công thức lên ảnh nhỏ bằng bộ vẽ ảnh mẫu
        try { if (!thumbEngine || thumbEngine.lost) thumbEngine = new FL.Engine(makeCanvas(1, 1)); thumbEngine.setImage(src); thumbEngine.setMask(null); thumbEngine.render(r, { noFrame: true }); return thumbEngine.canvas; } catch (e) { return null; }
      },
      openImage: async (img) => { state.images.push(img); renderThumbs(); setTab('camera'); await select(state.images.length - 1); } });
    if (TOUCH) engine.maxSize = Math.min(engine.maxSize, 4096); // iPhone giới hạn canvas ~16,7 triệu điểm ảnh
    setBody(document.documentElement.dataset.body);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => setBody(document.documentElement.dataset.body)); // màu thanh trình duyệt theo nền sáng tối
    loadSaved();
    FL.imports.shelf.load().then(() => { syncAll(); rebuild(); }, () => { if (state.saved.some((x) => x.recipe.lut)) status('Không đọc được LUT đã cất. Hãy nhập lại file .cube.', true); });
    loadFavs();
    setKind('lip');
    buildCameraTab();
    buildFilterTab();
    buildAdjustTab();
    buildTextureTab();
    buildBlurTab();
    buildLightTab();
    buildFrameTab();
    buildLayoutTab();
    buildBrushTab();
    buildMakeupTab();
    bind();
    setTab('camera');
  }

  init();
})();
