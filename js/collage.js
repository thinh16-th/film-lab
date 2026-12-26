/* Film Lab — tab Ghép: lưới tự do, mẫu dựng sẵn, chữ và ngày, charm kéo thả, xuất ảnh ghép.
   FL.initCollage(app) nhận các hàm dùng chung từ ui.js. */
(function () {
  'use strict';
  const FL = window.FL;
  const G = FL.geo;
  const MAX_PHOTOS = 9;
  const OWN_KEY = 'filmlab.charms';
  const DRAG_TYPE = 'application/x-filmlab-charm';

  FL.initCollage = function (app) {
    const { $, el, state, status, clamp, makeCanvas, ui } = app;
    const { sliderRow, selectRow, colorRow, checkRow, button, section, hint, controls } = ui;
    const today = FL.dayString(new Date());

    const C = state.collage = {
      sel: [], layout: 0, tpl: null, aspect: '3:4', gap: 2, radius: 0, bg: '#ffffff', fit: 'cover', size: 3000,
      ink: '#333333', accent: '#d9826b', font: 'auto', date: today, texts: { title: '', note: '' },
      charms: [], active: -1, theme: 'love',
      token: 0, timer: 0,
    };
    const own = [];        // charm riêng: {id, name, url, image}
    let base = null;       // bản xem trước chưa có chữ và charm
    let dragging = null;
    const thumbs = [];     // vẽ lại ảnh thu nhỏ của mẫu khi phông tải xong

    const tplOf = () => FL.TEMPLATES.find((t) => t.id === C.tpl) || null;
    const need = () => { const t = tplOf(); return t ? t.cells.length : 0; };
    const layouts = () => FL.collage.LAYOUTS[C.sel.length] || null;
    const canDraw = () => !!(tplOf() || layouts());
    const ready = () => (tplOf() ? C.sel.length >= need() : !!layouts());
    const active = () => C.charms[C.active] || null;
    const look = () => ({ bg: C.bg, ink: C.ink, accent: C.accent, font: C.font, date: FL.parseDay(C.date), texts: C.texts });

    /* ---------- Vẽ ---------- */
    function placeSource(ctx, src, cell, radius) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(cell.x, cell.y, cell.w, cell.h, radius);
      ctx.clip();
      if (C.fit === 'contain-blur') {
        const big = { x: cell.x - cell.w * 0.1, y: cell.y - cell.h * 0.1, w: cell.w * 1.2, h: cell.h * 1.2 };
        const f = FL.collage.fit(src.width, src.height, big, 'cover');
        // làm mờ bằng cách thu rất nhỏ rồi phóng lên: Safari chưa hỗ trợ ctx.filter
        const mid = makeCanvas(96, Math.max(1, Math.round(96 * src.height / src.width)));
        const tiny = makeCanvas(16, Math.max(1, Math.round(16 * src.height / src.width)));
        for (const [c, s] of [[mid, src], [tiny, mid], [mid, tiny]]) {
          const x = c.getContext('2d');
          x.imageSmoothingQuality = 'high';
          x.drawImage(s, 0, 0, c.width, c.height);
        }
        ctx.drawImage(mid, f.x, f.y, f.w, f.h);
        ctx.fillStyle = 'rgba(0,0,0,.12)';
        ctx.fillRect(cell.x, cell.y, cell.w, cell.h);
      }
      const f = FL.collage.fit(src.width, src.height, cell, C.fit === 'cover' ? 'cover' : 'contain');
      ctx.drawImage(src, f.x, f.y, f.w, f.h);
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
    async function drawPhoto(ctx, i, cell, radius, token) {
      const img = C.sel[i];
      if (!img) { placeholder(ctx, cell, i + 1); return true; }
      const cs = G.contentSize(img.w, img.h, img.geo);
      const k = Math.max(cell.w / cs.w, cell.h / cs.h);
      const src = await app.renderContent(img, Math.max(img.w, img.h) * Math.min(1, k * 1.05));
      if (token !== C.token) return false;
      placeSource(ctx, src, cell, radius);
      return true;
    }

    /** Nền + ảnh, chưa có chữ và charm. Trả về null nếu bị lượt vẽ mới thay thế. */
    async function drawBase(longSide, token) {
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
          const tile = makeCanvas(Math.max(1, Math.round(b.inner.w)), Math.max(1, Math.round(b.inner.h)));
          const tc = tile.getContext('2d');
          tc.imageSmoothingQuality = 'high';
          const r = Math.max((c.r || 0) * tile.width, C.radius / 100 * Math.min(tile.width, tile.height) / 2);
          if (!await drawPhoto(tc, i, { x: 0, y: 0, w: tile.width, h: tile.height }, r, token)) return null;
          FL.tpl.withBox(ctx, b, () => {
            FL.tpl.card(ctx, c, b, W);
            ctx.drawImage(tile, b.inner.x, b.inner.y, b.inner.w, b.inner.h);
            FL.tpl.tape(ctx, c, b, o);
          });
        }
      } else {
        const list = layouts();
        const layout = list[Math.min(C.layout, list.length - 1)];
        ctx.fillStyle = C.bg;
        ctx.fillRect(0, 0, W, H);
        const cells = FL.collage.cells(layout.rects, W, H, C.gap / 100 * Math.min(W, H));
        for (let i = 0; i < cells.length; i++) {
          if (!await drawPhoto(ctx, i, cells[i], C.radius / 100 * Math.min(cells[i].w, cells[i].h) / 2, token)) return null;
        }
      }
      return out;
    }

    const charmDef = (c) => FL.CHARMS.find((d) => d.id === c.id) || null;
    const charmImage = (c) => { const o = own.find((x) => x.id === c.id); return o ? o.image : null; };

    function drawTop(ctx, W, H) {
      const t = tplOf();
      if (t) FL.tpl.overlay(ctx, W, H, t, look());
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
      drawTop(ctx, view.width, view.height);
      app.layoutView();
    }

    /** Lên lịch dựng lại bản xem trước. sync = true: cập nhật cả nút và số thứ tự ảnh. */
    function changed(sync) {
      if (sync) { app.syncAll(); app.markThumbs(); }
      if (state.tab !== 'collage') return;
      clearTimeout(C.timer);
      C.timer = setTimeout(async () => {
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
      }, 120);
    }

    /* ---------- Ảnh được chọn ---------- */
    function toggle(img) {
      const at = C.sel.indexOf(img);
      if (at >= 0) C.sel.splice(at, 1);
      else if (C.sel.length < MAX_PHOTOS) C.sel.push(img);
      else { status(`Ghép tối đa ${MAX_PHOTOS} ảnh.`, true); return; }
      C.layout = 0;
      changed(true);
    }
    function enter() {
      C.sel = C.sel.filter((x) => state.images.includes(x));
      if (!C.sel.length) C.sel = state.images.slice(0, 4);
      changed(true);
    }

    function pickTemplate(t) {
      const prev = tplOf();
      C.tpl = t ? t.id : null;
      if (t) {
        C.bg = t.bg; C.ink = t.ink; C.accent = t.accent; C.radius = 0;
        // chỉ thay chữ khi user chưa tự sửa
        for (const k of ['title', 'note']) if (!C.texts[k] || (prev && C.texts[k] === prev[k])) C.texts[k] = t[k];
        for (const img of state.images) { // tự thêm ảnh còn thiếu
          if (C.sel.length >= t.cells.length) break;
          if (!C.sel.includes(img)) C.sel.push(img);
        }
      } else C.bg = '#ffffff';
      app.resetView();
      changed(true);
    }

    /* ---------- Charm ---------- */
    function addCharm(id, x, y) {
      if (!base) { status('Hãy chọn ảnh hoặc mẫu trước khi thêm charm.', true); return; }
      const def = FL.CHARMS.find((d) => d.id === id);
      const n = C.charms.length % 5;
      C.charms.push({ id, x: x === undefined ? 0.5 + (n - 2) * 0.06 : x, y: y === undefined ? 0.5 + (n - 2) * 0.04 : y,
        size: 18, rot: 0, color: def ? def.color : '#ffffff', flip: false, outline: true });
      C.active = C.charms.length - 1;
      app.syncAll();
      redrawTop();
    }
    function removeActive() {
      if (!active()) return;
      C.charms.splice(C.active, 1);
      C.active = -1;
      app.syncAll();
      redrawTop();
    }
    const charmChanged = () => { placeBox(); redrawTop(); };

    function placeBox() {
      const b = $('charmBox'), c = active(), view = $('collageView');
      const on = state.tab === 'collage' && !!c && !!base;
      b.style.display = on ? 'block' : 'none';
      if (!on) return;
      const px = c.size / 100 * Math.min(view.width, view.height);
      b.style.left = `${c.x * 100}%`;
      b.style.top = `${c.y * 100}%`;
      b.style.width = `${px / view.width * 100}%`;
      b.style.height = `${px / view.height * 100}%`;
      b.style.transform = `translate(-50%, -50%) rotate(${c.rot}deg)`;
    }

    /** Toạ độ con trỏ theo điểm ảnh của bản xem trước. */
    function toView(e) {
      const view = $('collageView'), r = view.getBoundingClientRect();
      return [(e.clientX - r.left) / r.width * view.width, (e.clientY - r.top) / r.height * view.height];
    }
    function hit(px, py) {
      const view = $('collageView'), W = view.width, H = view.height;
      for (let i = C.charms.length - 1; i >= 0; i--) {
        const c = C.charms[i], half = c.size / 100 * Math.min(W, H) / 2, t = -c.rot * Math.PI / 180;
        const dx = px - c.x * W, dy = py - c.y * H;
        if (Math.abs(dx * Math.cos(t) - dy * Math.sin(t)) <= half && Math.abs(dx * Math.sin(t) + dy * Math.cos(t)) <= half) return i;
      }
      return -1;
    }

    /** Trả về true nếu thao tác thuộc về charm (ui.js sẽ không kéo ảnh nữa). */
    function pointerDown(e) {
      const h = e.target.dataset ? e.target.dataset.charm : '';
      const view = $('collageView'), [px, py] = toView(e);
      if (h === 'del') { removeActive(); return true; }
      if (h === 'turn' && active()) {
        const c = active(), dx = px - c.x * view.width, dy = py - c.y * view.height;
        dragging = { kind: 'turn', c, d0: Math.hypot(dx, dy) || 1, a0: Math.atan2(dy, dx), size: c.size, rot: c.rot };
        return true;
      }
      const i = hit(px, py);
      if (i !== C.active) { C.active = i; app.syncAll(); placeBox(); }
      if (i < 0) return false;
      const c = active();
      dragging = { kind: 'move', c, px, py, x: c.x, y: c.y };
      return true;
    }
    function pointerMove(e) {
      if (!dragging) return;
      const view = $('collageView'), [px, py] = toView(e), c = dragging.c;
      if (dragging.kind === 'move') {
        c.x = clamp(dragging.x + (px - dragging.px) / view.width, 0, 1);
        c.y = clamp(dragging.y + (py - dragging.py) / view.height, 0, 1);
      } else {
        const dx = px - c.x * view.width, dy = py - c.y * view.height;
        c.size = Math.round(clamp(dragging.size * Math.hypot(dx, dy) / dragging.d0, 4, 100));
        let r = dragging.rot + (Math.atan2(dy, dx) - dragging.a0) * 180 / Math.PI;
        r = Math.round(((r + 540) % 360 + 360) % 360 - 180);
        c.rot = Math.abs(r) < 4 ? 0 : r; // hít về thẳng đứng
      }
      charmChanged();
    }
    function pointerUp() { if (dragging) { dragging = null; app.syncAll(); } }

    function key(e) {
      const c = active();
      if (!c) return false;
      const step = e.shiftKey ? 0.02 : 0.004;
      if (e.key === 'Delete' || e.key === 'Backspace') { removeActive(); return true; }
      if (e.key === 'Escape') { C.active = -1; app.syncAll(); placeBox(); return true; }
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
          const o = { bg: t.bg, ink: t.ink, accent: t.accent, font: 'auto', date: new Date(), texts: { title: t.title, note: t.note } };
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
        };
        if (t) {
          const c = document.createElement('canvas');
          paint(c);
          thumbs.push(() => paint(c));
          b.append(c);
        }
        b.append(el('span', { text: t ? `${name} (${t.cells.length})` : 'Lưới tự do, không dùng mẫu' }));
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

    function buildTexts() {
      const field = (label, k) => {
        const i = el('input', { type: 'text', maxlength: '120', 'aria-label': label });
        i.addEventListener('input', () => { C.texts[k] = i.value; redrawTop(); });
        controls.push({ sync: () => { if (document.activeElement !== i) i.value = C.texts[k]; } });
        return el('div', { class: 'row' }, [el('label', { text: label }), i]);
      };
      const date = el('input', { type: 'date', 'aria-label': 'Ngày' });
      date.addEventListener('change', () => { C.date = date.value || today; date.value = C.date; redrawTop(); });
      controls.push({ sync: () => { date.value = C.date; } });
      const o = { target: () => C, after: redrawTop };
      const s = section('Chữ và ngày', true, [
        el('div', { class: 'row' }, [el('label', { text: 'Ngày' }), date]),
        field('Tiêu đề', 'title'), field('Ghi chú', 'note'),
        selectRow('Phông chữ', { auto: 'Theo mẫu', serif: 'Có chân', hand: 'Viết tay', sans: 'Không chân' }, (c) => c.font, (c, v) => { c.font = v; }, o),
        colorRow('Màu chữ', (c) => c.ink, (c, v) => { c.ink = v; }, { target: () => C, after: () => changed(false) }),
        colorRow('Màu nhấn', (c) => c.accent, (c, v) => { c.accent = v; }, { target: () => C, after: () => changed(false) }),
      ]);
      controls.push({ sync: () => { s.style.display = tplOf() ? '' : 'none'; } });
      return s;
    }

    function buildCharms() {
      const chips = el('div', { class: 'chips' });
      const themes = [...FL.CHARM_THEMES, { id: 'own', name: 'Của tôi' }];
      const chipBtns = themes.map((t) => { const b = button(t.name, () => { C.theme = t.id; app.syncAll(); }, 'small'); chips.append(b); return [t.id, b]; });
      const file = el('input', { type: 'file', accept: 'image/png,image/webp,image/jpeg', multiple: '', hidden: '' });
      file.addEventListener('change', () => { const f = [...file.files]; file.value = ''; if (f.length) addOwn(f); });
      const gallery = el('div', { class: 'charms' });
      let shown = '';
      controls.push({ sync: () => {
        chipBtns.forEach(([id, b]) => b.classList.toggle('on', id === C.theme));
        const sig = C.theme + '|' + own.length;
        if (sig === shown) return;
        shown = sig;
        gallery.replaceChildren();
        const items = C.theme === 'own' ? own : FL.CHARMS.filter((c) => c.theme === C.theme);
        for (const it of items) {
          const c = makeCanvas(96, 96);
          FL.drawCharm(c.getContext('2d'), it.layers ? it : null, { x: 48, y: 48, size: 80, outline: true }, it.image);
          const b = el('div', { class: 'charmBtn', role: 'button', tabindex: '0', title: it.name, 'aria-label': it.name, draggable: 'true', onclick: () => addCharm(it.id),
            onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); addCharm(it.id); } },
            ondragstart: (e) => { e.dataTransfer.setData(DRAG_TYPE, it.id); e.dataTransfer.effectAllowed = 'copy'; } }, [c]);
          if (C.theme === 'own') b.append(el('span', { class: 'rm', text: '×', title: 'Bỏ khỏi thư viện', onclick: (e) => {
            e.stopPropagation();
            own.splice(own.indexOf(it), 1);
            C.charms = C.charms.filter((x) => x.id !== it.id);
            C.active = -1;
            storeOwn(); app.syncAll(); redrawTop();
          } }));
          gallery.append(b);
        }
        if (C.theme === 'own') gallery.append(el('button', { class: 'charmBtn add', text: '+', title: 'Thêm ảnh PNG/WebP của bạn', 'aria-label': 'Thêm charm riêng', onclick: () => file.click() }));
      } });

      const o = { target: active, after: charmChanged };
      const edit = el('div', { class: 'charmEdit' }, [
        sliderRow('Cỡ charm', [4, 100], () => 18, (c) => c.size, (c, v) => { c.size = v; }, o),
        sliderRow('Xoay', [-180, 180], () => 0, (c) => c.rot, (c, v) => { c.rot = v; }, o),
        colorRow('Màu charm', (c) => c.color, (c, v) => { c.color = v; }, { target: () => (active() && charmDef(active()) ? active() : null), after: charmChanged }),
        checkRow('Viền trắng (charm có sẵn)', () => active() && active().outline, (v) => { if (active()) active().outline = v; }, charmChanged),
        el('div', { class: 'btnRow' }, [
          button('Lật', () => { active().flip = !active().flip; charmChanged(); }),
          button('Nhân đôi', () => { const c = active(); C.charms.push({ ...c, x: clamp(c.x + 0.05, 0, 1), y: clamp(c.y + 0.05, 0, 1) }); C.active = C.charms.length - 1; app.syncAll(); charmChanged(); }),
          button('Lên trên', () => { const c = active(); C.charms.splice(C.active, 1); C.charms.push(c); C.active = C.charms.length - 1; charmChanged(); }),
          button('Xoá', removeActive),
        ]),
      ]);
      const clear = button('Bỏ hết charm', () => { C.charms = []; C.active = -1; app.syncAll(); redrawTop(); }, 'small');
      controls.push({ sync: () => { edit.style.display = active() ? '' : 'none'; clear.style.display = C.charms.length ? '' : 'none'; } });
      return section('Charm', true, [chips, gallery, file, edit, clear,
        hint('Bấm hoặc kéo charm vào ảnh ghép. Kéo để dời, kéo chấm tròn ở góc để phóng to và xoay, phím Delete để xoá.')]);
    }

    function build() {
      const panel = $('panel-collage');
      const tgt = () => C;
      const o = { target: tgt, after: () => changed(false) };
      const free = { target: () => (tplOf() ? null : C), after: () => { app.resetView(); changed(false); } };
      const info = el('p', { class: 'hint lead' });
      const layoutBox = el('div', { class: 'layouts' });
      controls.push({ sync: () => {
        const n = C.sel.length, t = tplOf(), list = t ? null : layouts();
        if (t) info.textContent = n < need() ? `Mẫu này cần ${need()} ảnh, đang có ${n}. Bấm ảnh trong hộp phim để chọn thêm.`
          : `Mẫu dùng ${need()} ảnh${n > need() ? ` đầu tiên trong ${n} ảnh đang chọn` : ''}. Bấm ảnh trong hộp phim để bỏ rồi chọn lại theo thứ tự.`;
        else info.textContent = list ? `Đang ghép ${n} ảnh. Bấm ảnh trong hộp phim để thêm hoặc bớt (2 đến ${MAX_PHOTOS} ảnh).`
          : `Đang chọn ${n} ảnh. Bấm ảnh trong hộp phim để chọn từ 2 đến ${MAX_PHOTOS} ảnh, hoặc chọn một mẫu.`;
        layoutBox.replaceChildren();
        (list || []).forEach((l, i) => {
          const b = el('button', { class: 'layoutBtn' + (i === Math.min(C.layout, list.length - 1) ? ' on' : ''), title: l.name, 'aria-label': l.name,
            onclick: () => { C.layout = i; changed(true); } });
          for (const [x, y, w, h] of l.rects) b.append(el('i', { style: `left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%` }));
          layoutBox.append(b);
        });
      } });
      panel.append(
        section(`Mẫu (${FL.TEMPLATES.length})`, true, [info, buildTemplates()]),
        buildTexts(),
        buildCharms(),
        section('Khung ghép', true, [
          layoutBox,
          selectRow('Tỉ lệ khung', Object.fromEntries(app.ASPECTS.map((a) => [a, a])), (c) => c.aspect, (c, v) => { c.aspect = v; }, free),
          sliderRow('Khoảng cách', [0, 10], () => 2, (c) => c.gap, (c, v) => { c.gap = v; }, free),
          selectRow('Ảnh trong ô', { cover: 'Lấp đầy ô (cắt bớt)', 'contain-blur': 'Nằm trọn, nền mờ từ ảnh', 'contain-color': 'Nằm trọn, nền một màu' },
            (c) => c.fit, (c, v) => { c.fit = v; }, o),
          sliderRow('Bo góc', [0, 100], () => 0, (c) => c.radius, (c, v) => { c.radius = v; }, o),
          colorRow('Màu nền', (c) => c.bg, (c, v) => { c.bg = v; }, o),
          selectRow('Cạnh dài', { 2000: '2000 px', 3000: '3000 px', 4000: '4000 px', 6000: '6000 px' },
            (c) => String(c.size), (c, v) => { c.size = parseInt(v, 10); }, { target: tgt, after: () => {} }),
          hint('Cạnh dài là kích thước khi xuất. Mỗi ảnh giữ màu, xoay và crop đã chỉnh ở các tab khác. Tỉ lệ và khoảng cách của mẫu là cố định.'),
        ]));

      const sample = 'aăâđêôơưậệộẢ1';
      Promise.all(['700 20px Lora', '400 20px Lora', '400 20px "Patrick Hand"', '400 20px "Be Vietnam Pro"', '600 20px "Be Vietnam Pro"', '700 20px "Be Vietnam Pro"']
        .map((f) => document.fonts.load(f, sample))).then(() => { thumbs.forEach((f) => f()); if (base) redrawTop(); }, () => {});

      const vp = $('viewport');
      const isCharm = (e) => state.tab === 'collage' && e.dataTransfer && [...e.dataTransfer.types].includes(DRAG_TYPE);
      vp.addEventListener('dragover', (e) => { if (isCharm(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
      vp.addEventListener('drop', (e) => {
        if (!isCharm(e)) return;
        e.preventDefault();
        const view = $('collageView'), [x, y] = toView(e);
        addCharm(e.dataTransfer.getData(DRAG_TYPE), clamp(x / view.width, 0, 1), clamp(y / view.height, 0, 1));
      });
      loadOwn();
    }

    async function exportCollage() {
      if (state.busy || !ready()) return;
      const { ext, mime, quality } = app.exportFormat();
      app.setBusy(true);
      status('Đang ghép ảnh ở kích thước xuất…', false, true);
      try {
        const out = await drawBase(Math.min(C.size, app.maxSize()), ++C.token);
        if (!out) throw new Error('bị gián đoạn, hãy thử lại');
        drawTop(out.getContext('2d'), out.width, out.height);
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

    return { ready, export: exportCollage, build, enter, toggle, changed, placeBox, pointerDown, pointerMove, pointerUp, key,
      forget: (img) => { C.sel = C.sel.filter((x) => x !== img); } };
  };
})();
