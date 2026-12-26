/* Film Lab — tab Ghép: khung ghép tự do, mẫu dựng sẵn, chữ, sticker, xuất ảnh ghép.
   FL.initCollage(app) nhận các hàm dùng chung từ ui.js. */
(function () {
  'use strict';
  const FL = window.FL;
  const G = FL.geo;
  const MAX_PHOTOS = 9;
  const OWN_KEY = 'filmlab.charms';
  const DRAG_TYPE = 'application/x-filmlab-charm';
  const STICKER_VER = '20261226c';

  FL.initCollage = function (app) {
    const { $, el, state, status, clamp, makeCanvas, ui } = app;
    const { sliderRow, selectRow, colorRow, checkRow, button, seg, pair, hint, controls } = ui;
    const today = FL.dayString(new Date());

    const FRAME = () => ({ aspect: '3:4', pad: 4, gap: 2, radius: 0, bg: '#ffffff', bgMode: 'color', fit: 'contain', tplFit: 'cover', blend: 40 });
    const C = state.collage = {
      ...FRAME(), sel: [], layout: 0, tpl: null, size: 3000,
      ink: '#333333', accent: '#d9826b', date: today,
      texts: [],                 // mục chữ, xem FL.tpl.drawText
      charms: [], theme: 'face',
      active: -1, text: -1, photo: -1, // đang chọn: sticker, chữ, ảnh (nhiều nhất một thứ)
      page: 'tpl', token: 0, timer: 0,
    };
    const own = [];        // charm riêng: {id, name, url, image}
    const views = new Map();  // ảnh -> {z, x, y}: phóng và dời trong ô
    const cache = new Map();  // ảnh -> canvas đã chỉnh màu, cỡ xem trước
    const boxes = new WeakMap(); // mục chữ -> ô bao lần vẽ gần nhất
    let base = null;       // bản xem trước chưa có chữ và charm
    let dragging = null;
    const thumbs = [];     // vẽ lại ảnh thu nhỏ của mẫu khi phông tải xong

    const tplOf = () => FL.TEMPLATES.find((t) => t.id === C.tpl) || null;
    const need = () => { const t = tplOf(); return t ? t.cells.length : 0; };
    const layouts = () => FL.collage.LAYOUTS[C.sel.length] || null;
    const canDraw = () => !!(tplOf() || layouts());
    const ready = () => (tplOf() ? C.sel.length >= need() : !!layouts());
    const active = () => C.charms[C.active] || null;
    const textOf = () => C.texts[C.text] || null;
    const photoOf = () => C.sel[C.photo] || null;
    const look = () => ({ bg: C.bg, ink: C.ink, accent: C.accent, date: FL.parseDay(C.date) });
    const mode = () => (tplOf() ? C.tplFit : C.fit);
    const viewOf = (img) => views.get(img) || { z: 1, x: 0, y: 0 };

    /** Các ô ảnh theo điểm ảnh {x, y, w, h, rot, cx, cy}; (cx, cy) là tâm xoay. */
    function cellsOf(W, H) {
      const t = tplOf();
      if (t) return t.cells.map((c) => { const b = FL.tpl.photoBox(c, W, H); return { ...b.inner, rot: b.rot, cx: b.outer.x + b.outer.w / 2, cy: b.outer.y + b.outer.h / 2 }; });
      const list = layouts();
      if (!list) return [];
      const rects = list[Math.min(C.layout, list.length - 1)].rects, m = Math.min(W, H) / 100;
      const cells = C.fit === 'blend' ? FL.collage.cells(rects, W, H, 0, 0)
        : C.fit === 'cover' ? FL.collage.cells(rects, W, H, C.gap * m, C.pad * m)
          : FL.collage.tighten(rects, C.sel.map((i) => { const s = G.contentSize(i.w, i.h, i.geo); return s.w / s.h; }), W, H, C.gap * m, C.pad * m);
      return cells.map((c) => ({ ...c, rot: 0, cx: c.x + c.w / 2, cy: c.y + c.h / 2 }));
    }

    /* ---------- Vẽ ---------- */
    /** Ảnh đã chỉnh màu. Xem trước: lấy bản nhớ sẵn. Xuất: dựng đúng cỡ cần. */
    async function sourceOf(img, side, exporting) {
      if (exporting) return app.renderContent(img, side);
      if (!cache.has(img)) {
        const src = await app.renderContent(img, C.sel.length > 4 ? 900 : 1300);
        const c = makeCanvas(src.width, src.height);
        c.getContext('2d').drawImage(src, 0, 0);
        cache.set(img, c);
      }
      return cache.get(img);
    }

    /** Phủ kín vùng bằng bản mờ của ảnh. Thu rất nhỏ rồi phóng lên vì Safari chưa hỗ trợ ctx.filter. */
    function fillBlur(ctx, src, box) {
      const f = FL.collage.fit(src.width, src.height, { x: box.x - box.w * 0.1, y: box.y - box.h * 0.1, w: box.w * 1.2, h: box.h * 1.2 }, 'cover');
      const mid = makeCanvas(96, Math.max(1, Math.round(96 * src.height / src.width)));
      const tiny = makeCanvas(16, Math.max(1, Math.round(16 * src.height / src.width)));
      for (const [c, s] of [[mid, src], [tiny, mid], [mid, tiny]]) {
        const x = c.getContext('2d');
        x.imageSmoothingQuality = 'high';
        x.drawImage(s, 0, 0, c.width, c.height);
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(box.x, box.y, box.w, box.h);
      ctx.clip();
      ctx.drawImage(mid, f.x, f.y, f.w, f.h);
      ctx.fillStyle = 'rgba(0,0,0,.1)';
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.restore();
    }
    function fillGradient(ctx, src, box) {
      const c = makeCanvas(1, 8), x = c.getContext('2d', { willReadFrequently: true });
      x.imageSmoothingQuality = 'high';
      x.drawImage(src, 0, 0, 1, 8);
      const d = x.getImageData(0, 0, 1, 8).data, g = ctx.createLinearGradient(0, box.y, 0, box.y + box.h);
      for (const [at, i] of [[0, 1], [1, 6]]) g.addColorStop(at, `rgb(${d[i * 4]},${d[i * 4 + 1]},${d[i * 4 + 2]})`);
      ctx.fillStyle = g;
      ctx.fillRect(box.x, box.y, box.w, box.h);
    }
    /** Nền của khung (hoặc của một ô trong mẫu). src: ảnh lấy màu, có thể null. */
    function fillBg(ctx, src, box) {
      if (C.bgMode === 'blur' && src) return fillBlur(ctx, src, box);
      if (C.bgMode === 'gradient' && src) return fillGradient(ctx, src, box);
      ctx.fillStyle = C.bg;
      ctx.fillRect(box.x, box.y, box.w, box.h);
    }

    function placeSource(ctx, img, src, cell, radius) {
      const m = mode(), r = FL.collage.place(src.width, src.height, cell, m, viewOf(img));
      if (tplOf() && m === 'contain') fillBg(ctx, src, cell);
      const x0 = Math.max(r.x, cell.x), y0 = Math.max(r.y, cell.y);
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x0, y0, Math.max(1, Math.min(r.x + r.w, cell.x + cell.w) - x0), Math.max(1, Math.min(r.y + r.h, cell.y + cell.h) - y0), radius);
      ctx.clip();
      ctx.drawImage(src, r.x, r.y, r.w, r.h);
      ctx.restore();
    }

    function placeholder(ctx, cell, n) {
      ctx.save();
      ctx.fillStyle = '#b9b9b9';
      ctx.fillRect(cell.x, cell.y, cell.w, cell.h);
      ctx.fillStyle = '#ffffff';
      ctx.font = `600 ${Math.min(cell.w, cell.h) * 0.22}px ${FL.FONTS.sans}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`Ảnh ${n}`, cell.x + cell.w / 2, cell.y + cell.h / 2);
      ctx.restore();
    }

    /** Vẽ ảnh thứ i (đã chỉnh màu) vào ô; trả về false nếu có lượt vẽ mới hơn. */
    async function drawPhoto(ctx, i, cell, radius, token, exporting) {
      const img = C.sel[i];
      if (!img) { placeholder(ctx, cell, i + 1); return true; }
      const cs = G.contentSize(img.w, img.h, img.geo);
      const r = FL.collage.place(cs.w, cs.h, cell, mode(), viewOf(img));
      const src = await sourceOf(img, Math.max(img.w, img.h) * Math.min(1, r.w / cs.w * 1.05), exporting);
      if (token !== C.token) return false;
      placeSource(ctx, img, src, cell, radius);
      return true;
    }

    /** Hòa trộn: mỗi ảnh lấn sang ô bên cạnh, độ góp chuyển dần nên không thấy đường nối. */
    async function drawBlend(ctx, W, H, token, exporting) {
      const list = layouts(), rects = list[Math.min(C.layout, list.length - 1)].rects, cells = cellsOf(W, H);
      const k = 480 / Math.max(W, H), mw = Math.max(1, Math.round(W * k)), mh = Math.max(1, Math.round(H * k));
      const f = Math.max(1, C.blend / 100 * 0.5 * Math.min(...cells.map((c) => Math.min(c.w, c.h))));
      const weights = FL.collage.blendWeights(rects, mw, mh, Math.max(0.5, f * k));
      const sum = makeCanvas(W, H), sx = sum.getContext('2d');
      sx.globalCompositeOperation = 'lighter';
      const mask = makeCanvas(mw, mh), mx = mask.getContext('2d'), id = mx.createImageData(mw, mh);
      for (let i = 0; i < cells.length; i++) {
        const c = cells[i];
        const x0 = Math.max(0, Math.floor(c.x - f)), y0 = Math.max(0, Math.floor(c.y - f));
        const x1 = Math.min(W, Math.ceil(c.x + c.w + f)), y1 = Math.min(H, Math.ceil(c.y + c.h + f));
        const tile = makeCanvas(x1 - x0, y1 - y0), tc = tile.getContext('2d');
        tc.imageSmoothingQuality = 'high';
        if (!await drawPhoto(tc, i, { x: 0, y: 0, w: tile.width, h: tile.height }, 0, token, exporting)) return false;
        for (let j = 0; j < weights[i].length; j++) id.data[j * 4 + 3] = Math.round(weights[i][j] * 255);
        mx.putImageData(id, 0, 0);
        tc.globalCompositeOperation = 'destination-in';
        tc.drawImage(mask, -x0, -y0, W, H);
        sx.drawImage(tile, x0, y0);
      }
      ctx.drawImage(sum, 0, 0);
      return true;
    }

    /** Nền + ảnh, chưa có chữ và charm. Trả về null nếu bị lượt vẽ mới thay thế. */
    async function drawBase(longSide, token, exporting) {
      const t = tplOf();
      const a = G.parseAspect(t ? t.aspect : C.aspect);
      const W = Math.round(a >= 1 ? longSide : longSide * a), H = Math.round(a >= 1 ? longSide / a : longSide);
      const out = makeCanvas(W, H);
      const ctx = out.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      if (t) {
        const o = look();
        FL.tpl.backdrop(ctx, W, H, t, o);
        for (let i = 0; i < t.cells.length; i++) {
          const c = t.cells[i], b = FL.tpl.photoBox(c, W, H);
          // vẽ ảnh ra canvas riêng trước vì bước này bất đồng bộ, không giữ trạng thái xoay của ctx
          const tile = makeCanvas(b.inner.w, b.inner.h);
          const tc = tile.getContext('2d');
          tc.imageSmoothingQuality = 'high';
          const r = Math.max((c.r || 0) * tile.width, C.radius / 100 * Math.min(tile.width, tile.height) / 2);
          if (!await drawPhoto(tc, i, { x: 0, y: 0, w: tile.width, h: tile.height }, r, token, exporting)) return null;
          FL.tpl.withBox(ctx, b, () => {
            FL.tpl.card(ctx, c, b, W);
            ctx.drawImage(tile, b.inner.x, b.inner.y, b.inner.w, b.inner.h);
            FL.tpl.tape(ctx, c, b, o);
          });
        }
        return out;
      }
      if (C.fit === 'blend') return await drawBlend(ctx, W, H, token, exporting) ? out : null;
      const src = C.bgMode === 'blur' || C.bgMode === 'gradient' ? await sourceOf(C.sel[0], 400, exporting) : null;
      if (token !== C.token) return null;
      fillBg(ctx, src, { x: 0, y: 0, w: W, h: H });
      if (C.bgMode === 'dots' || C.bgMode === 'lines') FL.tpl.pattern(ctx, W, H, C.bgMode, look());
      const cells = cellsOf(W, H);
      for (let i = 0; i < cells.length; i++) {
        if (!await drawPhoto(ctx, i, cells[i], C.radius / 100 * Math.min(cells[i].w, cells[i].h) / 2, token, exporting)) return null;
      }
      return out;
    }

    /* Phông chỉ tải khi có chữ dùng tới; tải xong thì vẽ lại. */
    const fontsReady = new Set();
    const fontKey = (x) => FL.fontCss(x.font, x.weight, 20);
    function loadFonts(list) {
      return Promise.all(list.map((x) => {
        const k = fontKey(x);
        return document.fonts.load(k, 'aăâđêôơưậệộẢ1').then(() => { fontsReady.add(k); }, () => { fontsReady.add(k); });
      }));
    }

    const charmDef = (c) => FL.CHARMS.find((d) => d.id === c.id) || null;
    const stickers = new Map(); // id -> ảnh sticker đã nạp
    const charmImage = (c) => { const o = own.find((x) => x.id === c.id); return o ? o.image : stickers.get(c.id) || null; };

    function drawTop(ctx, W, H, keep) {
      const t = tplOf(), o = look();
      if (t) FL.tpl.overlay(ctx, W, H, t, o);
      for (const x of C.texts) { const b = FL.tpl.drawText(ctx, W, H, x, o); if (keep) boxes.set(x, b); }
      const m = Math.min(W, H);
      for (const c of C.charms) {
        const def = charmDef(c), image = charmImage(c);
        if (def || image) FL.drawCharm(ctx, def, { ...c, x: c.x * W, y: c.y * H, size: c.size / 100 * m }, image);
      }
    }

    /** Vẽ lại chữ và charm lên bản xem trước; rẻ, gọi được khi đang kéo. */
    function redrawTop() {
      const view = $('collageView');
      if (!base) { view.width = view.height = 1; placeBox(); return; }
      if (view.width !== base.width || view.height !== base.height) { view.width = base.width; view.height = base.height; }
      const ctx = view.getContext('2d');
      ctx.drawImage(base, 0, 0);
      drawTop(ctx, view.width, view.height, true);
      app.layoutView();
      const wait = C.texts.filter((x) => !fontsReady.has(fontKey(x)));
      if (wait.length) loadFonts(wait).then(redrawTop);
    }

    async function draw() {
      if (state.busy || state.tab !== 'collage') return;
      const token = ++C.token;
      try {
        const out = canDraw() ? await drawBase(1200, token) : null;
        if (token !== C.token || state.tab !== 'collage') return;
        base = out;
        redrawTop();
      } catch (e) {
        status(`Không ghép được: ${e.message}`, true);
      }
    }
    /** Lên lịch dựng lại bản xem trước. sync = true: cập nhật cả nút và số thứ tự ảnh. */
    function changed(sync) {
      if (sync) { app.syncAll(); app.markThumbs(); }
      if (state.tab !== 'collage') return;
      clearTimeout(C.timer);
      C.timer = setTimeout(draw, 60);
    }
    /** Dựng ngay ở khung hình kế tiếp, dùng khi đang kéo ảnh. */
    let live = 0;
    function drawLive() { if (!live) live = requestAnimationFrame(() => { live = 0; clearTimeout(C.timer); draw(); }); }

    /* ---------- Ảnh được chọn ---------- */
    function toggle(img) {
      const at = C.sel.indexOf(img);
      if (at >= 0) C.sel.splice(at, 1);
      else if (C.sel.length < MAX_PHOTOS) C.sel.push(img);
      else { status(`Ghép tối đa ${MAX_PHOTOS} ảnh.`, true); return; }
      C.layout = 0;
      C.photo = -1;
      changed(true);
    }
    function enter() {
      cache.clear(); // ảnh có thể vừa được chỉnh ở tab khác
      for (const img of [...views.keys()]) if (!state.images.includes(img)) views.delete(img);
      C.sel = C.sel.filter((x) => state.images.includes(x));
      C.photo = -1;
      if (!C.sel.length) C.sel = state.images.slice(0, 4);
      changed(true);
    }

    function pickTemplate(t) {
      C.tpl = t ? t.id : null;
      C.texts = [...(t ? FL.tpl.textItems(t) : []), ...C.texts.filter((x) => !x.tpl)]; // giữ chữ user tự thêm
      select(null);
      if (t) {
        C.bg = t.bg; C.ink = t.ink; C.accent = t.accent; C.radius = 0;
        for (const img of state.images) { // tự thêm ảnh còn thiếu
          if (C.sel.length >= t.cells.length) break;
          if (!C.sel.includes(img)) C.sel.push(img);
        }
      } else C.bg = '#ffffff';
      app.resetView();
      changed(true);
    }

    /** Chọn một thứ trên ảnh ghép: 'charm' | 'text' | 'photo' kèm số thứ tự, hoặc null để bỏ chọn. */
    function select(kind, i) {
      C.active = kind === 'charm' ? i : -1;
      C.text = kind === 'text' ? i : -1;
      C.photo = kind === 'photo' ? i : -1;
      placeBox();
    }
    const PAGE = { charm: 'charm', text: 'text', photo: 'frame' };

    /* ---------- Charm ---------- */
    function addCharm(id, x, y) {
      if (!base) { status('Hãy chọn ảnh hoặc mẫu trước khi thêm sticker.', true); return; }
      const def = FL.CHARMS.find((d) => d.id === id);
      const n = C.charms.length % 5;
      C.charms.push({ id, x: x === undefined ? 0.5 + (n - 2) * 0.06 : x, y: y === undefined ? 0.5 + (n - 2) * 0.04 : y,
        size: 18, rot: 0, color: def ? def.color : '#ffffff', flip: false, outline: !own.some((o) => o.id === id) });
      select('charm', C.charms.length - 1);
      app.syncAll();
      redrawTop();
    }
    function removeActive() {
      if (textOf()) C.texts.splice(C.text, 1);
      else if (active()) C.charms.splice(C.active, 1);
      else return;
      select(null);
      app.syncAll();
      redrawTop();
    }
    const charmChanged = () => { placeBox(); redrawTop(); };

    /** Ô bao của sticker hoặc chữ đang chọn, theo điểm ảnh bản xem trước. */
    function currentBox() {
      const c = active(), t = textOf(), view = $('collageView');
      if (c) { const px = c.size / 100 * Math.min(view.width, view.height); return { cx: c.x * view.width, cy: c.y * view.height, w: px, h: px, rot: c.rot }; }
      return t && boxes.get(t) ? { ...boxes.get(t), rot: t.rot || 0 } : null;
    }
    function setBox(node, b) {
      const view = $('collageView');
      node.style.display = b ? 'block' : 'none';
      if (!b) return;
      node.style.left = `${b.cx / view.width * 100}%`;
      node.style.top = `${b.cy / view.height * 100}%`;
      node.style.width = `${b.w / view.width * 100}%`;
      node.style.height = `${b.h / view.height * 100}%`;
      node.style.transform = `translate(-50%, -50%) rotate(${b.rot}deg)`;
    }
    function placeBox() {
      const on = state.tab === 'collage' && !!base, view = $('collageView');
      setBox($('charmBox'), on ? currentBox() : null);
      const swap = dragging && dragging.kind === 'photo' && dragging.swap >= 0;
      const i = swap ? dragging.swap : C.photo, c = on && i >= 0 ? cellsOf(view.width, view.height)[i] : null;
      // khung chọn ôm ô ảnh; ô của mẫu xoay quanh tâm tấm giấy nên phải xoay cả tâm ô
      const at = c ? turn(c.x + c.w / 2, c.y + c.h / 2, c, c.rot) : null;
      setBox($('cellBox'), c ? { cx: at[0], cy: at[1], w: c.w, h: c.h, rot: c.rot * 180 / Math.PI } : null);
      $('cellBox').classList.toggle('swap', !!swap);
    }

    const turn = (x, y, c, a) => { const dx = x - c.cx, dy = y - c.cy; return [c.cx + dx * Math.cos(a) - dy * Math.sin(a), c.cy + dx * Math.sin(a) + dy * Math.cos(a)]; };
    /** Toạ độ con trỏ theo điểm ảnh của bản xem trước. */
    function toView(e) {
      const view = $('collageView'), r = view.getBoundingClientRect();
      return [(e.clientX - r.left) / r.width * view.width, (e.clientY - r.top) / r.height * view.height];
    }
    const inBox = (px, py, b, slack) => {
      const t = -b.rot * Math.PI / 180, dx = px - b.cx, dy = py - b.cy;
      return Math.abs(dx * Math.cos(t) - dy * Math.sin(t)) <= b.w / 2 + slack && Math.abs(dx * Math.sin(t) + dy * Math.cos(t)) <= b.h / 2 + slack;
    };
    function hitCharm(px, py) {
      const view = $('collageView'), m = Math.min(view.width, view.height);
      for (let i = C.charms.length - 1; i >= 0; i--) {
        const c = C.charms[i], s = c.size / 100 * m;
        if (inBox(px, py, { cx: c.x * view.width, cy: c.y * view.height, w: s, h: s, rot: c.rot }, 0)) return i;
      }
      return -1;
    }
    function hitText(px, py) {
      for (let i = C.texts.length - 1; i >= 0; i--) {
        const b = boxes.get(C.texts[i]);
        if (b && inBox(px, py, { ...b, rot: C.texts[i].rot || 0 }, $('collageView').width * 0.012)) return i;
      }
      return -1;
    }
    function hitCell(px, py) {
      const view = $('collageView'), cells = cellsOf(view.width, view.height);
      for (let i = cells.length - 1; i >= 0; i--) {
        const c = cells[i], [x, y] = turn(px, py, c, -c.rot);
        if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) return i;
      }
      return -1;
    }

    /** Trả về true nếu thao tác thuộc về sticker, chữ hoặc ảnh trong ô (ui.js sẽ không dời cả khung nữa).
        Bảng bên dưới chỉ cập nhật khi nhấc tay, vì đổi chiều cao bảng giữa chừng sẽ làm ảnh nhảy khỏi ngón tay. */
    function pointerDown(e) {
      if (!base) return false;
      const h = e.target.dataset ? e.target.dataset.charm : '';
      const [px, py] = toView(e);
      if (h === 'del') { removeActive(); dragging = { kind: 'none' }; return true; }
      const b = currentBox();
      if (h === 'turn' && b) {
        const c = active() || textOf(), dx = px - b.cx, dy = py - b.cy;
        dragging = { kind: 'turn', c, text: !active(), cx: b.cx, cy: b.cy, d0: Math.hypot(dx, dy) || 1, a0: Math.atan2(dy, dx), size: c.size, w: c.w, rot: c.rot || 0 };
        return true;
      }
      const ci = hitCharm(px, py), ti = ci < 0 ? hitText(px, py) : -1;
      if (ci >= 0 || ti >= 0) {
        if (ci >= 0) select('charm', ci); else select('text', ti);
        const c = active() || textOf();
        dragging = { kind: 'move', c, px, py, x: c.x, y: c.y };
        return true;
      }
      const i = hitCell(px, py);
      if (i < 0 || !C.sel[i]) {
        if (C.active >= 0 || C.text >= 0 || C.photo >= 0) { select(null); app.syncAll(); }
        return false;
      }
      const same = C.photo === i;
      select('photo', i);
      if (state.view.zoom > 1 && !same) { app.syncAll(); return false; } // đang phóng cả khung: chạm lần đầu chỉ chọn
      dragging = { kind: 'photo', i, px, py, v0: viewOf(C.sel[i]), swap: -1, moved: false };
      return true;
    }
    function setView(i, v) {
      const view = $('collageView'), img = C.sel[i], cell = cellsOf(view.width, view.height)[i];
      if (!img || !cell) return;
      const cs = G.contentSize(img.w, img.h, img.geo);
      views.set(img, FL.collage.place(cs.w, cs.h, cell, mode(), v).view);
    }
    function pointerMove(e) {
      if (!dragging || dragging.kind === 'none') return;
      const view = $('collageView'), [px, py] = toView(e), c = dragging.c;
      if (dragging.kind === 'photo') {
        const d = dragging, cell = cellsOf(view.width, view.height)[d.i];
        if (!d.moved && Math.hypot(px - d.px, py - d.py) < view.width * 0.012) return; // chạm nhẹ chỉ để chọn
        d.moved = true;
        const [ox, oy] = turn(px, py, cell, -cell.rot), [ax, ay] = turn(d.px, d.py, cell, -cell.rot);
        setView(d.i, { z: d.v0.z, x: d.v0.x + (ox - ax) / cell.w, y: d.v0.y + (oy - ay) / cell.h });
        const over = hitCell(px, py);
        d.swap = over >= 0 && over !== d.i && C.sel[over] ? over : -1;
        placeBox();
        drawLive();
        return;
      }
      if (dragging.kind === 'move') {
        c.x = clamp(dragging.x + (px - dragging.px) / view.width, 0, 1);
        c.y = clamp(dragging.y + (py - dragging.py) / view.height, 0, 1);
      } else {
        const k = Math.hypot(px - dragging.cx, py - dragging.cy) / dragging.d0;
        if (dragging.text) resizeText(c, dragging, k);
        else c.size = Math.round(clamp(dragging.size * k, 4, 100));
        let r = dragging.rot + (Math.atan2(py - dragging.cy, px - dragging.cx) - dragging.a0) * 180 / Math.PI;
        r = Math.round(((r + 540) % 360 + 360) % 360 - 180);
        c.rot = Math.abs(r) < 4 ? 0 : r; // hít về thẳng đứng
        if (dragging.text) { redrawTop(); keepCenter(c, dragging.cx, dragging.cy); }
      }
      charmChanged();
    }
    /** Phóng chữ thì phóng cả bề rộng ngắt dòng, để số dòng không đổi. from: {size, w} lúc bắt đầu. */
    function resizeText(x, from, k) {
      const q = clamp(from.size * k, 0.012, 0.8) / from.size;
      x.size = from.size * q;
      x.w = from.w * q;
    }
    function keepCenter(x, cx, cy) {
      const view = $('collageView'), b = boxes.get(x);
      x.x += (cx - b.cx) / view.width;
      x.y += (cy - b.cy) / view.height;
    }
    function pointerUp() {
      if (!dragging) return;
      const d = dragging;
      dragging = null;
      if (d.kind === 'photo' && d.swap >= 0) {
        views.set(C.sel[d.i], d.v0);
        [C.sel[d.i], C.sel[d.swap]] = [C.sel[d.swap], C.sel[d.i]];
        select('photo', d.swap);
        changed(true);
        status('Đã đổi chỗ hai ảnh.');
      }
      if (d.kind !== 'none') C.page = PAGE[active() ? 'charm' : textOf() ? 'text' : 'photo'];
      app.syncAll();
      placeBox();
    }
    /** Đặt ngón thứ hai xuống: bỏ thao tác kéo đang dở, chuyển sang phóng. */
    function pointerCancel() {
      if (dragging && dragging.kind === 'photo') { views.set(C.sel[dragging.i], dragging.v0); drawLive(); }
      dragging = null;
    }
    /** Chụm hai ngón hoặc lăn chuột: phóng thứ đang chọn. false = không chọn gì, để ui.js phóng cả khung. */
    function scale(k) {
      const c = active(), t = textOf(), p = photoOf();
      if (c) { c.size = clamp(c.size * k, 4, 100); charmChanged(); return true; }
      if (t) { const b = boxes.get(t); resizeText(t, { size: t.size, w: t.w }, k); redrawTop(); if (b) keepCenter(t, b.cx, b.cy); charmChanged(); return true; }
      if (p) { const v = viewOf(p); setView(C.photo, { z: v.z * k, x: v.x * k, y: v.y * k }); drawLive(); return true; }
      return false;
    }
    const wheel = (e, k) => { const [px, py] = toView(e); return !!base && (!photoOf() || hitCell(px, py) === C.photo) && scale(k) && (app.syncAll(), true); };

    function key(e) {
      const c = active() || textOf();
      if (e.key === 'Escape' && (c || photoOf())) { select(null); app.syncAll(); return true; }
      if (!c) return false;
      const step = e.shiftKey ? 0.02 : 0.004;
      if (e.key === 'Delete' || e.key === 'Backspace') { removeActive(); return true; }
      const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!move || (e.target && e.target.type === 'range')) return false;
      c.x = clamp(c.x + move[0] * step, 0, 1);
      c.y = clamp(c.y + move[1] * step, 0, 1);
      charmChanged();
      return true;
    }

    /* Charm riêng của user: thu nhỏ rồi lưu trong trình duyệt */
    const loadImage = (url) => new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('ảnh hỏng'));
      i.src = url;
    });
    function storeOwn() {
      try { localStorage.setItem(OWN_KEY, JSON.stringify(own.map(({ id, name, url }) => ({ id, name, url })))); }
      catch (e) { status('Bộ nhớ trình duyệt đã đầy: charm riêng mới chỉ dùng được trong lần mở này.', true); }
    }
    async function loadOwn() {
      let list = [];
      try { list = JSON.parse(localStorage.getItem(OWN_KEY) || '[]'); } catch (e) { list = []; }
      for (const x of Array.isArray(list) ? list : []) {
        if (!x || typeof x.url !== 'string' || !x.url.startsWith('data:image/')) continue;
        try { own.push({ id: String(x.id), name: String(x.name), url: x.url, image: await loadImage(x.url) }); } catch (e) { /* bỏ qua charm hỏng */ }
      }
      app.syncAll();
    }
    async function addOwn(files) {
      const bad = [];
      for (const f of files) {
        try {
          if (!['image/png', 'image/webp', 'image/jpeg'].includes(f.type)) throw new Error('sai loại');
          const bmp = await createImageBitmap(f);
          const k = Math.min(1, 480 / Math.max(bmp.width, bmp.height));
          const c = makeCanvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
          const ctx = c.getContext('2d');
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(bmp, 0, 0, c.width, c.height);
          bmp.close();
          const url = c.toDataURL('image/webp', 0.9); // giữ nền trong suốt
          own.push({ id: `own-${Date.now()}-${own.length}`, name: f.name, url, image: await loadImage(url) });
        } catch (e) { bad.push(f.name); }
      }
      app.syncAll();
      if (bad.length) status(`Không thêm được: ${bad.join(', ')}`, true); else status('Đã thêm vào charm của tôi.');
      storeOwn();
    }

    /* ---------- Bảng điều khiển ---------- */
    function buildTemplates() {
      const btns = [];
      const box = el('div', { class: 'tpls' });
      const make = (t, name) => {
        const b = el('button', { class: 'tplBtn', title: name, onclick: () => pickTemplate(t) });
        const paint = (c) => {
          const a = G.parseAspect(t.aspect), H = 160, W = Math.round(H * a);
          c.width = W; c.height = H;
          const ctx = c.getContext('2d');
          const o = { bg: t.bg, ink: t.ink, accent: t.accent, date: new Date() };
          FL.tpl.backdrop(ctx, W, H, t, o);
          t.cells.forEach((cl, i) => {
            const pb = FL.tpl.photoBox(cl, W, H);
            FL.tpl.withBox(ctx, pb, () => {
              FL.tpl.card(ctx, cl, pb, W);
              ctx.fillStyle = ['#8fa3b0', '#b7a18c', '#93a58c', '#b08f96'][i % 4];
              ctx.fillRect(pb.inner.x, pb.inner.y, pb.inner.w, pb.inner.h);
              FL.tpl.tape(ctx, cl, pb, o);
            });
          });
          FL.tpl.overlay(ctx, W, H, t, o);
          for (const x of FL.tpl.textItems(t)) FL.tpl.drawText(ctx, W, H, x, o);
        };
        if (t) {
          const c = document.createElement('canvas');
          paint(c);
          thumbs.push(() => paint(c));
          b.append(c);
        }
        b.append(el('span', { text: t ? `${name} (${t.cells.length})` : 'Khung tự do, không dùng mẫu' }));
        btns.push([t ? t.id : null, b]);
        return b;
      };
      box.append(make(null, 'Lưới tự do'));
      for (const cat of FL.TPL_CATS) {
        box.append(el('div', { class: 'catTitle', text: cat.name }));
        for (const t of FL.TEMPLATES.filter((x) => x.cat === cat.id)) box.append(make(t, t.name));
      }
      controls.push({ sync: () => btns.forEach(([id, b]) => b.classList.toggle('on', id === C.tpl)) });
      return box;
    }

    /* --- Trang Khung --- */
    function buildFrame() {
      const tgt = () => C, o = { target: tgt, after: () => changed(false) };
      const layoutBox = el('div', { class: 'layouts' });
      controls.push({ sync: () => {
        const list = tplOf() ? null : layouts();
        layoutBox.replaceChildren();
        (list || []).forEach((l, i) => {
          const b = el('button', { class: 'layoutBtn' + (i === Math.min(C.layout, list.length - 1) ? ' on' : ''), title: l.name, 'aria-label': l.name,
            onclick: () => { C.layout = i; select(null); changed(true); } });
          for (const [x, y, w, h] of l.rects) b.append(el('i', { style: `left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%` }));
          layoutBox.append(b);
        });
      } });

      const zoom = sliderRow('Phóng ảnh này', [30, 500], () => 100, (p) => Math.round(viewOf(p).z * 100), (p, v) => { const w = viewOf(p); setView(C.photo, { z: v / 100, x: w.x, y: w.y }); },
        { target: photoOf, after: () => { app.syncAll(); drawLive(); } });
      const photo = el('div', { class: 'photoEdit' }, [zoom, el('div', { class: 'btnRow' }, [
        button('Về giữa', () => { views.delete(photoOf()); app.syncAll(); drawLive(); }, 'small'),
        button('Bỏ ảnh này', () => toggle(photoOf()), 'small'),
      ])]);
      const fits = (key, opts) => seg('Cách đặt ảnh', opts, () => C[key], (v) => { C[key] = v; views.clear(); changed(false); });
      const free = fits('fit', { contain: 'Vừa khung', cover: 'Lấp đầy', blend: 'Hòa trộn' }), inTpl = fits('tplFit', { cover: 'Lấp đầy ô', contain: 'Vừa ô' });
      const aspect = selectRow('Tỉ lệ khung', Object.fromEntries([...app.ASPECTS, '2:3', '3:2'].map((a) => [a, a === '3:4' ? '3:4 (9 × 12)' : a])),
        (c) => c.aspect, (c, v) => { c.aspect = v; }, { target: tgt, after: () => { app.resetView(); changed(false); } });
      const blend = sliderRow('Độ hòa trộn', [2, 100], () => 40, (c) => c.blend, (c, v) => { c.blend = v; }, o);
      const pad = sliderRow('Viền ngoài', [0, 20], () => 4, (c) => c.pad, (c, v) => { c.pad = v; }, o);
      const gap = sliderRow('Giữa các ảnh', [0, 15], () => 2, (c) => c.gap, (c, v) => { c.gap = v; }, o);
      const round = sliderRow('Bo góc', [0, 100], () => 0, (c) => c.radius, (c, v) => { c.radius = v; }, o);
      const bgMode = selectRow('Nền', { color: 'Một màu', blur: 'Mờ từ ảnh', gradient: 'Dải màu từ ảnh', dots: 'Chấm bi', lines: 'Kẻ dòng' },
        (c) => c.bgMode, (c, v) => { c.bgMode = v; }, { target: tgt, after: () => changed(true) });
      const bg = colorRow('Màu nền', (c) => c.bg, (c, v) => { c.bg = v; }, o);
      controls.push({ sync: () => {
        const t = !!tplOf(), mix = !t && C.fit === 'blend', show = (n, on) => { n.style.display = on ? '' : 'none'; };
        show(photo, !!photoOf());
        show(free, !t); show(inTpl, t); show(aspect, !t); show(blend, mix);
        show(round, !mix);
        show(bgMode, !mix && (!t || C.tplFit === 'contain')); show(bg, !mix && (t || !['blur', 'gradient'].includes(C.bgMode)));
      } });
      const edges = pair(pad, gap);
      controls.push({ sync: () => { edges.style.display = tplOf() || C.fit === 'blend' ? 'none' : ''; } });
      return [photo, free, inTpl, blend, edges, layoutBox, round, bgMode, bg, aspect,
        selectRow('Cạnh dài khi xuất', { 2000: '2000 px', 3000: '3000 px', 4000: '4000 px', 6000: '6000 px' }, (c) => String(c.size), (c, v) => { c.size = parseInt(v, 10); }, { target: tgt, after: () => {} }),
        hint('Chạm một ảnh để chọn, kéo để dời, chụm hai ngón (hoặc lăn chuột) để phóng. Kéo thả sang ảnh khác để đổi chỗ. Vừa khung: thấy trọn ảnh, phần thừa là nền. Lấp đầy: cắt bớt ảnh cho kín.')];
    }

    /* --- Trang Chữ --- */
    function addText() {
      if (!base) { status('Hãy chọn ảnh hoặc mẫu trước khi thêm chữ.', true); return; }
      const n = C.texts.filter((x) => !x.tpl).length % 4;
      C.texts.push({ s: 'Chữ của bạn', x: 0.5, y: 0.42 + n * 0.07, size: 0.09, align: 'center', font: 'dancing', weight: 700, color: '#333333', w: 0.9, lines: 20, rot: 0, fx: 'outline', fxColor: '#ffffff' });
      select('text', C.texts.length - 1);
      redrawTop();
      app.syncAll();
    }
    function buildText() {
      const date = () => FL.parseDay(C.date);
      const shown = (x) => FL.fillText(x.s, date());
      const o = { target: textOf, after: charmChanged };
      const list = el('div', { class: 'textList' });
      controls.push({ sync: () => {
        list.replaceChildren(...C.texts.map((x, i) => el('button', { class: 'chip', 'aria-pressed': i === C.text ? 'true' : 'false', text: shown(x).replace(/\s+/g, ' ').slice(0, 24) || '(trống)',
          onclick: () => { select('text', i); app.syncAll(); } })));
      } });
      const area = el('textarea', { rows: '2', maxlength: '300', 'aria-label': 'Nội dung chữ', placeholder: 'Gõ chữ ở đây' });
      area.addEventListener('input', () => {
        const x = textOf();
        if (!x) return;
        x.s = area.value;
        x.lines = Math.max(x.lines, area.value.split('\n').length);
        charmChanged();
      });
      area.addEventListener('blur', () => app.syncAll());
      controls.push({ sync: () => { const x = textOf(); if (x && document.activeElement !== area) area.value = shown(x); } });

      const fonts = el('div', { class: 'fonts', role: 'group', 'aria-label': 'Phông chữ' });
      const fb = FL.FONT_LIST.map((f) => {
        const b = el('button', { text: f.name, style: `font-family:${f.family.replace(/"/g, "'")};font-weight:${f.w[f.w.length - 1]}`, onclick: () => { const x = textOf(); if (x) { x.font = f.id; charmChanged(); app.syncAll(); } } });
        fonts.append(b);
        return [f, b];
      });
      const bold = checkRow('Chữ đậm', () => textOf() && textOf().weight >= 600, (v) => { if (textOf()) textOf().weight = v ? 700 : 400; }, charmChanged);
      const fxColor = colorRow('Màu hiệu ứng', (x) => x.fxColor, (x, v) => { x.fxColor = v; }, o);
      controls.push({ sync: () => {
        const x = textOf(), cur = x && FL.FONT_LIST.find((f) => f.id === x.font);
        for (const [f, b] of fb) b.setAttribute('aria-pressed', f === cur ? 'true' : 'false');
        bold.style.display = cur && cur.w.length > 1 ? '' : 'none';
        fxColor.style.display = x && (x.fx === 'outline' || x.fx === 'label') ? '' : 'none';
      } });
      const edit = el('div', null, [area, fonts,
        colorRow('Màu chữ', (x) => FL.tpl.colorOf(x.color, look()), (x, v) => { x.color = v; }, o),
        pair(sliderRow('Cỡ chữ', [3, 160], () => 18, (x) => Math.round(x.size * 200), (x, v) => { resizeText(x, { size: x.size, w: x.w }, v / 200 / x.size); }, o),
          sliderRow('Xoay', [-180, 180], () => 0, (x) => x.rot || 0, (x, v) => { x.rot = v; }, o)),
        seg('Căn chữ', { left: 'Trái', center: 'Giữa', right: 'Phải' }, () => (textOf() || {}).align, (v) => {
          const x = textOf(), b = boxes.get(x); x.align = v; redrawTop(); if (b) keepCenter(x, b.cx, b.cy); charmChanged(); }),
        seg('Hiệu ứng', { none: 'Trơn', outline: 'Viền', shadow: 'Bóng', label: 'Nhãn' }, () => (textOf() || {}).fx, (v) => { textOf().fx = v; charmChanged(); }),
        fxColor, bold,
        el('div', { class: 'btnRow' }, [
          button('Phông này cho mọi chữ', () => { for (const x of C.texts) x.font = textOf().font; charmChanged(); }, 'small'),
          button('Nhân đôi', () => { C.texts.push({ ...textOf(), y: clamp(textOf().y + 0.06, 0, 1), tpl: false }); select('text', C.texts.length - 1); redrawTop(); app.syncAll(); }, 'small'),
          button('Xoá chữ này', removeActive, 'small'),
        ])]);
      const day = el('input', { type: 'date', 'aria-label': 'Ngày trên mẫu' });
      day.addEventListener('change', () => { C.date = day.value || today; day.value = C.date; redrawTop(); app.syncAll(); });
      controls.push({ sync: () => { day.value = C.date; } });
      const c = { target: () => C, after: () => { changed(false); app.syncAll(); } };
      const tplBox = el('div', null, [el('div', { class: 'row' }, [el('label', { text: 'Ngày trên mẫu' }), day]),
        colorRow('Màu chữ mẫu', (x) => x.ink, (x, v) => { x.ink = v; }, c), colorRow('Màu nhấn', (x) => x.accent, (x, v) => { x.accent = v; }, c),
        el('div', { class: 'btnRow' }, [button('Trả chữ mẫu về gốc', () => { C.texts = [...FL.tpl.textItems(tplOf()), ...C.texts.filter((x) => !x.tpl)]; select(null); redrawTop(); app.syncAll(); }, 'small')])]);
      controls.push({ sync: () => { edit.style.display = textOf() ? '' : 'none'; tplBox.style.display = tplOf() && !textOf() ? '' : 'none'; } });
      return [el('div', { class: 'textHead' }, [button('+ Thêm chữ', addText, 'primary small'), list]), edit, tplBox,
        hint('Chạm vào chữ trên ảnh, kể cả chữ của mẫu, để sửa. Kéo để dời, kéo chấm tròn để phóng và xoay.')];
    }

    /* --- Trang Sticker --- */
    const loading = new Map();
    /** Nạp gói sticker của một chủ đề khi mở tới. */
    function loadTheme(id) {
      if (id === 'own' || FL.STICKERS[id] || loading.has(id)) return;
      loading.set(id, true);
      const s = el('script', { src: `vendor/stickers/${id}.js?v=${STICKER_VER}` });
      s.onload = () => { loading.delete(id); s.remove(); app.syncAll(); };
      s.onerror = () => { loading.delete(id); s.remove(); status('Không tải được sticker. Hãy kiểm tra mạng rồi chọn lại chủ đề.', true); };
      document.head.append(s);
    }
    async function addSticker(it, x, y) {
      try {
        if (!stickers.has(it.id)) stickers.set(it.id, await loadImage(it.url));
        addCharm(it.id, x, y);
      } catch (e) { status(`Không mở được sticker ${it.name}.`, true); }
    }
    /** Thêm theo mã: hình vẽ, charm riêng, hoặc sticker 3D. */
    function addAny(id, x, y) {
      const it = Object.values(FL.STICKERS).flat().find((s) => s.id === id);
      if (it) addSticker(it, x, y); else addCharm(id, x, y);
    }

    function buildCharms() {
      const chips = el('div', { class: 'chips' });
      const themes = [...FL.CHARM_THEMES, { id: 'own', name: 'Của tôi' }];
      const chipBtns = themes.map((t) => { const b = el('button', { class: 'chip', text: t.name, onclick: () => { C.theme = t.id; app.syncAll(); } }); chips.append(b); return [t.id, b]; });
      const file = el('input', { type: 'file', accept: 'image/png,image/webp,image/jpeg', multiple: '', hidden: '' });
      file.addEventListener('change', () => { const f = [...file.files]; file.value = ''; if (f.length) addOwn(f); });
      const gallery = el('div', { class: 'charms' });
      let shown = '';
      controls.push({ sync: () => {
        if (state.tab !== 'collage' || C.page !== 'charm') return;
        loadTheme(C.theme);
        chipBtns.forEach(([id, b]) => b.setAttribute('aria-pressed', id === C.theme ? 'true' : 'false'));
        const packs = FL.STICKERS[C.theme] || [], sig = `${C.theme}|${own.length}|${packs.length}`;
        if (sig === shown) return;
        shown = sig;
        gallery.replaceChildren();
        const items = C.theme === 'own' ? own : [...packs, ...FL.CHARMS.filter((c) => c.theme === C.theme)];
        for (const it of items) {
          let pic;
          if (it.layers) {
            pic = makeCanvas(96, 96);
            FL.drawCharm(pic.getContext('2d'), it, { x: 48, y: 48, size: 80, outline: true });
          } else pic = el('img', { src: it.url, alt: '', loading: 'lazy', draggable: 'false' });
          const b = el('div', { class: 'charmBtn', role: 'button', tabindex: '0', title: it.name, 'aria-label': it.name, draggable: 'true', onclick: () => addAny(it.id),
            onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); addAny(it.id); } },
            ondragstart: (e) => { e.dataTransfer.setData(DRAG_TYPE, it.id); e.dataTransfer.effectAllowed = 'copy'; } }, [pic]);
          if (C.theme === 'own') b.append(el('span', { class: 'rm', text: '×', title: 'Bỏ khỏi thư viện', onclick: (e) => {
            e.stopPropagation();
            own.splice(own.indexOf(it), 1);
            C.charms = C.charms.filter((x) => x.id !== it.id);
            select(null);
            storeOwn(); app.syncAll(); redrawTop();
          } }));
          gallery.append(b);
        }
        if (C.theme === 'own') gallery.append(el('button', { class: 'charmBtn add', text: '+', title: 'Thêm ảnh PNG/WebP của bạn', 'aria-label': 'Thêm sticker riêng', onclick: () => file.click() }));
      } });

      const o = { target: active, after: charmChanged };
      const tint = colorRow('Màu', (c) => c.color, (c, v) => { c.color = v; }, o);
      controls.push({ sync: () => { tint.style.display = active() && charmDef(active()) ? '' : 'none'; } });
      const edit = el('div', { class: 'charmEdit' }, [
        pair(sliderRow('Cỡ', [4, 100], () => 18, (c) => Math.round(c.size), (c, v) => { c.size = v; }, o),
          sliderRow('Xoay', [-180, 180], () => 0, (c) => c.rot, (c, v) => { c.rot = v; }, o)),
        el('div', { class: 'btnRow' }, [
          button('Lật', () => { active().flip = !active().flip; charmChanged(); }, 'small'),
          button('Nhân đôi', () => { const c = active(); C.charms.push({ ...c, x: clamp(c.x + 0.05, 0, 1), y: clamp(c.y + 0.05, 0, 1) }); select('charm', C.charms.length - 1); app.syncAll(); charmChanged(); }, 'small'),
          button('Lên trên', () => { const c = active(); C.charms.splice(C.active, 1); C.charms.push(c); select('charm', C.charms.length - 1); charmChanged(); }, 'small'),
          button('Xoá', removeActive, 'small'),
        ]),
      ]);
      const clear = button('Bỏ hết sticker', () => { C.charms = []; select(null); app.syncAll(); redrawTop(); }, 'small');
      const more = el('div', null, [tint, checkRow('Viền trắng', () => active() && active().outline, (v) => { if (active()) active().outline = v; }, charmChanged)]);
      controls.push({ sync: () => { edit.style.display = more.style.display = active() ? '' : 'none'; clear.style.display = C.charms.length ? '' : 'none'; } });
      return [chips, edit, gallery, more, file, clear,
        hint('Chạm hoặc kéo sticker vào ảnh ghép. Kéo để dời, kéo chấm tròn hoặc chụm hai ngón để phóng. Mục Của tôi: thêm PNG nền trong suốt của bạn.')];
    }

    function build() {
      const panel = $('panel-collage');
      const info = el('p', { class: 'hint lead' });
      controls.push({ sync: () => {
        const n = C.sel.length;
        if (tplOf()) info.textContent = n < need() ? `Mẫu này cần ${need()} ảnh, đang có ${n}. Chạm ảnh trong dải ảnh để thêm.` : `Mẫu dùng ${need()} ảnh${n > need() ? ` đầu tiên trong ${n} ảnh` : ''}.`;
        else info.textContent = layouts() ? `Đang ghép ${n} ảnh. Chạm dải ảnh để thêm hoặc bớt.` : `Chọn 1 đến ${MAX_PHOTOS} ảnh trong dải ảnh.`;
      } });
      const reset = button('Làm lại', () => {
        Object.assign(C, FRAME(), { charms: [], layout: 0 });
        const t = tplOf();
        if (t) { C.bg = t.bg; C.ink = t.ink; C.accent = t.accent; }
        C.texts = t ? FL.tpl.textItems(t) : [];
        views.clear();
        select(null);
        app.resetView();
        changed(true);
      }, 'small');
      reset.title = 'Bỏ chữ, sticker, vị trí ảnh và khung đã chỉnh; giữ ảnh và mẫu đang chọn';
      panel.append(el('div', { class: 'panelHead' }, [el('h2', { text: 'Ghép ảnh' }), reset]),
        seg('Phần', { tpl: 'Mẫu', frame: 'Khung', text: 'Chữ', charm: 'Sticker' }, () => C.page, (v) => { C.page = v; }, 'modes'));
      for (const [id, nodes] of [['tpl', [info, buildTemplates()]], ['frame', buildFrame()], ['text', buildText()], ['charm', buildCharms()]]) {
        const box = el('div', { class: 'mode' }, nodes);
        controls.push({ sync: () => { box.style.display = C.page === id ? '' : 'none'; } });
        panel.append(box);
      }

      const base3 = [['serif', 700], ['serif', 400], ['hand', 400], ['sans', 400], ['sans', 600], ['sans', 700]].map(([font, weight]) => ({ font, weight }));
      loadFonts(base3).then(() => { thumbs.forEach((f) => f()); if (base) redrawTop(); });

      const vp = $('viewport');
      const isCharm = (e) => state.tab === 'collage' && e.dataTransfer && [...e.dataTransfer.types].includes(DRAG_TYPE);
      vp.addEventListener('dragover', (e) => { if (isCharm(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
      vp.addEventListener('drop', (e) => {
        if (!isCharm(e)) return;
        e.preventDefault();
        const view = $('collageView'), [x, y] = toView(e);
        addAny(e.dataTransfer.getData(DRAG_TYPE), clamp(x / view.width, 0, 1), clamp(y / view.height, 0, 1));
      });
      loadOwn();
    }

    async function exportCollage() {
      if (state.busy || !ready()) return;
      const { ext, mime, quality } = app.exportFormat();
      app.setBusy(true);
      status('Đang ghép ảnh ở kích thước xuất…', false, true);
      try {
        await loadFonts(C.texts);
        const out = await drawBase(Math.min(C.size, app.maxSize()), ++C.token, true);
        if (!out) throw new Error('bị gián đoạn, hãy thử lại');
        drawTop(out.getContext('2d'), out.width, out.height, false);
        const blob = await new Promise((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error('không tạo được file'))), mime, quality));
        const name = `ghep_${FL.dayString(new Date())}_${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}_film.${ext}`;
        app.deliver([{ blob, name }]);
        status(`Đã xuất ${name} (${out.width}×${out.height}).`);
      } catch (e) {
        status(`Không xuất được ảnh ghép: ${e.message}`, true);
      } finally {
        app.setBusy(false);
      }
    }

    return { ready, export: exportCollage, build, enter, toggle, placeBox, pointerDown, pointerMove, pointerUp, pointerCancel, scale, wheel, key,
      changed: (sync) => { cache.clear(); changed(sync); }, // gọi từ ngoài: ảnh có thể đã đổi màu
      forget: (img) => { C.sel = C.sel.filter((x) => x !== img); views.delete(img); cache.delete(img); select(null); } };
  };
})();
