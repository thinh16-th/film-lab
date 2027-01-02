/* Film Lab — tab Ghép: khung ghép tự do, mẫu dựng sẵn, chữ, nhãn dán, xuất ảnh ghép.
   FL.initCollage(app) nhận các hàm dùng chung từ ui.js. */
(function () {
  'use strict';
  const FL = window.FL;
  const G = FL.geo;
  const MAX_PHOTOS = 16;
  const OWN_KEY = 'filmlab.charms';
  const DRAG_TYPE = 'application/x-filmlab-charm';

  FL.initCollage = function (app) {
    const { $, el, state, status, clamp, makeCanvas, ui } = app;
    const { sliderRow, selectRow, colorRow, checkRow, button, seg, pair, hint, controls } = ui;
    const today = FL.dayString(new Date());

    const FRAME = () => ({ aspect: '3:4', pad: 4, gap: 2, radius: 0, bg: '#ffffff', bgMode: 'color', fit: 'contain', tplFit: 'cover', blend: 40 });
    const C = state.collage = {
      ...FRAME(), sel: [], layout: 0, slots: 0, tpl: null, // slots: số ô của khung cơ bản đã chọn, 0 = theo số ảnh
      size: 3000,
      ink: '#333333', accent: '#d9826b', date: today,
      texts: [],                 // mục chữ, xem FL.tpl.drawText
      charms: [],
      active: -1, text: -1, photo: -1, // đang chọn: nhãn dán, chữ, ảnh (nhiều nhất một thứ)
      page: 'tpl', token: 0, timer: 0,
    };
    const own = [];        // nhãn dán user đã lấy từ máy: {id, name, url, image}
    const views = new Map();  // ảnh -> {z, x, y}: phóng và dời trong ô
    const cache = new Map();  // ảnh -> canvas đã chỉnh màu, cỡ xem trước
    const boxes = new WeakMap(); // mục chữ -> ô bao lần vẽ gần nhất
    let base = null;       // bản xem trước chưa có chữ và charm
    let dragging = null;
    const thumbs = [];     // vẽ lại ảnh thu nhỏ của mẫu khi phông tải xong

    const tplOf = () => FL.TEMPLATES.find((t) => t.id === C.tpl) || null;
    const need = () => { const t = tplOf(); return t ? t.cells.length : C.slots; };
    const layouts = () => FL.collage.LAYOUTS[C.slots || C.sel.length] || null;
    const canDraw = () => !!(tplOf() || layouts());
    const ready = () => (tplOf() || !!layouts()) && C.sel.length >= need();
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
          : FL.collage.tighten(rects, rects.map((_, n) => { const i = C.sel[n], s = i && G.contentSize(i.w, i.h, i.geo); return s ? s.w / s.h : 1; }), W, H, C.gap * m, C.pad * m);
      return cells.map((c) => ({ ...c, rot: 0, cx: c.x + c.w / 2, cy: c.y + c.h / 2 }));
    }

    /* ---------- Vẽ ---------- */
    /** Ảnh đã chỉnh màu. Xem trước: lấy bản nhớ sẵn. Xuất: dựng đúng cỡ cần. */
    async function sourceOf(img, side, exporting) {
      const token = C.token, how = { stamp: !tplOf() && C.fit === 'contain' || !!tplOf() && C.tplFit === 'contain', alive: () => token === C.token }; // ô cắt bớt ảnh thì bỏ dấu ngày để khỏi bị cụt
      if (exporting) return app.renderContent(img, side, how);
      if (!cache.has(img) || cache.get(img).stamp !== how.stamp) {
        const src = await app.renderContent(img, C.sel.length > 9 ? 600 : C.sel.length > 4 ? 900 : 1300, how);
        if (!src) return null; // đã có lượt vẽ mới hơn
        const c = makeCanvas(src.width, src.height);
        c.getContext('2d').drawImage(src, 0, 0);
        c.stamp = how.stamp;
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
      const src = C.sel[0] && (C.bgMode === 'blur' || C.bgMode === 'gradient') ? await sourceOf(C.sel[0], 400, exporting) : null;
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

    const charmImage = (c) => { const o = own.find((x) => x.id === c.id); return o ? o.image : null; };

    function drawTop(ctx, W, H, keep) {
      const t = tplOf(), o = look();
      if (t) FL.tpl.overlay(ctx, W, H, t, o);
      for (const x of C.texts) { const b = FL.tpl.drawText(ctx, W, H, x, o); if (keep) boxes.set(x, b); }
      const m = Math.min(W, H);
      for (const c of C.charms) {
        const image = charmImage(c);
        if (image) FL.drawCharm(ctx, image, { ...c, x: c.x * W, y: c.y * H, size: c.size / 100 * m });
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
      if (!tplOf() && C.sel.length > C.slots) { // nhiều ảnh hơn số ô: khung lại theo số ảnh
        if (C.slots) status(`Đã chuyển sang khung ${C.sel.length} ảnh.`);
        C.slots = 0;
      }
      if (!C.slots) C.layout = 0;
      C.photo = -1;
      changed(true);
    }
    function enter() {
      cache.clear(); // ảnh có thể vừa được chỉnh ở tab khác
      for (const img of [...views.keys()]) if (!state.images.includes(img)) views.delete(img);
      C.sel = C.sel.filter((x) => state.images.includes(x));
      C.photo = -1;
      if (!C.sel.length) C.sel = state.images.slice(0, need() || 4);
      changed(true);
    }
    /** Lấy thêm ảnh chưa dùng cho đủ n ô. */
    function fillSlots(n, from) {
      for (const img of from) {
        if (C.sel.length >= n) break;
        if (!C.sel.includes(img)) C.sel.push(img);
      }
    }
    /** Vừa nạp thêm ảnh khi đang ở tab Ghép. */
    function added(imgs) {
      fillSlots(need() || (C.sel.length ? 0 : 4), imgs);
      changed(true);
    }
    /** Chọn khung cơ bản n ô; ô thiếu ảnh để trống, chạm vào để thêm. */
    function pickBasic(n, layout) {
      C.sel = C.sel.slice(0, n);
      pickTemplate(null);
      C.slots = n;
      C.layout = layout;
      fillSlots(n, state.images);
      changed(true);
    }

    function pickTemplate(t) {
      const had = tplOf();
      C.tpl = t ? t.id : null;
      C.slots = 0;
      C.texts = [...(t ? FL.tpl.textItems(t) : []), ...C.texts.filter((x) => !x.tpl)]; // giữ chữ user tự thêm
      select(null);
      if (t) {
        C.bg = t.bg; C.ink = t.ink; C.accent = t.accent; C.radius = 0;
        fillSlots(t.cells.length, state.images);
      } else if (had) C.bg = '#ffffff'; // rời mẫu thì bỏ màu nền của mẫu, còn nền user chọn cho khung thì giữ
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

    /* ---------- Nhãn dán ---------- */
    function addCharm(id, x, y) {
      if (!base) { status('Hãy chọn ảnh hoặc mẫu trước khi thêm nhãn dán.', true); return; }
      const n = C.charms.length % 5;
      C.charms.push({ id, x: x === undefined ? 0.5 + (n - 2) * 0.06 : x, y: y === undefined ? 0.5 + (n - 2) * 0.04 : y,
        size: 26, rot: 0, flip: false, outline: own.find((o) => o.id === id).clear });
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

    /** Ô bao của nhãn dán hoặc chữ đang chọn, theo điểm ảnh bản xem trước. */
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

    /** Trả về true nếu thao tác thuộc về nhãn dán, chữ hoặc ảnh trong ô (ui.js sẽ không dời cả khung nữa).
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
      if (i >= 0 && !C.sel[i]) { dragging = { kind: 'empty', px, py }; return true; }
      if (i < 0) {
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
      if (dragging.kind === 'empty') { const [x, y] = toView(e); if (Math.hypot(x - dragging.px, y - dragging.py) > $('collageView').width * 0.03) dragging.kind = 'none'; return; }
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
      if (d.kind === 'empty') { $('fileInput').click(); return; } // ô trống: mở chỗ chọn ảnh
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

    /* ---------- Nhãn dán lấy từ máy ---------- */
    const loadImage = (url) => new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('ảnh hỏng'));
      i.src = url;
    });
    function storeOwn() {
      try { localStorage.setItem(OWN_KEY, JSON.stringify(own.map(({ id, name, url, clear }) => ({ id, name, url, clear })))); }
      catch (e) { status('Bộ nhớ trình duyệt đã đầy: nhãn dán mới chỉ dùng được trong lần mở này. Bỏ bớt nhãn cũ để lưu.', true); }
    }
    async function loadOwn() {
      let list = [];
      try { list = JSON.parse(localStorage.getItem(OWN_KEY) || '[]'); } catch (e) { list = []; }
      for (const x of Array.isArray(list) ? list : []) {
        if (!x || typeof x.url !== 'string' || !x.url.startsWith('data:image/')) continue;
        try { own.push({ id: String(x.id), name: String(x.name), url: x.url, clear: x.clear !== false, image: await loadImage(x.url) }); } catch (e) { /* bỏ qua nhãn hỏng */ }
      }
      app.syncAll();
    }
    /** Đưa một hình vào thư viện: thu nhỏ, cắt bỏ mép trong suốt. source: ImageBitmap, ảnh hoặc canvas. */
    async function keep(id, name, source) {
      const k = Math.min(1, 480 / Math.max(source.width, source.height));
      const w = Math.max(1, Math.round(source.width * k)), h = Math.max(1, Math.round(source.height * k));
      const c = makeCanvas(w, h), ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, 0, 0, w, h);
      const d = ctx.getImageData(0, 0, w, h).data;
      let x0 = w, y0 = h, x1 = -1, y1 = -1, clear = false;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const a = d[(y * w + x) * 4 + 3];
        if (a < 200) clear = true;
        if (a > 8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      }
      if (x1 < 0) throw new Error('hình trống');
      const out = makeCanvas(x1 - x0 + 1, y1 - y0 + 1);
      out.getContext('2d').drawImage(c, -x0, -y0);
      const url = out.toDataURL('image/webp', 0.9); // Safari trả về PNG; cả hai đều giữ nền trong suốt
      own.unshift({ id, name, url, clear, image: await loadImage(url) });
      storeOwn();
    }
    /** Thêm các file hình vào thư viện rồi dán luôn lên ảnh ghép. */
    async function addFiles(files) {
      const bad = [];
      let n = 0;
      for (const f of files) {
        try {
          const url = URL.createObjectURL(f);
          try {
            const id = `own-${Date.now()}-${own.length}-${n}`;
            await keep(id, f.name || 'Nhãn dán', await loadImage(url));
            addCharm(id);
            n++;
          } finally { URL.revokeObjectURL(url); }
        } catch (e) { bad.push(f.name || 'hình vừa dán'); }
      }
      app.syncAll();
      if (bad.length) status(`Không đọc được: ${bad.slice(0, 3).join(', ')}`, true);
    }
    /** Emoji vẽ bằng bộ emoji của chính máy đang dùng. */
    async function addEmoji(ch) {
      const id = `emoji-${ch}`;
      if (!own.some((o) => o.id === id)) {
        const c = makeCanvas(400, 400), x = c.getContext('2d');
        x.font = '260px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText(ch, 200, 210);
        try { await keep(id, ch, c); } catch (e) { status('Máy này không vẽ được emoji đó.', true); return; }
      }
      addCharm(id);
    }
    const imageFiles = (data) => [...(data ? data.files : [])].filter((f) => f.type.startsWith('image/'));
    async function pasteClipboard() {
      try {
        const files = [];
        let text = '';
        for (const it of await navigator.clipboard.read()) {
          const type = it.types.find((t) => t === 'image/png') || it.types.find((t) => t.startsWith('image/'));
          if (type) files.push(new File([await it.getType(type)], 'Hình đã dán', { type }));
          else if (it.types.includes('text/plain')) text += await (await it.getType('text/plain')).text();
        }
        const emoji = FL.emojiOf(text);
        if (files.length) await addFiles(files);
        for (const ch of emoji) await addEmoji(ch);
        if (!files.length && !emoji.length) status('Chưa có hình nào được sao chép. Hãy sao chép một hình rồi bấm Dán.', true);
      } catch (e) {
        status('Trình duyệt không cho đọc hình đã sao chép. Hãy chạm giữ vào ô bên dưới rồi chọn Dán.', true);
      }
    }

    /* ---------- Bảng điều khiển ---------- */
    const RATIOS = { '3:4': '3:4', '1:1': '1:1', '4:3': '4:3', '4:5': '4:5', '2:3': '2:3', '9:16': '9:16' };
    /** Khung cơ bản: lưới theo số ảnh, kèm tỉ lệ khung. */
    function buildBasic() {
      const btns = FL.collage.BASIC.map(([n, k]) => {
        const l = FL.collage.LAYOUTS[n][k];
        const pic = el('div', { class: 'mini' }, l.rects.map(([x, y, w, h]) => el('i', { style: `left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%` })));
        const b = el('button', { class: 'basicBtn', title: `${n} ảnh, ${l.name}`, onclick: () => pickBasic(n, k) }, [pic, el('b', { text: `${n} ảnh` }), el('span', { text: n === 1 ? 'có viền' : l.name })]);
        return [n, k, b, pic];
      });
      controls.push({ sync: () => {
        const n = tplOf() ? 0 : C.slots || C.sel.length;
        for (const [c, k, b, pic] of btns) { b.setAttribute('aria-pressed', c === n && k === C.layout ? 'true' : 'false'); pic.style.aspectRatio = C.aspect.replace(':', '/'); }
      } });
      const ratio = seg('Tỉ lệ khung', RATIOS, () => (tplOf() ? '' : C.aspect), (v) => {
        if (tplOf()) pickBasic(C.sel.length || 4, 0); // mẫu có tỉ lệ riêng: chọn tỉ lệ là chuyển sang khung cơ bản
        C.aspect = v;
        app.resetView();
        changed(false);
      });
      return el('div', { class: 'basic' }, [el('div', { class: 'catTitle', text: 'Khung cơ bản' }), el('div', { class: 'ratio' }, [el('span', { text: 'Tỉ lệ' }), ratio]), el('div', { class: 'basics' }, btns.map((x) => x[2]))]);
    }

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
        const c = makeCanvas(Math.round(160 * G.parseAspect(t.aspect)), 160);
        thumbs.push(() => paint(c));
        b.append(c);
        b.append(el('span', { text: `${name} (${t.cells.length})` }));
        btns.push([t.id, b]);
        return b;
      };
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

    /* --- Trang Nhãn dán --- */
    function buildStickers() {
      const file = el('input', { type: 'file', accept: 'image/*', multiple: '', hidden: '' });
      file.addEventListener('change', () => { const f = [...file.files]; file.value = ''; if (f.length) addFiles(f); });
      const canRead = !!(navigator.clipboard && navigator.clipboard.read);

      /* Ô nhận từ bàn phím: emoji là chữ, nhãn dán (Memoji, Gboard) được bàn phím chèn vào như hình. */
      const box = el('div', { class: 'keyBox', contenteditable: 'true', role: 'textbox', 'aria-label': 'Chọn emoji hoặc nhãn dán từ bàn phím', 'data-hint': 'Chạm để mở bàn phím, chọn emoji hoặc nhãn dán' });
      const take = async () => {
        const text = box.textContent, pics = [...box.querySelectorAll('img')];
        box.replaceChildren();
        for (const p of pics) {
          try {
            const id = `own-${Date.now()}-${own.length}`;
            await keep(id, 'Nhãn dán', await loadImage(p.src));
            addCharm(id);
          } catch (e) { status('Không lấy được nhãn dán này từ bàn phím. Hãy lưu nó thành ảnh rồi bấm "Ảnh, tệp".', true); }
        }
        for (const ch of FL.emojiOf(text)) await addEmoji(ch);
      };
      box.addEventListener('input', (e) => { if (!e.isComposing) take(); });
      box.addEventListener('compositionend', take);

      const gallery = el('div', { class: 'charms' });
      let shown = '';
      controls.push({ sync: () => {
        const sig = own.map((o) => o.id).join();
        if (sig === shown && gallery.childElementCount) return;
        shown = sig;
        gallery.replaceChildren(...own.map((it) => el('div', { class: 'charmBtn', role: 'button', tabindex: '0', title: it.name, 'aria-label': it.name, draggable: 'true', onclick: () => addCharm(it.id),
          onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); addCharm(it.id); } },
          ondragstart: (e) => { e.dataTransfer.setData(DRAG_TYPE, it.id); e.dataTransfer.effectAllowed = 'copy'; } }, [
          el('img', { src: it.url, alt: '', draggable: 'false' }),
          el('span', { class: 'rm', text: '×', title: 'Bỏ khỏi danh sách', onclick: (e) => {
            e.stopPropagation();
            own.splice(own.indexOf(it), 1);
            C.charms = C.charms.filter((x) => x.id !== it.id);
            select(null);
            storeOwn(); app.syncAll(); redrawTop();
          } })])));
        if (!own.length) gallery.append(el('p', { class: 'hint lead', text: 'Nhãn dán bạn đã dùng sẽ hiện ở đây.' }));
      } });

      const o = { target: active, after: charmChanged };
      const edit = el('div', { class: 'charmEdit' }, [
        pair(sliderRow('Cỡ', [4, 100], () => 26, (c) => Math.round(c.size), (c, v) => { c.size = v; }, o),
          sliderRow('Xoay', [-180, 180], () => 0, (c) => c.rot, (c, v) => { c.rot = v; }, o)),
        el('div', { class: 'btnRow' }, [
          button('Lật', () => { active().flip = !active().flip; charmChanged(); }, 'small'),
          button('Nhân đôi', () => { const c = active(); C.charms.push({ ...c, x: clamp(c.x + 0.05, 0, 1), y: clamp(c.y + 0.05, 0, 1) }); select('charm', C.charms.length - 1); app.syncAll(); charmChanged(); }, 'small'),
          button('Lên trên', () => { const c = active(); C.charms.splice(C.active, 1); C.charms.push(c); select('charm', C.charms.length - 1); charmChanged(); }, 'small'),
          button('Xoá', removeActive, 'small'),
        ]),
        checkRow('Viền trắng', () => active() && active().outline, (v) => { if (active()) active().outline = v; }, charmChanged),
      ]);
      const clear = button('Bỏ hết nhãn dán trên ảnh', () => { C.charms = []; select(null); app.syncAll(); redrawTop(); }, 'small');
      controls.push({ sync: () => { edit.style.display = active() ? '' : 'none'; clear.style.display = C.charms.length ? '' : 'none'; } });
      return [el('div', { class: 'btnRow' }, [button('Ảnh, tệp', () => file.click(), 'primary'), ...(canRead ? [button('Dán hình đã sao chép', pasteClipboard)] : [])]),
        box, file, edit, gallery, clear,
        hint('Hình nền trong suốt (PNG, WebP) cho kết quả đẹp nhất. iPhone: trong app Ảnh, chạm giữ vào người hoặc vật rồi chọn Sao chép, quay lại đây bấm Dán. Kéo để dời, kéo chấm tròn hoặc chụm hai ngón để phóng.')];
    }

    function build() {
      const panel = $('panel-collage');
      const info = el('p', { class: 'hint lead' });
      controls.push({ sync: () => {
        const n = C.sel.length;
        if (need()) info.textContent = n < need() ? `Cần ${need()} ảnh, đang có ${n}. Chạm ô trống để thêm ảnh.` : `${tplOf() ? 'Mẫu' : 'Khung'} dùng ${need()} ảnh${n > need() ? ` đầu tiên trong ${n} ảnh` : ''}.`;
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
      reset.title = 'Bỏ chữ, nhãn dán, vị trí ảnh và khung đã chỉnh; giữ ảnh và mẫu đang chọn';
      panel.append(el('div', { class: 'panelHead' }, [el('h2', { text: 'Ghép ảnh' }), reset]),
        seg('Phần', { tpl: 'Mẫu', frame: 'Khung', text: 'Chữ', charm: 'Nhãn dán' }, () => C.page, (v) => { C.page = v; }, 'modes'));
      for (const [id, nodes] of [['tpl', [info, buildBasic(), buildTemplates()]], ['frame', buildFrame()], ['text', buildText()], ['charm', buildStickers()]]) {
        const box = el('div', { class: 'mode' }, nodes);
        controls.push({ sync: () => { box.style.display = C.page === id ? '' : 'none'; } });
        panel.append(box);
      }

      const base3 = [['serif', 700], ['serif', 400], ['hand', 400], ['sans', 400], ['sans', 600], ['sans', 700]].map(([font, weight]) => ({ font, weight }));
      loadFonts(base3).then(() => {
        if (base) redrawTop();
        const list = thumbs.slice(), step = () => { const f = list.shift(); if (f) { f(); setTimeout(step, 0); } }; // mỗi nhịp một mẫu, để tab mở ra ngay
        step();
      });

      const vp = $('viewport');
      const isCharm = (e) => state.tab === 'collage' && e.dataTransfer && [...e.dataTransfer.types].includes(DRAG_TYPE);
      vp.addEventListener('dragover', (e) => { if (isCharm(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
      vp.addEventListener('drop', (e) => {
        if (!isCharm(e)) return;
        e.preventDefault();
        const view = $('collageView'), [x, y] = toView(e);
        addCharm(e.dataTransfer.getData(DRAG_TYPE), clamp(x / view.width, 0, 1), clamp(y / view.height, 0, 1));
      });
      window.addEventListener('paste', (e) => { // Ctrl+V trên máy tính, hoặc nhãn dán do bàn phím gửi dạng file
        if (state.tab !== 'collage' || state.busy) return;
        const files = imageFiles(e.clipboardData);
        if (!files.length) return;
        e.preventDefault();
        C.page = 'charm';
        addFiles(files);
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
        if (await app.deliver([{ blob, name }])) status('Bỏ qua: ảnh ghép này đã lưu.');
        else status(`Đã xuất ${name} (${out.width}×${out.height}).`);
      } catch (e) {
        status(`Không xuất được ảnh ghép: ${e.message}`, true);
      } finally {
        app.setBusy(false);
      }
    }

    return { ready, export: exportCollage, build, enter, leave: () => { clearTimeout(C.timer); C.token++; }, // bỏ lượt vẽ dở, vì nó dùng chung engine với ảnh đang chỉnh
       added, toggle, placeBox, pointerDown, pointerMove, pointerUp, pointerCancel, scale, wheel, key,
      changed: (sync) => { cache.clear(); changed(sync); }, // gọi từ ngoài: ảnh có thể đã đổi màu
      forget: (img) => { C.sel = C.sel.filter((x) => x !== img); views.delete(img); cache.delete(img); select(null); } };
  };
})();
