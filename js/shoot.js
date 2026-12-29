/* Film Lab — tab Chụp: khung ngắm có màu máy film, chụp, cuộn phim cất trong trình duyệt, lưu qua bảng chia sẻ. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});

  /* ---------- Phần tính toán, không đụng DOM ---------- */
  const RATIO = { '3:4': 3 / 4, '1:1': 1, '9:16': 9 / 16 }, SIDES = [960, 720, 540];
  const S = FL.shoot = { ASPECTS: Object.keys(RATIO) };
  /** Vùng giữ lại (0..1) theo tỉ lệ, nằm giữa. Ảnh ngang thì tỉ lệ cũng nằm ngang. aspect rỗng: giữ cả ảnh. */
  S.crop = function (w, h, aspect) {
    const r = RATIO[aspect];
    if (!r) return { x: 0, y: 0, w: 1, h: 1 };
    const want = w > h ? 1 / r : r, have = w / h;
    const cw = have > want ? want / have : 1, ch = have > want ? 1 : have / want;
    return { x: (1 - cw) / 2, y: (1 - ch) / 2, w: cw, h: ch };
  };
  S.fit = (w, h, max) => { const k = Math.min(1, max / Math.max(w, h)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; };
  S.fileName = function (item) {
    const d = new Date(item.time), p = (n) => String(n).padStart(2, '0');
    return `FilmLab_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.jpg`;
  };
  /** Các tấm mà nút Lưu, Xoá sẽ áp dụng. sel: Set id đang chọn, hoặc null khi không ở chế độ chọn. */
  S.targets = (items, sel, view) => (view ? [view] : items.filter((x) => (sel ? sel.has(x.id) : !x.shared)));
  /** Mỗi hình mất quá 45 ms thì hạ cỡ khung ngắm một bậc. */
  S.nextSide = (side, ms) => (ms > 45 ? SIDES[Math.min(SIDES.length - 1, SIDES.indexOf(side) + 1)] : side);
  S.explain = function (e) {
    switch (e && e.name) {
      case 'NotAllowedError': case 'SecurityError': return 'Chưa có quyền dùng camera. Trong Safari, bấm nút bên trái ô địa chỉ, mở cài đặt trang web, đặt Camera thành Cho phép rồi tải lại trang. Hoặc dùng Camera gốc.';
      case 'NotFoundError': case 'OverconstrainedError': return 'Không thấy camera trên máy này.';
      case 'NotReadableError': case 'AbortError': return 'Camera đang bận, có thể ứng dụng khác đang dùng. Đóng ứng dụng đó rồi thử lại.';
      case 'NoApi': return 'Trình duyệt này không cho trang web dùng camera. Nếu đang mở từ Zalo, Facebook, hãy mở lại bằng Safari.';
      default: return `Không mở được camera: ${(e && e.message) || 'lỗi không rõ'}`;
    }
  };

  /* ---------- Cuộn phim cất trong IndexedDB ---------- */
  function openRoll() {
    let db = null;
    const ready = new Promise((ok, no) => {
      const q = indexedDB.open('filmlab', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('roll', { keyPath: 'id' });
      q.onsuccess = () => { db = q.result; ok(); };
      q.onerror = () => no(q.error);
      q.onblocked = () => no(new Error('đang mở ở tab khác'));
    });
    ready.catch(() => {});
    const run = async (mode, f) => {
      await ready;
      return new Promise((ok, no) => {
        const t = db.transaction('roll', mode), q = f(t.objectStore('roll'));
        t.oncomplete = () => ok(q.result);
        t.onerror = t.onabort = () => no(t.error || new Error('không ghi được'));
      });
    };
    return { all: () => run('readonly', (s) => s.getAll()), put: (x) => run('readwrite', (s) => s.put(x)), del: (id) => run('readwrite', (s) => s.delete(id)) };
  }

  const ICON = {
    clock: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.500 1.500M9 2h6"/>',
    grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    flip: '<path d="M20 11a8 8 0 0 0-14.500-3.500L4 9M4 4v5h5M4 13a8 8 0 0 0 14.500 3.500L20 15M20 20v-5h-5"/>',
    phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
    back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
  const PREF = 'filmlab.shoot';

  FL.initShoot = function (app) {
    const { $, el, state, status, makeCanvas } = app;
    const box = $('shoot');
    const pref = { cam: 'ccd', aspect: '3:4', grid: false, timer: 0, front: false };
    try {
      const old = JSON.parse(localStorage.getItem(PREF)) || {};
      if (FL.cameraById(old.cam)) pref.cam = old.cam;
      if (S.ASPECTS.includes(old.aspect)) pref.aspect = old.aspect;
      pref.grid = !!old.grid; pref.front = !!old.front;
      if ([0, 3, 10].includes(old.timer)) pref.timer = old.timer;
    } catch (e) { /* chưa có hoặc hỏng: dùng mặc định */ }
    const keep = () => { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch (e) { /* chế độ riêng tư */ } };

    const icon = (k, label, onclick, cls) => { const b = el('button', { class: 'shBtn ' + (cls || ''), 'aria-label': label, title: label, onclick }); b.innerHTML = svg(k); return b; };
    const text = (label, onclick, cls) => el('button', { class: 'btn ' + (cls || ''), text: label, onclick });

    /* ----- Khung ngắm ----- */
    const canvas = makeCanvas(3, 4), feed = makeCanvas(3, 4), video = el('video', { playsinline: '', muted: '', 'aria-hidden': 'true' });
    video.muted = true;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Khung ngắm');
    const lines = el('div', { class: 'shGrid', 'aria-hidden': 'true' }), safe = el('div', { class: 'shSafe', 'aria-hidden': 'true' }), blink = el('div', { class: 'shBlink', 'aria-hidden': 'true' });
    const count = el('div', { class: 'shCount', 'aria-live': 'assertive' });
    const finder = el('div', { class: 'shFinder' }, [canvas, lines, safe, blink]);
    const why = el('p', { text: 'Camera chỉ bật khi bạn bấm nút, và tắt khi bạn rời tab này.' });
    const open = text('Mở camera', () => start(), 'primary');
    const cover = el('div', { class: 'shCover' }, [why, open]);
    const specText = el('pre'), spec = el('div', { class: 'shSpec', hidden: '' }, [specText, text('Sao chép', async () => {
      try { await navigator.clipboard.writeText(specText.textContent); status('Đã sao chép thông số.'); } catch (e) { status('Không sao chép được, hãy chụp màn hình.', true); }
    }, 'small')]);
    const view = el('div', { class: 'shView' }, [finder, count, cover, spec]);

    const timerBtn = icon('clock', 'Hẹn giờ', () => { pref.timer = { 0: 3, 3: 10, 10: 0 }[pref.timer]; keep(); sync(); });
    timerBtn.append(el('span'));
    const aspectBtn = el('button', { class: 'shBtn', onclick: () => { pref.aspect = S.ASPECTS[(S.ASPECTS.indexOf(pref.aspect) + 1) % S.ASPECTS.length]; keep(); sync(); } });
    const gridBtn = icon('grid', 'Lưới', () => { pref.grid = !pref.grid; keep(); sync(); });
    const infoBtn = icon('info', 'Thông số camera', () => { spec.hidden = !spec.hidden; sync(); });
    const top = el('div', { class: 'shTop' }, [timerBtn, aspectBtn, gridBtn, infoBtn]);

    const cams = el('div', { class: 'shCams', role: 'group', 'aria-label': 'Máy ảnh' }, FL.CAMERAS.map((c) => el('button', { class: 'chip', text: c.name, title: c.line, 'data-cam': c.id, onclick: () => { pref.cam = c.id; keep(); sync(); reveal(); } })));
    const reveal = () => { const b = cams.querySelector('[aria-pressed=true]'); if (b) cams.scrollTo({ left: b.offsetLeft - (cams.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' }); };

    const pick = el('input', { type: 'file', accept: 'image/jpeg', capture: 'environment', hidden: '' });
    pick.addEventListener('change', () => { const f = pick.files[0]; pick.value = ''; if (f) add(f, null, 'camera gốc'); });
    const rollBtn = el('button', { class: 'shRollBtn', onclick: () => showRoll(true) });
    const nativeBtn = icon('phone', 'Camera gốc', () => pick.click(), 'tall');
    nativeBtn.append(el('span', { text: 'Camera gốc' }));
    const shut = el('button', { class: 'shShut', 'aria-label': 'Chụp', onclick: () => take() });
    const flipBtn = icon('flip', 'Đổi camera trước, sau', () => { pref.front = !pref.front; keep(); if (active()) start(); });
    const keys = el('div', { class: 'shKeys' }, [rollBtn, nativeBtn, shut, flipBtn, pick]);

    const cam = { stream: null, token: 0, side: SIDES[0], raf: 0, ms: 0, n: 0, seen: 0, resume: false, taking: false, opening: false, last: '', fails: 0 };
    const active = () => !!cam.stream || cam.opening; // đang chờ mở cũng tính, để rời tab lúc đó thì camera không chạy ngầm
    let engine = null, look = null, stampKey = '', stamp = null;

    function lookNow() {
      if (look && look.id === pref.cam) return look;
      const r = FL.normalizeRecipe({ v: 2 }), c = FL.cameraById(pref.cam);
      FL.applyCamera(r, c);
      look = { id: pref.cam, full: r, live: { ...r, frameStyle: 'none', frameAspect: 'none' } };
      return look;
    }
    function stop() {
      cam.token++;
      cam.opening = false;
      cancelAnimationFrame(cam.raf);
      if (cam.stream) for (const t of cam.stream.getTracks()) { t.onended = null; t.stop(); }
      cam.stream = null;
      video.srcObject = null;
      sync();
    }
    async function start() {
      stop();
      const token = cam.token;
      cam.opening = true;
      cam.fails = 0;
      open.disabled = true;
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error(), { name: 'NoApi' });
        if (!engine) engine = new FL.Engine(canvas);
        const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: pref.front ? 'user' : 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
        if (token !== cam.token) { for (const t of stream.getTracks()) t.stop(); return; } // đã rời tab trong lúc chờ cho phép
        cam.stream = stream;
        const track = stream.getVideoTracks()[0];
        track.onended = () => { stop(); why.textContent = 'Camera đã bị ngắt. Bấm để mở lại.'; };
        video.srcObject = stream;
        await video.play();
        if (token !== cam.token) return;
        cam.side = SIDES[0]; cam.n = cam.ms = cam.seen = 0;
        sync();
        loop();
      } catch (e) {
        if (token !== cam.token) return;
        stop();
        why.textContent = S.explain(e);
      } finally {
        if (token === cam.token) cam.opening = false;
        open.disabled = false;
      }
    }

    /** Một hình của khung ngắm: cắt theo tỉ lệ, lật gương nếu là camera trước, rồi áp màu. */
    function frame() {
      const vw = video.videoWidth, vh = video.videoHeight;
      if (!vw || !vh || document.hidden) return;
      const c = S.crop(vw, vh, pref.aspect), [w, h] = S.fit(c.w * vw, c.h * vh, cam.side);
      if (feed.width !== w || feed.height !== h) { feed.width = w; feed.height = h; finder.style.aspectRatio = `${w} / ${h}`; finder.style.setProperty('--r', w / h); }
      const x = feed.getContext('2d', { alpha: false });
      x.setTransform(pref.front ? -1 : 1, 0, 0, 1, pref.front ? w : 0, 0);
      x.drawImage(video, c.x * vw, c.y * vh, c.w * vw, c.h * vh, 0, 0, w, h);
      engine.setImage(feed);
      const L = lookNow(), now = new Date(), key = [L.id, w, h, now.getHours(), now.getMinutes()].join();
      const lay = L.full.frameStyle === 'none' ? null : FL.frames.layout(L.full.frameStyle, w, h, { pad: L.full.framePad, fit: L.full.frameFit, shift: L.full.frameShift });
      if (key !== stampKey) {
        stampKey = key;
        stamp = L.live.stampFmt === 'none' ? null : FL.stamp.make(L.live, now, w, h, lay ? lay.crop : null);
        // khung lấy liền che bớt mép: vẽ sẵn phần sẽ còn thấy
        const k = lay && (lay.crop.w < w - 1 || lay.crop.h < h - 1) ? lay.crop : null;
        safe.style.display = k ? 'block' : 'none';
        if (k) Object.assign(safe.style, { left: `${k.x / w * 100}%`, top: `${k.y / h * 100}%`, width: `${k.w / w * 100}%`, height: `${k.h / h * 100}%` });
      }
      engine.render(L.live, { noFrame: true, stamp });
    }
    function loop() {
      cam.raf = requestAnimationFrame((t) => {
        if (!cam.stream) return;
        try { frame(); } catch (e) { stop(); why.textContent = `Khung ngắm bị lỗi: ${e.message}`; return; }
        if (cam.seen && t - cam.seen < 1000) { cam.ms += t - cam.seen; cam.n++; }
        cam.seen = t;
        if (cam.n >= 30) { cam.avg = cam.ms / cam.n; cam.side = S.nextSide(cam.side, cam.avg); cam.n = cam.ms = 0; if (!spec.hidden) showSpec(); }
        loop();
      });
    }

    function showSpec() {
      const t = cam.stream && cam.stream.getVideoTracks()[0], out = [];
      if (t) {
        const caps = t.getCapabilities ? t.getCapabilities() : {}, r = (v) => (v && v.max !== undefined ? `${v.min} đến ${v.max}` : 'không báo');
        out.push(`Video: ${video.videoWidth} × ${video.videoHeight}`, `Khung ngắm: ${feed.width} × ${feed.height}${cam.avg ? `, ${Math.round(1000 / cam.avg)} hình/giây` : ''}`,
          `Lệnh chụp ảnh tĩnh: ${window.ImageCapture ? (cam.fails ? 'có nhưng lỗi' : 'có') : 'không'}`,
          `Đèn: ${'torch' in caps ? (caps.torch ? 'có' : 'không') : 'không báo'}`, `Zoom: ${r(caps.zoom)}`, `Camera: ${t.label || 'không tên'}`);
      } else out.push('Camera chưa mở.');
      if (cam.last) out.push(`Ảnh vừa chụp: ${cam.last}`);
      specText.textContent = out.join('\n');
    }

    /* ----- Chụp ----- */
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    async function still() {
      const track = cam.stream.getVideoTracks()[0];
      if (window.ImageCapture && cam.fails < 2) { // hỏng hai lần liền thì thôi thử, đỡ phải chờ
        try {
          const blob = await Promise.race([new ImageCapture(track).takePhoto(), wait(5000).then(() => { throw new Error('quá lâu'); })]);
          if (blob && blob.size) {
            cam.fails = 0;
            if (['image/jpeg', 'image/png', 'image/webp'].includes(blob.type)) return { blob, via: 'ảnh tĩnh' };
            const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); // kiểu khác (HEIC): đổi sang JPEG
            return { blob: await jpeg(bmp, bmp.width, bmp.height), via: 'ảnh tĩnh' };
          }
        } catch (e) { cam.fails++; }
      }
      if (!cam.stream || !video.videoWidth) throw new Error('camera đã tắt');
      return { blob: await jpeg(video, video.videoWidth, video.videoHeight), via: 'khung hình video' };
    }
    function jpeg(src, w, h) {
      const c = makeCanvas(w, h);
      c.getContext('2d').drawImage(src, 0, 0, w, h);
      return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('không tạo được file ảnh'))), 'image/jpeg', 0.95));
    }
    async function take() {
      if (cam.taking) { cam.cancel = true; return; } // bấm lần nữa khi đang đếm: huỷ
      if (!cam.stream) return;
      const token = cam.token;
      cam.taking = true; cam.cancel = false;
      sync();
      try {
        for (const end = Date.now() + pref.timer * 1000; Date.now() < end;) { // theo đồng hồ, không cộng dồn nhịp
          const n = String(Math.ceil((end - Date.now()) / 1000));
          if (count.textContent !== n) count.textContent = n;
          await wait(80);
          if (cam.cancel || token !== cam.token) return;
        }
        count.textContent = '';
        blink.classList.remove('go'); void blink.offsetWidth; blink.classList.add('go');
        const shot = await still();
        await add(shot.blob, pref.aspect, shot.via);
      } catch (e) {
        status(`Chưa chụp được: ${e.message}`, true);
      } finally {
        count.textContent = '';
        cam.taking = false;
        sync();
      }
    }

    /* ----- Cuộn phim ----- */
    let items = [], sel = null, big = null, lastId = 0, busy = false;
    const urls = new Map();
    const store = root.indexedDB ? openRoll() : null;
    const save = async (x) => { if (!store) throw new Error('trình duyệt không có chỗ cất'); const { failed, lost, ...rec } = x; await store.put(rec); };
    /** Cất bản gốc trước, rồi mới áp màu. */
    async function add(blob, aspect, via) {
      const time = Date.now();
      lastId = Math.max(time, lastId + 1);
      const item = { id: lastId, time, file: blob, cam: pref.cam, aspect, via, w: 0, h: 0, out: null, thumb: '', shared: false };
      items.push(item);
      sync();
      try { await save(item); } catch (e) {
        item.lost = true;
        status(`Không cất được vào cuộn (${e.message}). Hãy lưu tấm này trước khi đóng trang.`, true);
      }
      develop();
    }
    async function imageOf(item) {
      const img = await app.makeImage(new File([item.file], S.fileName(item), { type: item.file.type || 'image/jpeg', lastModified: item.time }));
      FL.applyCamera(img.recipe, FL.cameraById(item.cam) || FL.CAMERAS[0]);
      img.geo.crop = S.crop(img.w, img.h, item.aspect);
      img.hist = app.freshHist(img);
      return img;
    }
    /** Áp màu lần lượt từng tấm ở cỡ đầy đủ. */
    async function develop() {
      if (busy) return;
      busy = true;
      try {
        for (;;) {
          const item = items.find((x) => !x.out && !x.failed);
          if (!item) break;
          while (state.busy) await wait(200); // đang xuất ở tab khác
          try {
            const img = await imageOf(item), r = await app.renderFull(img, 'jpg', 0.92);
            URL.revokeObjectURL(img.url);
            const bmp = await createImageBitmap(r.blob), [w, h] = S.fit(bmp.width, bmp.height, 360), c = makeCanvas(w, h);
            c.getContext('2d').drawImage(bmp, 0, 0, w, h);
            Object.assign(item, { out: r.blob, w: img.w, h: img.h, thumb: c.toDataURL('image/jpeg', 0.8) });
            cam.last = `${img.w} × ${img.h} (${item.via}), lưu ra ${bmp.width} × ${bmp.height}`;
            bmp.close();
            if (items.includes(item) && !item.lost) await save(item).catch(() => { item.lost = true; status('Hết chỗ cất trong trình duyệt. Hãy lưu ảnh rồi xoá bớt cuộn.', true); });
          } catch (e) {
            item.failed = true;
            status(`Chưa áp màu được một tấm: ${e.message}. Bản gốc vẫn còn, bấm Chỉnh để mở.`, true);
          }
          sync();
        }
      } finally { busy = false; }
      if (state.tab !== 'shoot') app.rebuild(); // trả bộ vẽ chung về ảnh đang chỉnh
    }
    const urlOf = (x) => { if (!urls.has(x)) urls.set(x, URL.createObjectURL(x.out || x.file)); return urls.get(x); };
    const dropUrl = (x) => { if (urls.has(x)) { URL.revokeObjectURL(urls.get(x)); urls.delete(x); } };

    const title = el('b'), pickBtn = text('Chọn', () => { sel = sel ? null : new Set(); sync(); }, 'small');
    const grid = el('div', { class: 'shRollGrid' }), photo = el('img', { class: 'shPhoto', alt: 'Ảnh đang xem' }), info = el('p', { class: 'shInfo' });
    const editBtn = text('Chỉnh', edit), delBtn = text('Xoá', remove), saveBtn = text('Lưu', share, 'primary');
    const roll = el('div', { class: 'shRoll', hidden: '' }, [
      el('div', { class: 'shTop' }, [icon('back', 'Quay lại', () => { if (big) { dropUrl(big); big = null; sync(); } else if (sel) { sel = null; sync(); } else showRoll(false); }), title, pickBtn]),
      grid, photo, info, el('div', { class: 'shActs' }, [delBtn, editBtn, saveBtn])]);
    function showRoll(on) {
      roll.hidden = !on;
      sel = big = null;
      if (on) { cam.resume = active(); stop(); } else if (cam.resume) start();
      sync();
    }
    async function edit() {
      const item = big;
      if (!item) return;
      try {
        const img = await imageOf(item);
        roll.hidden = true; big = null; cam.resume = false;
        await app.openImage(img);
      } catch (e) { status(`Không mở được ảnh: ${e.message}`, true); }
    }
    async function remove() {
      const list = S.targets(items, sel, big), left = list.filter((x) => !x.shared).length;
      if (!list.length || !confirm(`Xoá ${list.length} ảnh khỏi cuộn?${left ? ` ${left} ảnh chưa lưu vào thư viện.` : ''} Không lấy lại được.`)) return;
      for (const x of list) {
        try { if (store && !x.lost) await store.del(x.id); } catch (e) { status(`Không xoá được: ${e.message}`, true); break; }
        dropUrl(x);
        items.splice(items.indexOf(x), 1);
      }
      big = null; sel = null;
      sync();
    }
    /** Safari chỉ mở bảng chia sẻ ngay sau cú chạm: ảnh phải xong từ trước, ở đây không chờ gì cả. */
    async function share() {
      const list = S.targets(items, sel, big).filter((x) => x.out);
      if (!list.length) return;
      const names = FL.uniqueNames(list.map(S.fileName)), files = list.map((x, i) => new File([x.out], names[i], { type: 'image/jpeg' }));
      if (navigator.canShare && navigator.canShare({ files })) {
        try { await navigator.share({ files }); } catch (e) {
          if (e.name !== 'AbortError') status(`Không mở được bảng chia sẻ: ${e.message}`, true);
          return;
        }
      } else files.forEach((f, i) => setTimeout(() => app.download(f, f.name), i * 400));
      for (const x of list) { x.shared = true; if (!x.lost) save(x).catch(() => {}); }
      sel = null;
      status(`Đã chia sẻ ${list.length} ảnh. Ảnh vẫn còn trong cuộn tới khi bạn xoá.`);
      sync();
    }

    function drawRoll() {
      const list = S.targets(items, sel, big), wet = list.filter((x) => !x.out && !x.failed).length, okay = list.filter((x) => x.out).length;
      title.textContent = big ? 'Xem ảnh' : sel ? `Đã chọn ${sel.size}` : `Cuộn phim, ${items.length} ảnh`;
      pickBtn.style.display = big || !items.length ? 'none' : '';
      pickBtn.textContent = sel ? 'Xong' : 'Chọn';
      grid.hidden = !!big; photo.hidden = !big;
      if (big) { const u = urlOf(big); if (photo.src !== u) photo.src = u; }
      else {
        photo.removeAttribute('src');
        grid.replaceChildren(...(items.length ? items.slice().reverse().map((x) => {
          const on = !!sel && sel.has(x.id), kids = [x.thumb ? el('img', { src: x.thumb, alt: '' }) : el('i', { text: x.failed ? 'Lỗi màu' : 'Đang áp màu…' })];
          if (!x.shared) kids.push(el('span', { class: 'dot' }));
          return el('button', { class: 'shCell' + (on ? ' on' : ''), 'aria-label': `Ảnh ${new Date(x.time).toLocaleTimeString('vi')}${x.shared ? ', đã chia sẻ' : ', chưa lưu'}`, ...(sel ? { 'aria-pressed': String(on) } : {}),
            onclick: () => { if (sel) { if (on) sel.delete(x.id); else sel.add(x.id); } else big = x; sync(); } }, kids);
        }) : [el('p', { text: 'Chưa có ảnh nào.' })]));
      }
      const c = big && FL.cameraById(big.cam);
      info.textContent = big ? `${c ? c.name : ''}${big.w ? ` · gốc ${big.w} × ${big.h}` : ''} · ${big.via}${big.shared ? ' · đã chia sẻ' : ' · chưa lưu'}` : items.some((x) => !x.shared) ? 'Chấm cam: chưa lưu vào thư viện.' : '';
      editBtn.style.display = big ? '' : 'none';
      delBtn.style.display = big || sel ? '' : 'none';
      delBtn.disabled = !list.length;
      saveBtn.disabled = !okay || wet > 0;
      saveBtn.textContent = wet ? `Đang áp màu, còn ${wet}…` : big ? 'Lưu ảnh' : okay ? `Lưu ${okay} ảnh` : sel ? 'Chọn ảnh để lưu' : 'Đã lưu hết';
    }
    function sync() {
      const live = !!cam.stream;
      cover.style.display = live ? 'none' : '';
      finder.style.visibility = live ? 'visible' : 'hidden';
      timerBtn.lastChild.textContent = pref.timer ? `${pref.timer} giây` : 'Tắt';
      timerBtn.setAttribute('aria-label', `Hẹn giờ: ${timerBtn.lastChild.textContent}`);
      aspectBtn.textContent = pref.aspect;
      aspectBtn.setAttribute('aria-label', `Tỉ lệ ${pref.aspect}`);
      gridBtn.setAttribute('aria-pressed', String(pref.grid));
      infoBtn.setAttribute('aria-pressed', String(!spec.hidden));
      lines.style.display = pref.grid ? '' : 'none';
      shut.disabled = !live;
      shut.setAttribute('aria-label', cam.taking ? 'Huỷ chụp' : 'Chụp');
      flipBtn.disabled = cam.taking;
      for (const b of cams.children) b.setAttribute('aria-pressed', String(b.dataset.cam === pref.cam));
      const last = items[items.length - 1];
      rollBtn.style.backgroundImage = last && last.thumb ? `url(${last.thumb})` : '';
      rollBtn.replaceChildren(el('span', { text: String(items.length) }));
      rollBtn.setAttribute('aria-label', `Mở cuộn phim, ${items.length} ảnh`);
      if (!spec.hidden) showSpec();
      if (!roll.hidden) drawRoll();
    }

    box.append(top, view, cams, keys, roll, video);
    document.addEventListener('visibilitychange', () => {
      if (state.tab !== 'shoot') return;
      if (document.hidden) { if (active()) { cam.resume = true; stop(); } } else if (cam.resume && roll.hidden) { cam.resume = false; start(); }
    });
    if (store) store.all().then((old) => {
      items = [...old.filter((x) => !items.some((y) => y.id === x.id)), ...items].sort((a, b) => a.id - b.id);
      lastId = items.length ? items[items.length - 1].id : 0;
      sync();
      develop();
    }).catch(() => status('Không đọc được cuộn phim đã cất.', true));
    sync();

    return {
      enter() { sync(); reveal(); if (cam.resume && roll.hidden) { cam.resume = false; start(); } },
      leave() { if (active()) { cam.resume = true; stop(); } },
    };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
