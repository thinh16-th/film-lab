/* Film Lab — tab Chụp: khung ngắm có màu máy film, chụp, cuộn phim cất trong trình duyệt, lưu qua bảng chia sẻ. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});

  /* ---------- Phần tính toán, không đụng DOM ---------- */
  const RATIO = { '3:4': 3 / 4, '1:1': 1, '9:16': 9 / 16 }, SIDES = [960, 720, 540];
  const S = FL.shoot = { ASPECTS: Object.keys(RATIO) };
  /** Vùng giữ lại (0..1) theo tỉ lệ, nằm giữa. Ảnh ngang thì tỉ lệ cũng nằm ngang. aspect rỗng: giữ cả ảnh. zoom: phóng bằng cách cắt. */
  S.crop = function (w, h, aspect, zoom) {
    const r = RATIO[aspect], have = w / h, want = r ? (w > h ? 1 / r : r) : have, z = Math.max(1, zoom || 1);
    const cw = (have > want ? want / have : 1) / z, ch = (have > want ? 1 : have / want) / z;
    return { x: (1 - cw) / 2, y: (1 - ch) / 2, w: cw, h: ch };
  };
  S.fit = (w, h, max) => { const k = Math.min(1, max / Math.max(w, h)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; };
  S.fileName = function (item) {
    const d = new Date(item.time), p = (n) => String(n).padStart(2, '0');
    return `FilmLab_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.jpg`;
  };
  /** Các tấm mà nút Lưu, Xoá sẽ áp dụng. sel: Set id đang chọn, hoặc null khi không ở chế độ chọn. */
  S.targets = (items, sel, view) => (view ? [view] : items.filter((x) => (sel ? sel.has(x.id) : !x.shared)));
  /** Tách tấm chưa lưu và tấm đã lưu. */
  S.splitSaved = (list) => ({ fresh: list.filter((x) => !x.shared), old: list.filter((x) => x.shared) });
  /** Thay khung của máy bằng khung khác, giữ nguyên màu. id rỗng hoặc trùng khung của máy: để nguyên. */
  S.withFrame = function (r, id) {
    if (!id || id === r.frameStyle || !FL.ENUMS.frameStyle.includes(id)) return r;
    const F = FL.frames.STYLES[id], D = FL.DEFAULT_RECIPE;
    return Object.assign(r, { frameStyle: id, framePad: (F && F.pad) || 0, frameShift: 0, frameColor: D.frameColor, frameAspect: 'none' });
  };
  /* ----- Kiểu chụp: nửa khung, chụp chồng, cuộn phim ----- */
  S.MODES = { one: 'Một tấm', half: 'Nửa khung', double: 'Chụp chồng' };
  S.GAPS = { black: 'Đen', white: 'Trắng', none: 'Không có' };
  S.REELS = [12, 24, 36];
  /** Chỗ đặt hai tấm w x h trên một bản: dọc và vuông cạnh nhau, ngang xếp trên dưới. Cạnh dài tối đa 4096. */
  S.pairLayout = function (w, h, gap) {
    const stack = w > h, g = gap ? Math.min(w, h) * 0.035 : 0, k = Math.min(1, 4096 / Math.max(stack ? w : 2 * w + g, stack ? 2 * h + g : h));
    const tw = Math.floor(w * k), th = Math.floor(h * k), q = Math.floor(g * k);
    return { w: tw, h: th, W: stack ? tw : 2 * tw + q, H: stack ? 2 * th + q : th, at: [[0, 0], stack ? [0, th + q] : [tw + q, 0]] };
  };
  /** Phần giữa của ảnh w x h vừa khít ô tw x th: [x, y, rộng, cao]. */
  S.cover = function (w, h, tw, th) {
    const k = Math.min(w / tw, h / th), cw = tw * k, ch = th * k;
    return [(w - cw) / 2, (h - ch) / 2, cw, ch];
  };
  /** Cuộn đang lắp, đọc từ localStorage; hỏng thì null. */
  S.readReel = function (text) {
    try {
      const { id, size, cam } = JSON.parse(text);
      return Number.isFinite(id) && S.REELS.includes(size) && FL.cameraById(cam) ? { id, size, cam } : null;
    } catch (e) { return null; }
  };
  /** Ảnh của cuộn đang lắp thì chưa được xem. */
  S.splitReel = (list, reel) => ({ shown: list.filter((x) => !reel || x.reel !== reel.id), latent: list.filter((x) => !!reel && x.reel === reel.id) });
  /** Các mức zoom có nút: 0,5 chỉ khi máy có góc siêu rộng. */
  S.zoomStops = (lo, hi) => [...(lo < 0.95 ? [lo] : []), ...[1, 2, 4].filter((z) => z >= lo && z <= hi + 0.01)];
  /** Kéo ngang 90 điểm là gấp đôi, nên cảm giác đều ở mọi mức. */
  S.zoomDrag = (from, dx) => from * 2 ** (dx / 90);
  /** Có bật đèn cho tấm này không. meanL: độ sáng trung bình của cảnh (0..1). */
  S.needFlash = (mode, meanL) => mode === 'on' || (mode === 'auto' && typeof meanL === 'number' && meanL < 0.24);
  /** Kích thước ảnh tĩnh để yêu cầu, theo chiều ngang cảm biến; giới hạn vì ảnh quá lớn iPhone không vẽ nổi. */
  S.photoSize = function (caps) {
    const w = caps && caps.imageWidth && caps.imageWidth.max, h = caps && caps.imageHeight && caps.imageHeight.max;
    if (!w || !h) return null;
    const [a, b] = S.fit(Math.max(w, h), Math.min(w, h), 4032);
    return { imageWidth: a, imageHeight: b };
  };
  /** Hai hình RGBA nhỏ có cùng bố cục sáng tối không: 1 giống, 0 không liên quan, null khi cảnh phẳng quá. */
  S.alike = function (a, b) {
    const L = (d) => Array.from({ length: d.length >> 2 }, (_, i) => 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]);
    const x = L(a), y = L(b), n = x.length, m = (v) => v.reduce((s, k) => s + k, 0) / n, mx = m(x), my = m(y);
    let xy = 0, xx = 0, yy = 0;
    for (let i = 0; i < n; i++) { xy += (x[i] - mx) * (y[i] - my); xx += (x[i] - mx) ** 2; yy += (y[i] - my) ** 2; }
    if (yy / n < 40) return null;
    return xx / n < 1 ? 0 : xy / Math.sqrt(xx * yy);
  };
  /** Mỗi hình mất quá 45 ms thì hạ cỡ khung ngắm một bậc. */
  S.nextSide = (side, ms) => (ms > 45 ? SIDES[Math.min(SIDES.length - 1, SIDES.indexOf(side) + 1)] : side);
  /** Camera im lặng quiet ms thì làm gì: '' chờ, 'play' cho video chạy lại, 'open' mở lại camera, 'give' thôi vì vừa mở lại nhiều lần mà không được. */
  S.rescue = (quiet, paused, tries) => (quiet >= 1500 ? (tries < 3 ? 'open' : 'give') : paused || quiet >= 700 ? 'play' : '');
  /** Ảnh tĩnh có thể lấy góc rộng hơn khung hình video. view(src, zoom, dx, dy): hình nhỏ của 'still' hay 'video' khi phóng zoom lần, lệch dx, dy (phần của khung).
      Trả về mức phóng để ảnh tĩnh khớp lúc ngắm; 0 khi ảnh tĩnh hẹp hơn, không bù được. Tay rung cũng làm hai hình lệch nhau, nên phóng phải hơn hẳn việc chỉ xê dịch. */
  S.matchZoom = function (view) {
    const ref = view('video', 1, 0, 0), still = view('still', 1, 0, 0), base = S.alike(still, ref);
    if (base === null || base > 0.97) return 1;
    let moved = base;
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) moved = Math.max(moved, S.alike(view('still', 1, x / 50, y / 50), ref) || 0);
    const best = (f) => { let z = 1, top = Math.max(moved + 0.03, 0.85); for (let k = 1.04; k < 1.81; k += 0.04) { const v = f(k); if (v !== null && v > top) { top = v; z = k; } } return { z, top }; };
    const wide = best((k) => S.alike(view('still', k, 0, 0), ref)), tight = best((k) => S.alike(still, view('video', k, 0, 0)));
    return tight.z > 1 && tight.top > wide.top ? 0 : wide.z;
  };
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
    let ready = null;
    const open = () => {
      const mine = new Promise((ok, no) => {
        const q = indexedDB.open('filmlab', 1);
        q.onupgradeneeded = () => q.result.createObjectStore('roll', { keyPath: 'id' });
        q.onsuccess = () => { q.result.onclose = () => { if (ready === mine) ready = null; }; ok(q.result); };
        q.onerror = () => no(q.error);
        q.onblocked = () => no(new Error('đang mở ở tab khác'));
      });
      mine.catch(() => { if (ready === mine) ready = null; });
      return mine;
    };
    const once = async (mode, f) => {
      const db = await (ready || (ready = open()));
      return new Promise((ok, no) => {
        const t = db.transaction('roll', mode), q = f(t.objectStore('roll'));
        t.oncomplete = () => ok(q.result);
        t.onerror = t.onabort = () => no(t.error || new Error('không ghi được'));
      });
    };
    /** iPhone có lúc cắt kết nối tới kho khi trang nằm nền: mở lại rồi thử thêm một lần. */
    const run = async (mode, f) => {
      try { return await once(mode, f); } catch (e) {
        if (!['InvalidStateError', 'UnknownError', 'AbortError'].includes(e.name)) throw e;
        ready = null;
        return once(mode, f);
      }
    };
    return { get: (id) => run('readonly', (s) => s.get(id)), all: () => run('readonly', (s) => s.getAll()), put: (x) => run('readwrite', (s) => s.put(x)), del: (id) => run('readwrite', (s) => s.delete(id)) };
  }

  const ICON = {
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    bolt: '<path d="M13 2 5 13.500h6L10 22l9-12h-6.500z"/>',
    clock: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.500 1.500M9 2h6"/>',
    more: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>',
    flip: '<path d="M20 11a8 8 0 0 0-14.500-3.500L4 9M4 4v5h5M4 13a8 8 0 0 0 14.500 3.500L20 15M20 20v-5h-5"/>',
    back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
  const PREF = 'filmlab.shoot', SHARED = 'filmlab.shared', REEL = 'filmlab.reel', FIRST = -1, WARM = 120000; // giữ camera chờ sẵn khi xem cuộn
  const FLASH = { off: 'Tắt', auto: 'Tự động', on: 'Bật' };
  const num = (z) => String(Math.round(z * 10) / 10).replace('.', ',');

  FL.initShoot = function (app) {
    const { $, el, state, status, makeCanvas } = app;
    const box = $('shoot');
    const pref = { cam: 'ccd', aspect: '3:4', grid: false, timer: 0, front: false, mirror: true, flash: 'off', full: false, date: true, recent: [], mode: 'one', gap: 'black', reel: 24 };
    try {
      const old = JSON.parse(localStorage.getItem(PREF)) || {};
      if (FL.cameraById(old.cam)) pref.cam = old.cam;
      if (S.ASPECTS.includes(old.aspect)) pref.aspect = old.aspect;
      for (const k of ['grid', 'front', 'mirror', 'full', 'date']) if (typeof old[k] === 'boolean') pref[k] = old[k];
      if ([0, 3, 10].includes(old.timer)) pref.timer = old.timer;
      if (old.flash in FLASH) pref.flash = old.flash;
      if (old.mode in S.MODES) pref.mode = old.mode;
      if (old.gap in S.GAPS) pref.gap = old.gap;
      if (S.REELS.includes(old.reel)) pref.reel = old.reel;
      if (Array.isArray(old.recent)) pref.recent = old.recent.filter(FL.cameraById).slice(0, 4);
    } catch (e) { /* chưa có hoặc hỏng: dùng mặc định */ }
    const keep = () => { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch (e) { /* chế độ riêng tư */ } };

    const icon = (k, label, onclick, cls) => { const b = el('button', { class: 'shBtn ' + (cls || ''), 'aria-label': label, title: label, onclick }); b.innerHTML = svg(k); return b; };
    const text = (label, onclick, cls) => el('button', { class: 'btn ' + (cls || ''), text: label, onclick });
    const vis = (n, on) => { n.style.display = on ? '' : 'none'; };

    /* ----- Màn ngắm ----- */
    const newCanvas = () => { const c = makeCanvas(3, 4); c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'Khung ngắm'); return c; };
    const newVideo = () => { const v = el('video', { playsinline: '', muted: '', 'aria-hidden': 'true' }); v.muted = true; return v; };
    let canvas = newCanvas(), video = newVideo();
    const feed = makeCanvas(3, 4), tiny = makeCanvas(64, 64);
    const lines = el('div', { class: 'shGrid', 'aria-hidden': 'true' }), safe = el('div', { class: 'shSafe', 'aria-hidden': 'true' }), blink = el('div', { class: 'shBlink', 'aria-hidden': 'true' });
    const zoomBar = el('div', { class: 'shZoom', role: 'group', 'aria-label': 'Thu phóng, kéo ngang để chỉnh' }), dial = el('div', { class: 'shDial', 'aria-hidden': 'true' });
    const flipBtn = icon('flip', 'Đổi camera trước, sau', () => { if (cam.locked) return; pref.front = !pref.front; keep(); start(); }, 'round shFlip');
    const mirrorBtn = el('button', { class: 'shChip shMirror', onclick: () => { pref.mirror = !pref.mirror; keep(); sync(); status(pref.mirror ? 'Soi gương: ảnh lưu ra giống hệt lúc ngắm.' : 'Không soi gương: chữ đọc được, ảnh như người khác nhìn bạn.'); } });
    const tip = el('button', { class: 'shChip shTip', onclick: () => { if (tip.cam) setCam(tip.cam); hideTip(); } });
    const ghost = el('img', { class: 'shGhost', alt: '' }), pairPic = el('img', { alt: '' });
    const pairChip = el('div', { class: 'shPair' }, [pairPic, el('span', { text: 'Chụp tấm 2' }), el('button', { 'aria-label': 'Bỏ tấm 1', title: 'Bỏ tấm 1', text: '×', onclick: () => dropFirst() })]);
    const finder = el('div', { class: 'shFinder' }, [canvas, ghost, lines, safe, blink]);
    const count = el('div', { class: 'shCount', 'aria-live': 'assertive' });
    const why = el('p'), open = text('Mở camera', () => { cam.redraws = []; start(); }, 'primary');
    const cover = el('div', { class: 'shCover' }, [why, open]);
    const over = el('div', { class: 'shOver' }, [tip, pairChip, mirrorBtn, dial, zoomBar, flipBtn]);
    const specText = el('pre'), spec = el('div', { class: 'shSpec', hidden: '' }, [specText, el('div', { class: 'btnRow' }, [text('Sao chép', async () => {
      try { await navigator.clipboard.writeText(specText.textContent); status('Đã sao chép thông số.'); } catch (e) { status('Không sao chép được, hãy chụp màn hình.', true); }
    }, 'small'), text('Đóng', () => { spec.hidden = true; }, 'small')])]);
    const view = el('div', { class: 'shView' }, [finder, over, count, cover, spec]);

    const closeBtn = icon('close', 'Về phần chỉnh ảnh', () => app.close(), 'shClose');
    const flashBtn = icon('bolt', 'Đèn', () => { pref.flash = { off: 'auto', auto: 'on', on: 'off' }[pref.flash]; keep(); sync(); });
    flashBtn.append(el('span'));
    const timerBtn = icon('clock', 'Hẹn giờ', () => { pref.timer = { 0: 3, 3: 10, 10: 0 }[pref.timer]; keep(); sync(); });
    timerBtn.append(el('span'));
    const aspectBtn = el('button', { class: 'shBtn', onclick: () => { pref.aspect = S.ASPECTS[(S.ASPECTS.indexOf(pref.aspect) + 1) % S.ASPECTS.length]; keep(); sync(); } });
    const moreBtn = icon('more', 'Thêm', () => { menu.hidden = !menu.hidden; sync(); });
    const top = el('div', { class: 'shTop' }, [closeBtn, flashBtn, timerBtn, aspectBtn, moreBtn]);
    const toggle = (label, sub, key, after) => { const b = el('button', { class: 'shRow', role: 'switch', onclick: () => { pref[key] = !pref[key]; keep(); if (after) after(); sync(); } }, [el('span', {}, [el('b', { text: label }), el('small', { text: sub })]), el('i')]); b.key = key; return b; };
    const pick = el('input', { type: 'file', accept: 'image/jpeg', capture: 'environment', hidden: '' });
    const wake = (again) => { if (cam.resume && state.tab === 'shoot' && roll.hidden && !active()) start(again === true); };
    pick.addEventListener('change', () => { const f = pick.files[0]; pick.value = ''; if (f) fromPhone(f); wake(); });
    pick.addEventListener('cancel', wake);
    const rowsOf = [toggle('Ảnh nét tối đa', 'Lấy đủ cảm biến, mỗi tấm chờ lâu hơn', 'full', () => { cam.fails = 0; }), toggle('Lưới', 'Chia ba khung ngắm', 'grid'), toggle('Dấu ngày', 'In ngày nếu máy đang chọn có', 'date', () => { look = null; })];
    const gapSub = el('small'), gapRow = el('button', { class: 'shRow', onclick: () => { const k = Object.keys(S.GAPS); pref.gap = k[(k.indexOf(pref.gap) + 1) % k.length]; keep(); sync(); } }, [el('span', {}, [el('b', { text: 'Vạch giữa nửa khung' }), gapSub])]);
    const menu = el('div', { class: 'shMenu', hidden: '' }, [...rowsOf, gapRow,
      el('button', { class: 'shRow', onclick: () => { menu.hidden = true; pick.click(); if (active()) { cam.resume = true; stop(); why.textContent = 'Camera tạm nghỉ trong lúc bạn dùng camera gốc.'; } } }, [el('span', {}, [el('b', { text: 'Camera gốc của máy' }), el('small', { text: 'HDR, chụp đêm; chụp xong tự áp màu' })])]),
      el('button', { class: 'shRow', onclick: () => { menu.hidden = true; spec.hidden = false; showSpec(); } }, [el('span', {}, [el('b', { text: 'Thông số camera' }), el('small', { text: 'Độ nét, tốc độ, zoom, đèn' })])]), pick]);

    const strip = el('div', { class: 'shCams', role: 'group', 'aria-label': 'Máy film' }, FL.CAMERAS.map((c) => { const b = el('button', { class: 'shCam', title: c.line, 'data-cam': c.id, onclick: () => setCam(c.id) }); b.innerHTML = FL.cameraSvg(c); b.append(el('span', { text: c.name })); return b; }));
    const reveal = (how) => { const b = strip.querySelector('[aria-pressed=true]'); if (b) strip.scrollTo({ left: b.offsetLeft - (strip.clientWidth - b.offsetWidth) / 2, behavior: how || 'smooth' }); };
    const rollBtn = el('button', { class: 'shRollBtn', onclick: () => showRoll(true) });
    const shut = el('button', { class: 'shShut', 'aria-label': 'Chụp', onclick: () => take() });
    const filmBtn = el('button', { class: 'shFilm', onclick: () => openSheet(null) });
    const keys = el('div', { class: 'shKeys' }, [rollBtn, shut, filmBtn]);
    const modeBtns = Object.entries(S.MODES).map(([id, name]) => { const b = el('button', { text: name, onclick: () => setMode(id) }); b.mode = id; return b; });
    const modes = el('div', { class: 'shModes', role: 'group', 'aria-label': 'Kiểu chụp' }, [...modeBtns, el('button', { text: 'Lắp cuộn', onclick: () => pickReel() })]);
    const reelName = el('b'), reelLeft = el('small'), reelGo = text('Tráng', () => developReel(), 'small');
    const reelBar = el('div', { class: 'shReel' }, [el('span', {}, [reelName, reelLeft]), text('Bỏ cuộn', () => unloadReel(), 'small'), reelGo]);
    const white = el('div', { class: 'shWhite', 'aria-hidden': 'true', hidden: '' });

    const RVFC = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    const cam = { stream: null, token: 0, side: SIDES[0], loop: 0, opening: false, paused: false, resume: false, warm: 0, direct: true, checks: 0, rvfc: RVFC,
      caps: {}, zoom: 1, sent: 1, zbusy: false, torch: false, locked: false, counting: false, cancel: false, queued: false, fails: 0, lastTap: 0, scene: null, last: '', ms: {}, stat: { n: 0, miss: 0, t: 0, frames: 0 },
      hw: 1, redraws: [], fresh: 0, shown: -1, pix: '', checkedAt: 0, stuck: false, slow: false, rescues: [], log: [] }; // fresh: lần cuối chắc chắn có hình mới
    const active = () => !!cam.stream || cam.opening; // đang chờ mở cũng tính, để rời tab lúc đó thì camera không chạy ngầm
    let engine = null, look = null, stampKey = '', stamp = null, dog = 0;

    /** Công thức của một máy; date = false thì bỏ dấu ngày. */
    function recipeOf(id, date) {
      const r = FL.normalizeRecipe({ v: 2 });
      FL.applyCamera(r, FL.cameraById(id) || FL.CAMERAS[0]);
      if (!date) r.stampFmt = 'none';
      return r;
    }
    function lookNow() {
      const id = reel ? `cuộn ${reel.cam}` : pref.cam;
      if (!look || look.id !== id) { // đang chụp cuộn: ngắm ảnh thường, màu film chỉ thấy khi tráng
        const full = recipeOf(reel ? reel.cam : pref.cam, pref.date);
        look = { id, full, live: reel ? FL.normalizeRecipe({ v: 2 }) : { ...full, frameStyle: 'none', frameAspect: 'none' } }; stampKey = '';
      }
      return look;
    }
    function setCam(id) {
      pref.cam = id;
      pref.recent = [id, ...pref.recent.filter((x) => x !== id)].slice(0, 4);
      keep(); hideTip(); sync(); reveal();
    }

    /* ----- Mở, tắt camera ----- */
    function stop() {
      cam.token++; cam.loop++;
      cam.opening = cam.paused = cam.torch = cam.queued = cam.stuck = cam.slow = false;
      clearTimeout(cam.warm); clearInterval(dog);
      if (cam.stream) for (const t of cam.stream.getTracks()) { t.onended = null; t.stop(); }
      cam.stream = null; line = Promise.resolve(); letGo();
      video.srcObject = null;
      sync();
    }
    const track = () => (cam.stream ? cam.stream.getVideoTracks()[0] : null);
    const SIZE = { width: { ideal: 1920 }, height: { ideal: 1440 } };
    /** Bộ vẽ của khung ngắm; bị hệ thống thu hồi thì dựng bộ mới trên canvas mới. */
    function ready() {
      if (engine && !engine.lost) return;
      if (engine) {
        const now = performance.now();
        cam.redraws = cam.redraws.filter((t) => now - t < 30000);
        if (cam.redraws.length >= 3) throw new Error('máy đang thiếu bộ nhớ đồ họa. Hãy đóng bớt tab rồi tải lại trang');
        cam.redraws.push(now);
        note('bộ vẽ bị thu hồi, đã dựng lại');
        engine = null;
      }
      const c = newCanvas(); // canvas cũ giữ mãi bộ vẽ đã hỏng
      engine = new FL.Engine(c, { live: true });
      canvas.replaceWith(c); canvas = c;
      stampKey = ''; cam.direct = true; cam.checks = 0;
    }
    /** again: lần thử lại tự động, sau đó thôi. */
    async function start(again) {
      stop();
      if (!again) cam.keep = 1;
      const token = cam.token, t0 = performance.now();
      cam.opening = true; cam.resume = cam.noZoom = false; cam.rvfc = RVFC;
      why.textContent = 'Đang mở camera…';
      setTimeout(() => { if (token === cam.token && cam.opening) { cam.slow = true; why.textContent = 'Đang chờ camera. Nếu Safari đang hỏi quyền, hãy bấm Cho phép.'; sync(); } }, 3000); // mở quá lâu: cho bấm mở lại
      sync();
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error(), { name: 'NoApi' });
        const asked = navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: pref.front ? 'user' : 'environment' }, ...SIZE } });
        asked.catch(() => {}); // lỗi được xử lý ở dưới
        { // dựng bộ vẽ trong lúc chờ camera; không dựng được thì phải tắt camera vừa xin
          try { ready(); } catch (e) { asked.then((s) => s.getTracks().forEach((t) => t.stop()), () => {}); throw e; }
        }
        const stream = await asked;
        if (token !== cam.token) { for (const t of stream.getTracks()) t.stop(); return; } // đã rời tab trong lúc chờ cho phép
        cam.stream = stream;
        const t = track();
        t.onended = () => { stop(); cam.resume = true; why.textContent = 'Camera đã bị ngắt. Bấm để mở lại.'; };
        cam.caps = (t.getCapabilities && t.getCapabilities()) || {};
        cam.zoom = cam.sent = cam.hw = 1;
        const real = t.getSettings ? t.getSettings().zoom : 1;
        if (nativeZoom() && real > 0 && Math.abs(real - 1) > 0.01) cam.sent = cam.hw = real; // ống kính còn giữ mức phóng cũ: gửi lại 1
        const v = newVideo(); // thẻ video mới cho mỗi lần mở: Safari từng vẽ sai cỡ khi thay luồng trên thẻ cũ
        video.replaceWith(v); video = v;
        video.srcObject = stream;
        await inTime(video.play(), 5000);
        if (token !== cam.token) return;
        cam.opening = false;
        Object.assign(cam, { side: SIDES[0], checks: 0, scene: null, fresh: performance.now(), checkedAt: performance.now(), shown: -1, pix: '', stat: { n: 0, miss: 0, t: 0, frames: 0 } });
        cam.ms.open = Math.round(performance.now() - t0);
        drawZoom(); sync(); run(); listen(token);
        if (cam.keep !== 1) { setZoom(cam.keep); cam.keep = 1; } else if (nativeZoom() && cam.sent !== cam.zoom) sendZoom();
        dog = setInterval(watch, 400);
      } catch (e) {
        if (token !== cam.token) return;
        stop();
        cam.resume = e.name !== 'NotAllowedError'; // lần sau quay lại trang thì thử mở lại
        why.textContent = S.explain(e);
        sync();
        const off = cam.token;
        if (!again && (e.name === 'NotReadableError' || e.name === 'AbortError')) setTimeout(() => { if (off === cam.token && !document.hidden) wake(true); }, 1000);
      }
    }

    /* ----- Vẽ khung ngắm ----- */
    const mirrored = () => pref.front && pref.mirror;
    const digital = () => (nativeZoom() ? 1 : Math.max(1, cam.zoom / cam.hw)); // không có zoom của máy thì cắt hình
    /** Một hình: cắt theo tỉ lệ, lật nếu soi gương, áp màu. */
    function frame() {
      const vw = video.videoWidth, vh = video.videoHeight;
      if (!vw || !vh || document.hidden) return false;
      ready();
      if (!engine.ready) return false; // vừa mở trang, bộ màu còn đang biên dịch: bỏ qua nhịp này, không đứng chờ
      const c = S.crop(vw, vh, pref.aspect, digital()), [w, h] = S.fit(c.w * vw, c.h * vh, cam.side), flip = mirrored();
      if (finder.w !== w || finder.h !== h) { finder.w = w; finder.h = h; finder.style.aspectRatio = `${w} / ${h}`; view.style.setProperty('--r', w / h); }
      if (cam.direct) {
        try { engine.setVideo(video, c, flip, w, h); } catch (e) { cam.direct = false; }
      }
      if (!cam.direct) {
        if (feed.width !== w || feed.height !== h) { feed.width = w; feed.height = h; }
        paintVideo(feed, c, flip);
        engine.setImage(feed);
      }
      const L = lookNow(), now = new Date(), key = [L.id, pref.mode, w, h, now.getHours(), now.getMinutes()].join();
      if (key !== stampKey) {
        stampKey = key;
        const lay = L.full.frameStyle === 'none' || (!reel && pref.mode === 'half') ? null : FL.frames.layout(L.full.frameStyle, w, h, { pad: L.full.framePad, fit: L.full.frameFit, shift: L.full.frameShift });
        stamp = L.live.stampFmt === 'none' ? null : FL.stamp.make(L.live, now, w, h, lay ? lay.crop : null);
        // khung lấy liền che bớt mép: làm tối phần sẽ bị che
        const k = lay && (lay.crop.w < w - 1 || lay.crop.h < h - 1) ? lay.crop : null;
        safe.style.display = k ? 'block' : 'none';
        if (k) Object.assign(safe.style, { left: `${k.x / w * 100}%`, top: `${k.y / h * 100}%`, width: `${k.w / w * 100}%`, height: `${k.h / h * 100}%` });
      }
      engine.render(L.live, { noFrame: true, stamp });
      if (cam.direct && cam.checks < 6) checkDirect(c, flip);
      return true;
    }
    function paintVideo(cv, c, flip) {
      const x = cv.getContext('2d', { alpha: false }), vw = video.videoWidth, vh = video.videoHeight;
      x.setTransform(flip ? -1 : 1, 0, 0, 1, flip ? cv.width : 0, 0);
      x.drawImage(video, c.x * vw, c.y * vh, c.w * vw, c.h * vh, 0, 0, cv.width, cv.height);
      x.setTransform(1, 0, 0, 1, 0, 0);
    }
    /** Có bản Safari nạp video vào GPU bị đen hoặc xoay sai: so với cách qua canvas, lệch thì chuyển sang cách đó. */
    function checkDirect(c, flip) {
      cam.checks++;
      if (cam.checks < 3) return; // vài hình đầu có thể còn đen
      const a = makeCanvas(12, 12), b = makeCanvas(12, 12);
      a.getContext('2d').drawImage(canvas, 0, 0, 12, 12);
      paintVideo(b, c, flip);
      const r = S.alike(a.getContext('2d').getImageData(0, 0, 12, 12).data, b.getContext('2d').getImageData(0, 0, 12, 12).data);
      if (r === null) return; // cảnh phẳng, chưa kết luận được
      if (r < 0.35) cam.direct = false;
      cam.checks = 6;
    }
    /** Chạy theo hình mới của camera; nếu trình duyệt không báo hình mới thì chạy theo màn hình. */
    function run() {
      const id = ++cam.loop;
      let shown = 0;
      const next = () => { if (cam.rvfc) video.requestVideoFrameCallback(tick); else requestAnimationFrame((t) => tick(t, null)); };
      const tick = (t, meta) => {
        if (id !== cam.loop || !cam.stream || cam.paused) return;
        next();
        const gap = t - cam.stat.t, st = cam.stat;
        try { if (!frame()) return; } catch (e) { stop(); why.textContent = `Khung ngắm bị lỗi: ${e.message}`; return; }
        if (st.t && gap < 1000) { st.n++; st.sum = (st.sum || 0) + gap; if (meta && shown) st.miss += Math.max(0, meta.presentedFrames - shown - 1); }
        st.t = t; st.frames++;
        if (meta) shown = meta.presentedFrames;
        if (st.n >= 30) {
          cam.avg = st.sum / st.n; cam.miss = st.miss / st.n;
          cam.side = S.nextSide(cam.side, meta ? (cam.miss > 0.5 ? 99 : 0) : cam.avg); // theo camera: tính số hình bị lỡ, vì chỗ tối camera tự chậm lại
          st.n = st.miss = st.sum = 0;
          if (!spec.hidden) showSpec();
        }
      };
      next();
    }
    /** Nghe riêng tiếng báo hình mới của camera. Không suy từ việc vẽ: vẽ lại hình cũ vẫn thành công khi camera đã đứng. */
    function listen(token) {
      if (!RVFC) return;
      video.requestVideoFrameCallback((t, meta) => {
        if (token !== cam.token) return;
        if (meta.presentedFrames !== cam.shown && !video.paused && !track().muted) cam.fresh = performance.now(); // đang tạm dừng thì số hình vẫn tăng mà hình không đổi
        cam.shown = meta.presentedFrames;
        listen(token);
      });
    }
    /** Cách thứ hai, cho trình duyệt không báo hình mới: nhìn thẳng vào điểm ảnh, camera thật luôn có nhiễu nên luôn đổi. */
    function changed() {
      if (!video.videoWidth) return false;
      const x = tiny.getContext('2d', { willReadFrequently: true });
      x.drawImage(video, 0, 0, 64, 64);
      const now = x.getImageData(0, 0, 64, 64).data.join(), was = cam.pix;
      cam.pix = now;
      return !!was && was !== now;
    }
    function watch() {
      const now = performance.now(), late = now - cam.checkedAt > 900; // chính trang web vừa bận, không phải camera đứng
      cam.checkedAt = now; cam.stuck = false;
      if (!cam.stream || cam.opening) return;
      if (cam.paused || document.hidden || cam.locked || late) { cam.fresh = now; cam.pix = ''; return; }
      if (now - cam.fresh > 700 || !RVFC) {
        const had = !!cam.pix;
        if (!changed()) cam.stuck = had; else { cam.fresh = now; if (cam.rvfc) { cam.rvfc = false; run(); } }
      } else cam.pix = '';
      cam.rescues = cam.rescues.filter((t) => now - t < 30000);
      const todo = S.rescue(now - cam.fresh, video.paused, cam.rescues.length);
      if (todo === 'play') { if (video.paused) video.play().catch(() => {}); }
      else if (todo === 'open') reopen('đứng hình');
      else if (todo === 'give') { note('đứng hình, thôi mở lại'); stop(); cam.resume = true; why.textContent = 'Camera không đưa hình nữa. Có thể ứng dụng khác đang dùng. Bấm để mở lại.'; }
      else if (now - (cam.sceneAt || 0) > 1400) { cam.sceneAt = now; readScene(); }
    }
    /** Ghi lại để xem trong Thông số: camera đứng lúc nào, trong tình trạng gì. */
    function note(what) {
      const t = track(), since = cam.lastTap ? `${num((performance.now() - cam.lastTap) / 1000)} giây sau khi bấm chụp` : 'chưa chụp tấm nào';
      cam.log = [...cam.log, `${what}, ${since}${cam.via ? ` (${cam.via})` : ''}${t && t.muted ? ', camera bị hệ thống ngắt' : ''}${video.paused ? ', video tạm dừng' : ''}`].slice(-5);
    }
    /** Mở lại đúng camera đang dùng, giữ mức zoom. Giống việc đổi camera bằng tay, nhưng tự làm. */
    async function reopen(what) {
      note(what);
      if (cam.paused || !roll.hidden) { stop(); cam.resume = true; return; } // đang xem cuộn: đóng cuộn mới mở lại
      cam.rescues.push(performance.now());
      const z = cam.zoom, counting = cam.counting, job = start(), token = cam.token;
      cam.keep = z; // start() đặt lại mức này khi camera chạy, kể cả ở lần thử sau
      await job;
      if (token !== cam.token || !cam.stream) return;
      if (counting) status('Camera vừa tự mở lại. Hãy bấm chụp lần nữa.', true);
    }

    /* ----- Đọc cảnh, gợi ý máy ----- */
    let tipTimer = 0;
    function readScene() {
      if (!video.videoWidth) return;
      const x = tiny.getContext('2d', { willReadFrequently: true });
      x.drawImage(video, 0, 0, 64, 64);
      const s = FL.analyze(x.getImageData(0, 0, 64, 64).data), g = FL.suggestCams(s, pref.front), old = cam.scene;
      cam.scene = { ...g, meanL: s.meanL, twice: !!old && old.why === g.why, told: old && old.why === g.why ? old.told : false };
      if (cam.scene.twice && !cam.scene.told && !g.ids.includes(pref.cam) && !reel && sheet.hidden && roll.hidden && !cam.counting) {
        cam.scene.told = true;
        const c = FL.cameraById(g.ids[0]);
        tip.cam = c.id;
        tip.textContent = `Thử ${c.name}: ${g.why}`;
        tip.classList.add('on');
        clearTimeout(tipTimer);
        tipTimer = setTimeout(hideTip, 7000);
      }
      if (old === null || old.why !== g.why) markFit();
    }
    function hideTip() { tip.classList.remove('on'); clearTimeout(tipTimer); }
    const markFit = () => { for (const b of strip.children) b.classList.toggle('fit', !!cam.scene && cam.scene.ids.includes(b.dataset.cam)); };

    /* ----- Zoom ----- */
    const nativeZoom = () => !!cam.caps.zoom && cam.caps.zoom.max > cam.caps.zoom.min && !cam.noZoom;
    const range = () => (nativeZoom() ? [cam.caps.zoom.min, Math.min(cam.caps.zoom.max, 10)] : [cam.hw, cam.hw * 4]);
    function setZoom(z) {
      const [lo, hi] = range();
      cam.zoom = Math.min(hi, Math.max(lo, z));
      markZoom();
      if (nativeZoom()) sendZoom();
    }
    /** Gửi lần lượt, chỉ giữ giá trị mới nhất: Safari không chịu nhiều yêu cầu chồng nhau. */
    async function sendZoom() {
      if (cam.zbusy) return;
      cam.zbusy = true;
      const token = cam.token;
      try {
        while (cam.stream && token === cam.token && cam.sent !== cam.zoom && !cam.locked) { const z = cam.zoom; await tune(z, cam.torch); if (token === cam.token) cam.sent = cam.hw = z; }
      } catch (e) { if (token === cam.token && e.late) cam.sent = NaN; // chưa biết máy đã nhận chưa: lần sau gửi lại
        else if (token === cam.token) { cam.noZoom = true; const [lo, hi] = range(); cam.zoom = Math.min(hi, Math.max(lo, cam.zoom)); drawZoom(); } } finally { cam.zbusy = false; }
      if (token !== cam.token && cam.stream && !cam.opening && nativeZoom() && cam.sent !== cam.zoom) sendZoom(); // camera đã mở lại trong lúc chờ
    }
    /** Mỗi lần đổi phải gửi đủ bộ, vì yêu cầu mới thay hẳn yêu cầu cũ. Xếp hàng từng cái một, quá lâu thì bỏ. */
    let line = Promise.resolve();
    const inTime = (job, ms) => Promise.race([job, wait(ms).then(() => { throw Object.assign(new Error('quá lâu'), { late: true }); })]);
    function tune(zoom, torch) {
      const t = track(), set = { ...SIZE, advanced: [{ ...(nativeZoom() ? { zoom } : {}), ...(cam.caps.torch ? { torch } : {}) }] };
      const job = line.then(() => inTime(t.applyConstraints(set), 2500));
      line = job.catch(() => {});
      return job;
    }
    function drawZoom() {
      const [lo, hi] = range();
      zoomBar.replaceChildren(...S.zoomStops(lo, hi).map((z) => { const b = el('button', { onclick: () => { if (!zoomBar.moved) setZoom(z); } }); b.z = z; return b; }));
      markZoom();
    }
    function markZoom() {
      const all = [...zoomBar.children], on = all.filter((b) => b.z <= cam.zoom + 0.01).pop() || all[0];
      for (const b of all) { const me = b === on; b.setAttribute('aria-pressed', String(me)); b.textContent = me ? `${num(cam.zoom)}×` : num(b.z); b.setAttribute('aria-label', `Phóng ${num(b.z)} lần`); }
      dial.style.setProperty('--at', `${-Math.log2(cam.zoom) * 90}px`);
    }
    let letGo = () => {};
    { // kéo ngang trên thanh zoom: như vặn ống kính
      let from = null;
      zoomBar.addEventListener('pointerdown', (e) => { from = { x: e.clientX, z: cam.zoom }; zoomBar.moved = false; });
      zoomBar.addEventListener('pointermove', (e) => {
        if (!from) return;
        const dx = e.clientX - from.x;
        if (!zoomBar.moved && Math.abs(dx) < 8) return;
        if (!zoomBar.moved) { zoomBar.moved = true; try { zoomBar.setPointerCapture(e.pointerId); } catch (err) { /* con trỏ đã nhả */ } dial.classList.add('on'); }
        setZoom(S.zoomDrag(from.z, dx));
      });
      const end = () => { from = null; dial.classList.remove('on'); setTimeout(() => { zoomBar.moved = false; }, 0); };
      zoomBar.addEventListener('pointerup', end); zoomBar.addEventListener('pointercancel', end);
      // hai ngón trên khung ngắm: phóng. Một ngón vuốt ngang: đổi máy
      const fingers = new Map();
      let pinch = null, swipe = null;
      letGo = () => { fingers.clear(); pinch = swipe = from = null; dial.classList.remove('on'); }; // có lúc iPhone không báo nhấc ngón
      const gap = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
      view.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button, .shZoom, .shSpec')) return;
        if (!menu.hidden || !sheet.hidden) { menu.hidden = sheet.hidden = true; sync(); return; }
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (fingers.size === 2) { pinch = { d: gap(), z: cam.zoom, on: false }; swipe = null; } else swipe = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      });
      view.addEventListener('pointermove', (e) => {
        if (!fingers.has(e.pointerId)) return;
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (!pinch || fingers.size !== 2 || cam.locked || !cam.stream) return;
        if (!pinch.on) { if (Math.abs(gap() - pinch.d) < 12) return; pinch = { d: gap(), z: cam.zoom, on: true }; dial.classList.add('on'); } // chạm nhầm hai ngón thì chưa phóng
        setZoom(pinch.z * gap() / pinch.d);
      });
      const up = (e) => {
        if (!fingers.delete(e.pointerId)) return;
        if (pinch) { if (fingers.size < 2) { pinch = null; dial.classList.remove('on'); } return; }
        if (!swipe || e.type !== 'pointerup' || !cam.stream) return;
        const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
        if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy) && e.timeStamp - swipe.t < 600) {
          if (reel) { status('Đang dở cuộn, chưa đổi được máy.'); swipe = null; return; }
          const list = FL.CAMERAS, i = list.findIndex((c) => c.id === pref.cam);
          setCam(list[(i + (dx < 0 ? 1 : -1) + list.length) % list.length].id);
          status(FL.cameraById(pref.cam).name);
        }
        swipe = null;
      };
      view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
      view.addEventListener('wheel', (e) => { if (!cam.stream) return; e.preventDefault(); setZoom(cam.zoom * Math.exp(-e.deltaY * 0.002)); }, { passive: false });
    }

    function showSpec() {
      const t = track(), out = [], c = cam.caps;
      if (t) {
        out.push(`Video: ${video.videoWidth} × ${video.videoHeight}`,
          `Khung ngắm: ${finder.w || 0} × ${finder.h || 0}${cam.avg ? `, ${Math.round(1000 / cam.avg)} hình/giây, lỡ ${Math.round((cam.miss || 0) * 100)}%` : ''}`,
          `Cách vẽ: ${cam.direct ? 'thẳng' : 'qua canvas'}, theo ${cam.rvfc ? 'camera' : 'màn hình'}`,
          `Zoom: ${nativeZoom() ? `của máy, ${num(c.zoom.min)} đến ${num(c.zoom.max)}` : 'cắt hình'}`, `Đèn: ${c.torch ? 'có' : 'không'}`,
          `Ảnh tĩnh: ${root.ImageCapture ? (cam.fails ? 'có nhưng lỗi' : 'có') : 'không'}`, `Mở camera: ${cam.ms.open || '?'} ms`);
      } else out.push('Camera chưa mở.');
      out.push(...cam.log.map((x) => `Camera: ${x}`));
      if (cam.last) out.push(`Ảnh vừa chụp: ${cam.last}`);
      if (cam.ms.shot) out.push(`Bấm tới chụp tiếp được: ${cam.ms.shot} ms`);
      if (cam.ms.develop) out.push(`Áp màu một tấm: ${cam.ms.develop} ms`);
      specText.textContent = out.join('\n');
    }

    /* ----- Chụp ----- */
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const jpeg = (c) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('không tạo được file ảnh'))), 'image/jpeg', 0.95));
    /** Lấy ngay hình đang thấy. */
    function grab() {
      if (!cam.stream || !video.videoWidth) throw new Error('camera đã tắt');
      const c = makeCanvas(video.videoWidth, video.videoHeight);
      c.getContext('2d', { alpha: false }).drawImage(video, 0, 0, c.width, c.height);
      return c;
    }
    /** Ảnh tĩnh đủ cảm biến. Phải nói rõ kích thước, nếu không Safari trả về cỡ nhỏ nhất. */
    async function still() {
      const shot = new ImageCapture(track());
      await line; // Safari hỏng nếu vừa chụp vừa đổi zoom, đèn
      const size = S.photoSize(shot.getPhotoCapabilities ? await inTime(shot.getPhotoCapabilities(), 2000).catch(() => null) : null);
      const blob = await inTime(shot.takePhoto(size || undefined), 7000);
      if (!blob || !blob.size) throw new Error('ảnh rỗng');
      if (['image/jpeg', 'image/png', 'image/webp'].includes(blob.type)) return blob;
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }), c = makeCanvas(bmp.width, bmp.height);
      c.getContext('2d').drawImage(bmp, 0, 0);
      return jpeg(c);
    }
    /** Mức phóng để ảnh tĩnh đúng bằng góc nhìn lúc ngắm; 0: dùng khung hình video thì hơn. */
    async function sameView(raw, blob, aspect) {
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      try {
        if ((bmp.width > bmp.height) !== (raw.width > raw.height)) return 0;
        const small = (src) => { const [w, h] = S.fit(src.width, src.height, 384), c = makeCanvas(w, h); c.getContext('2d').drawImage(src, 0, 0, w, h); return c; };
        const src = { still: small(bmp), video: small(raw) }, c = makeCanvas(32, 32), x = c.getContext('2d', { willReadFrequently: true });
        return S.matchZoom((name, z, dx, dy) => { const s = src[name], k = S.crop(s.width, s.height, aspect, z); x.fillRect(0, 0, 32, 32); x.drawImage(s, (k.x + dx) * s.width, (k.y + dy) * s.height, k.w * s.width, k.h * s.height, 0, 0, 32, 32); return x.getImageData(0, 0, 32, 32).data; });
      } finally { bmp.close(); }
    }
    /** Hình nhỏ đúng như đang ngắm, để cuộn có ảnh ngay. Phải vẽ và chép trong cùng một nhịp. */
    function quick() {
      try {
        if (!frame()) return '';
        const [w, h] = S.fit(canvas.width, canvas.height, 300), c = makeCanvas(w, h);
        c.getContext('2d').drawImage(canvas, 0, 0, w, h);
        return c.toDataURL('image/jpeg', 0.75);
      } catch (e) { return ''; }
    }
    async function take() {
      if (cam.counting) { cam.cancel = true; return; } // bấm lần nữa khi đang đếm: huỷ
      if (cam.locked) { cam.queued = true; return; }   // đang chờ ảnh nét: chụp tiếp ngay sau đó
      if (!cam.stream || cam.opening || cam.paused) return;
      if (track().muted) { reopen('bấm chụp lúc camera bị ngắt'); return; } // chụp lúc này chỉ ra ảnh đen
      if (cam.stuck) { reopen('bấm chụp lúc đứng hình'); status('Camera vừa đứng, đang mở lại. Hãy bấm chụp lần nữa.', true); return; } // đừng lưu lại hình cũ
      if (reelFull()) { status('Hết cuộn rồi. Bấm Tráng để xem ảnh.'); return; }
      const token = cam.token, gone = () => token !== cam.token;
      hideTip(); menu.hidden = true;
      if (pref.timer) {
        cam.counting = true; cam.cancel = false;
        sync();
        for (const end = Date.now() + pref.timer * 1000; Date.now() < end && !cam.cancel && !gone();) { // theo đồng hồ, không cộng dồn nhịp
          const n = String(Math.ceil((end - Date.now()) / 1000));
          if (count.textContent !== n) count.textContent = n;
          await wait(80);
        }
        cam.counting = false; count.textContent = '';
        sync();
        if (cam.cancel || gone()) return;
      }
      const t0 = performance.now(), lit = S.needFlash(pref.flash, cam.scene && cam.scene.meanL), screen = lit && pref.front, torch = lit && !pref.front && !!cam.caps.torch;
      const how = { cam: pref.cam, aspect: pref.aspect, mirror: mirrored(), zoom: digital(), date: pref.date, thumb: '' }, mode = reel ? 'one' : pref.mode;
      cam.lastTap = performance.now();
      cam.locked = true;
      let raw = null, blob = null, broke = false;
      try {
        if (screen) { white.hidden = false; await wait(420); } // chờ camera quen sáng
        if (torch) { cam.torch = true; await tune(cam.zoom, true).catch(() => { cam.torch = false; }); await wait(450); }
        if (gone()) return;
        if (!reel) how.thumb = quick();
        blink.classList.remove('go'); void blink.offsetWidth; blink.classList.add('go');
        raw = grab(); how.via = 'khung hình'; // lấy trước: ảnh tĩnh hỏng thì camera có thể đã đen
        if (pref.full && root.ImageCapture && !cam.fails) {
          sync();
          try { blob = await still(); how.via = 'ảnh tĩnh'; } catch (e) { if (!gone()) { cam.fails++; broke = true; } } // tự mình tắt camera giữa chừng thì không phải máy hỏng
        }
      } catch (e) {
        status(`Chưa chụp được: ${e.message}`, true);
      } finally {
        white.hidden = true;
        if (torch && !gone()) { cam.torch = false; tune(cam.zoom, false).catch(() => {}); }
        cam.locked = false;
        cam.ms.shot = Math.round(performance.now() - t0);
        cam.via = how.via;
        if (broke && !gone()) { reopen('ảnh nét bị lỗi'); status('Máy này không lấy được ảnh nét tối đa. Đã giữ tấm vừa chụp ở cỡ thường.', true); }
        else if (!gone() && nativeZoom() && cam.sent !== cam.zoom) sendZoom();
        sync();
      }
      // nút chụp đã mở lại; phần dưới chạy tiếp phía sau
      if ((raw || blob) && mode !== 'one') await pairUp(mode, how, raw, blob);
      else if (raw || blob) {
        const item = place(how);
        try {
          const z = blob && raw ? await sameView(raw, blob, how.aspect).catch(() => 1) : 1;
          if (!z) { blob = null; item.via = 'khung hình'; } else item.zoom *= z;
          item.file = blob || await jpeg(raw); raw = null;
          if (has(item)) await store1(item);
          if (reelFull()) status('Hết cuộn. Bấm Tráng để xem ảnh.'); } catch (e) { drop(item); status(`Chưa giữ được ảnh: ${e.message}`, true); sync(); }
      }
      if (cam.queued) { cam.queued = false; if (!gone()) take(); }
    }

    /* ----- Cuộn phim ----- */
    let items = [], latent = [], first = null, pairs = Promise.resolve(), sel = null, big = null, lastId = 0, busy = false, devTimer = 0;
    const urls = new Map();
    const store = root.indexedDB ? openRoll() : null;
    const has = (x) => items.includes(x) || latent.includes(x);
    const copy = async (b) => new Blob([await b.arrayBuffer()], { type: b.type });
    /** Ảnh đọc từ kho chỉ là lối dẫn tới file; Safari xoá file đó khi ghi đè lên tấm ấy, nên phải chép vào bộ nhớ trước. */
    async function hold(x) {
      if (!x.disk) return;
      const { file } = x, out = x.out || (x.prev && x.prev.out);
      let rec = null;
      const read = async (b, key) => { try { return await copy(b); } catch (e) { rec = rec || await store.get(x.id); if (!rec || !rec[key]) throw e; return copy(rec[key]); } };
      const a = await read(file, 'file'), b = out ? await read(out, 'out') : null;
      x.file = a;
      if (b && x.out === out) { dropUrl(x); x.out = b; }
      if (b && x.prev && x.prev.out === out) x.prev.out = b;
      x.disk = false;
    }
    /** Đã chia sẻ hay chưa ghi riêng ngoài kho ảnh: khỏi phải chép và ghi lại cả tấm chỉ vì một dấu. */
    const marks = () => { try { return new Map((JSON.parse(localStorage.getItem(SHARED)) || []).map((x) => (Array.isArray(x) ? x : [x, 0]))); } catch (e) { return new Map(); } }; // id -> giờ lưu; bản cũ chỉ có id
    const mark = (list, on) => { const m = marks(); for (const x of list) { if (on) m.set(x.id, x.savedAt || 0); else m.delete(x.id); } try { localStorage.setItem(SHARED, JSON.stringify([...m])); } catch (e) { /* chế độ riêng tư: lần sau hiện lại là chưa lưu */ } };
    let writes = Promise.resolve(); // ghi lần lượt, để tấm này không bị xoá file lúc đang chép
    const inLine = (job) => { const p = writes.then(job); writes = p.catch(() => {}); return p; };
    const save = (x) => inLine(async () => {
      if (!store) throw new Error('trình duyệt không có chỗ cất');
      await hold(x);
      if (!has(x)) return; // vừa bị xoá
      const { failed, lost, disk, prev, ...rec } = x;
      await store.put(prev ? { ...rec, ...prev } : rec); // đang đổi máy dở thì cất bản cũ còn tốt
    });
    function place(how) {
      const time = Date.now();
      lastId = Math.max(time, lastId + 1);
      const item = { id: lastId, time, file: null, w: 0, h: 0, out: null, thumb: '', shared: false, cam: pref.cam, aspect: null, mirror: false, zoom: 1, date: pref.date, via: '', ...how, ...(reel ? { cam: reel.cam, reel: reel.id } : {}) };
      (reel ? latent : items).push(item);
      sync();
      return item;
    }
    /** Cất bản gốc trước, rồi mới áp màu. */
    async function store1(item) {
      try {
        await save(item);
        delete item.lost;
        for (const x of [...items, ...latent]) if (x.lost && x.file) save(x).then(() => { delete x.lost; }, () => {}); // kho đã ghi lại được: cất bù
      } catch (e) {
        item.lost = true;
        status(`Không cất được vào cuộn (${e.message}). ${latent.includes(item) ? 'Hãy tráng cuộn rồi lưu ảnh' : 'Hãy lưu tấm này'} trước khi đóng trang.`, true);
      }
      developSoon();
    }
    const add = (how) => store1(place(how));
    const drop = (x) => { for (const list of [items, latent]) { const i = list.indexOf(x); if (i >= 0) list.splice(i, 1); } };

    /* ----- Nửa khung, chụp chồng: ghép thành một bản gốc rồi mới áp màu ----- */
    /** Cắt, lật, phóng một lần chụp đúng như lúc ngắm. */
    async function bake(src, how, max) {
      const bmp = src instanceof Blob ? await createImageBitmap(src, { imageOrientation: 'from-image' }) : src;
      const k = S.crop(bmp.width, bmp.height, how.aspect, how.zoom), [w, h] = S.fit(k.w * bmp.width, k.h * bmp.height, max), c = makeCanvas(w, h), x = c.getContext('2d', { alpha: false });
      if (how.mirror) x.setTransform(-1, 0, 0, 1, w, 0);
      x.drawImage(bmp, k.x * bmp.width, k.y * bmp.height, k.w * bmp.width, k.h * bmp.height, 0, 0, w, h);
      if (bmp !== src) bmp.close();
      return c;
    }
    function combine(mode, a, b) {
      const L = mode === 'half' ? S.pairLayout(a.width, a.height, pref.gap !== 'none') : { w: a.width, h: a.height, W: a.width, H: a.height, at: [[0, 0], [0, 0]] };
      const c = makeCanvas(L.W, L.H), x = c.getContext('2d', { alpha: false });
      x.fillStyle = mode === 'half' && pref.gap === 'white' ? '#fff' : '#000';
      x.fillRect(0, 0, L.W, L.H);
      if (mode === 'double') x.globalAlpha = 0.78; // mỗi lần phơi bớt sáng để hai hình cộng lại không cháy
      x.drawImage(a, 0, 0, a.width, a.height, 0, 0, L.w, L.h);
      if (mode === 'double') x.globalCompositeOperation = 'screen';
      x.drawImage(b, ...S.cover(b.width, b.height, L.w, L.h), ...L.at[1], L.w, L.h);
      return c;
    }
    const inPair = (job) => { const p = pairs.then(job); pairs = p.catch(() => {}); return p; }; // bấm nhanh hai lần: tấm một phải xong trước
    const pairUp = (mode, how, raw, blob) => inPair(async () => {
      try {
        const z = blob && raw ? await sameView(raw, blob, how.aspect).catch(() => 1) : 1;
        const tile = await bake(z && blob ? blob : raw, { ...how, zoom: (how.zoom || 1) * (z || 1) }, mode === 'half' ? 3000 : 4032);
        if (!first) {
          let thumb = how.thumb;
          if (!thumb) { const [w, h] = S.fit(tile.width, tile.height, 300), c = makeCanvas(w, h); c.getContext('2d').drawImage(tile, 0, 0, w, h); thumb = c.toDataURL('image/jpeg', 0.75); }
          first = { id: FIRST, file: await jpeg(tile), thumb, cam: how.cam, date: how.date };
          sync();
          if (store) await inLine(() => store.put(first)).catch(() => {}); // không cất được thì vẫn chụp tiếp tấm hai được
          return;
        }
        const a = await createImageBitmap(first.file), file = await jpeg(combine(mode, a, tile));
        a.close();
        const item = place({ file, cam: how.cam, date: how.date, via: S.MODES[mode].toLowerCase() });
        await store1(item);
        await dropFirst();
      } catch (e) { status(`Chưa ghép được: ${e.message}. ${first ? 'Tấm 1 vẫn còn, hãy chụp lại tấm 2.' : 'Hãy chụp lại.'}`, true); }
    });
    async function dropFirst() {
      first = null;
      sync();
      if (store) await inLine(() => store.del(FIRST)).catch(() => {});
    }
    function setMode(id) {
      if (cam.counting) return;
      pref.mode = id; keep(); sync();
      if (id === 'one') inPair(async () => { // tấm một đang chờ thì thành ảnh thường
        if (!first) return;
        const { file, cam: c, date } = first;
        await store1(place({ file, cam: c, date, via: 'tấm lẻ' }));
        await dropFirst();
        status('Tấm 1 đã được giữ thành một ảnh thường.');
      });
    }
    function fromPhone(f) {
      if (reelFull()) { status('Hết cuộn rồi. Bấm Tráng để xem ảnh.', true); return; }
      const how = { aspect: null, via: 'camera gốc' };
      if (reel || pref.mode === 'one') add({ file: f, ...how });
      else pairUp(pref.mode, { ...how, cam: pref.cam, date: pref.date, mirror: false, zoom: 1, thumb: '' }, null, f);
    }

    /* ----- Cuộn 12, 24, 36: chụp hết rồi mới được xem ----- */
    let reel = null;
    try { reel = S.readReel(localStorage.getItem(REEL)); } catch (e) { /* chế độ riêng tư */ }
    const reelFull = () => !!reel && latent.length >= reel.size;
    function setReel(x) {
      reel = x; look = null;
      try { if (x) localStorage.setItem(REEL, JSON.stringify(x)); else localStorage.removeItem(REEL); } catch (e) { /* tải lại trang thì ảnh của cuộn hiện ra như ảnh thường */ }
    }
    function pickReel() {
      if (cam.locked || cam.counting) return;
      if (first) { status('Hãy chụp nốt tấm 2, hoặc bấm × để bỏ tấm 1, rồi mới lắp cuộn.', true); return; }
      openSheet(null, (id) => { setReel({ id: Date.now(), size: pref.reel, cam: id }); status(`Đã lắp cuộn ${pref.reel} kiểu. Chụp xong mới xem được ảnh.`); });
    }
    function developReel() {
      const n = latent.length, left = reel ? reel.size - n : 0;
      if (!n || cam.locked || cam.counting || (left > 0 && !confirm(`Tráng luôn ${n} kiểu đã chụp? ${left} kiểu còn lại sẽ bỏ.`))) return;
      items = [...items, ...latent].sort((a, b) => a.id - b.id);
      latent = [];
      setReel(null);
      showRoll(true);
      status(`Đang tráng ${n} ảnh.`);
    }
    async function unloadReel() {
      if (cam.locked || cam.counting || !reel) return;
      if (latent.length && !confirm(`Bỏ cuộn và xoá ${latent.length} ảnh chưa tráng? Không lấy lại được.`)) return;
      const list = latent, id = reel.id;
      try { for (const x of list.slice()) { if (store) await inLine(() => store.del(x.id)); drop(x); } } catch (e) { status(`Không xoá được: ${e.message}`, true); sync(); return; }
      if (reel && reel.id === id) setReel(null);
      sync();
    }
    async function imageOf(item, light) {
      const img = await app.makeImage(new File([item.file], S.fileName(item), { type: item.file.type || 'image/jpeg', lastModified: item.time }), light);
      img.recipe = S.withFrame(recipeOf(item.cam, item.date !== false), item.frame);
      img.geo.flipH = !!item.mirror;
      img.geo.crop = S.crop(img.w, img.h, item.aspect, item.zoom || 1);
      if (!light) img.hist = app.freshHist(img);
      return img;
    }
    const lookOf = (x) => `${x.cam}|${x.frame || ''}`;
    /** Đang ngắm thì đợi ngớt tay mới áp màu, để khung ngắm không khựng. */
    function developSoon() {
      clearTimeout(devTimer);
      const live = cam.stream && !cam.paused, left = live ? 1600 - (performance.now() - cam.lastTap) : 0;
      if (left > 0 || cam.locked || cam.counting) devTimer = setTimeout(developSoon, Math.max(200, left)); else develop();
    }
    async function develop() {
      if (busy) return;
      busy = true;
      let again = false;
      try {
        for (;;) {
          const wet = items.filter((x) => x.file && !x.out && !x.failed), item = wet.includes(big) ? big : wet[0];
          if (!item || state.tab !== 'shoot') break; // dùng chung bộ vẽ với phần chỉnh ảnh: rời tab thì nghỉ, quay lại làm tiếp
          if (cam.stream && !cam.paused && (cam.locked || cam.counting || performance.now() - cam.lastTap < 1500)) { again = true; break; }
          while (state.busy) await wait(200); // đang xuất ở tab khác
          const t0 = performance.now(), used = lookOf(item);
          try {
            if (item.disk) await inLine(() => hold(item));
            const img = await imageOf(item, true);
            let thumb = '', size = '';
            const r = await app.renderFull(img, 'jpg', 0.92, { bmp: img.bmp, peek: (cv) => {
              const [w, h] = S.fit(cv.width, cv.height, 360), c = makeCanvas(w, h);
              c.getContext('2d').drawImage(cv, 0, 0, w, h);
              thumb = c.toDataURL('image/jpeg', 0.8); size = `${cv.width} × ${cv.height}`;
            } });
            URL.revokeObjectURL(img.url);
            if (lookOf(item) !== used) continue; // vừa đổi máy hoặc khung trong lúc áp màu
            dropUrl(item);
            Object.assign(item, { out: r.blob, w: img.w, h: img.h, thumb });
            delete item.prev; delete item.tries;
            cam.ms.develop = Math.round(performance.now() - t0);
            cam.last = `${img.w} × ${img.h} (${item.via}), lưu ra ${size}`;
            if (items.includes(item) && !item.lost) await save(item).catch(() => { item.lost = true; status('Hết chỗ cất trong trình duyệt. Hãy lưu ảnh rồi xoá bớt cuộn.', true); });
          } catch (e) {
            if (lookOf(item) !== used || !items.includes(item)) continue;
            item.tries = (item.tries || 0) + 1;
            if (item.tries < 3) { await wait(400); continue; } // thường là thiếu bộ nhớ nhất thời
            delete item.tries;
            if (item.prev) { Object.assign(item, item.prev); delete item.prev; if (item.shared) mark([item], true); status(`Chưa đổi được: ${e.message}. Ảnh vẫn giữ như cũ, hãy thử lại.`, true); }
            else { item.failed = true; status(`Chưa áp màu được một tấm: ${e.message}. Bản gốc vẫn còn, bấm Đổi máy để thử lại.`, true); }
          }
          sync();
          await wait(30);
        }
      } finally { busy = false; }
      if (again) developSoon();
      if (state.tab !== 'shoot') app.rebuild(); // trả bộ vẽ chung về ảnh đang chỉnh
    }
    const urlOf = (x) => { if (!urls.has(x)) urls.set(x, URL.createObjectURL(x.out)); return urls.get(x); };
    const dropUrl = (x) => { if (urls.has(x)) { URL.revokeObjectURL(urls.get(x)); urls.delete(x); } };

    const title = el('b'), pickBtn = text('Chọn', () => { sel = sel ? null : new Set(); sync(); }, 'small');
    const grid = el('div', { class: 'shRollGrid' }), photo = el('img', { class: 'shPhoto', alt: 'Ảnh đang xem' }), info = el('p', { class: 'shInfo' });
    const delBtn = text('Xoá', remove), filmOf = text('Đổi máy', () => openSheet(big)), frameBtn = text('Khung', () => openFrames(big)), editBtn = text('Chỉnh', edit), saveBtn = text('Lưu', () => share(), 'primary'), allBtn = text('Lưu cả', () => share(true));
    const roll = el('div', { class: 'shRoll', hidden: '' }, [
      el('div', { class: 'shTop' }, [icon('back', 'Quay lại', () => { if (big) { dropUrl(big); big = null; sync(); } else if (sel) { sel = null; sync(); } else showRoll(false); }), title, pickBtn]),
      grid, photo, info, el('div', { class: 'shActs' }, [delBtn, filmOf, frameBtn, editBtn, allBtn, saveBtn])]);
    { // vuốt ngang để xem tấm kế
      let from = null;
      photo.draggable = false;
      photo.addEventListener('pointerdown', (e) => { from = { x: e.clientX, y: e.clientY }; });
      photo.addEventListener('pointerup', (e) => {
        const dx = from ? e.clientX - from.x : 0, dy = from ? e.clientY - from.y : 0;
        from = null;
        if (Math.abs(dx) < 50 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
        const next = items[items.indexOf(big) + (dx < 0 ? -1 : 1)]; // tấm mới nằm trước
        if (next) { dropUrl(big); big = next; sync(); }
      });
    }
    function showRoll(on) {
      letGo();
      roll.hidden = !on;
      if (big) dropUrl(big);
      sel = big = null; menu.hidden = sheet.hidden = true;
      hideTip();
      if (on && cam.counting) cam.cancel = true;
      if (on) { // tạm dừng vẽ, giữ camera một lúc để quay lại là chụp được ngay
        if (cam.opening) { cam.resume = true; stop(); }
        else if (cam.stream) { cam.paused = true; cam.loop++; clearTimeout(cam.warm); cam.warm = setTimeout(() => { cam.resume = true; stop(); }, WARM); }
        developSoon();
      } else if (cam.stream) { clearTimeout(cam.warm); cam.paused = false; cam.fresh = performance.now(); cam.stat.t = 0; if (track().muted) reopen('về từ cuộn phim'); else { if (video.paused) video.play().catch(() => {}); run(); } } else start();
      sync();
    }
    async function edit() {
      const item = big;
      if (!item || !item.file || editBtn.disabled) return;
      editBtn.disabled = true;
      try {
        if (item.disk) await inLine(() => hold(item));
        const img = await imageOf(item);
        if (big !== item || state.tab !== 'shoot') { URL.revokeObjectURL(img.url); return; } // đã bỏ đi chỗ khác trong lúc chờ
        showRoll(true); roll.hidden = true;
        await app.openImage(img);
      } catch (e) { status(`Không mở được ảnh: ${e.message}`, true); } finally { editBtn.disabled = false; }
    }
    async function remove() {
      const list = S.targets(items, sel, big), left = list.filter((x) => !x.shared).length;
      if (!list.length || !confirm(`Xoá ${list.length} ảnh khỏi cuộn?${left ? ` ${left} ảnh chưa lưu vào thư viện.` : ''} Không lấy lại được.`)) return;
      for (const x of list) {
        try { if (store) await inLine(() => store.del(x.id)); } catch (e) { if (!x.lost) { status(`Không xoá được: ${e.message}`, true); break; } } // kể cả tấm cất thiếu: bản gốc có thể đã nằm trong kho
        dropUrl(x);
        drop(x);
        mark([x], false);
      }
      big = null; sel = null;
      sync();
    }
    /** Chọn nhiều tấm thì chỉ lưu tấm mới, trừ khi bấm "Lưu cả"; toàn tấm đã lưu thì hỏi lại. */
    function share(all) {
      const list = S.targets(items, sel, big).filter((x) => x.out), { fresh, old } = S.splitSaved(list);
      if (!list.length) return;
      if (all === true || !old.length) send(list);
      else if (fresh.length) send(fresh, old.length);
      else app.ask(`${old.length > 1 ? `${old.length} tấm này đã lưu rồi` : `Tấm này đã lưu ${FL.saved.when(old[0].savedAt)}`}. Lưu thêm bản nữa?`, 'Lưu thêm bản nữa', () => send(old));
    }
    /** Safari chỉ mở bảng chia sẻ ngay sau cú chạm: ảnh phải xong từ trước, ở đây không chờ gì cả. */
    async function send(list, skipped) {
      const names = FL.uniqueNames(list.map(S.fileName)), files = list.map((x, i) => new File([x.out], names[i], { type: 'image/jpeg' }));
      if (navigator.canShare && navigator.canShare({ files })) {
        try { await navigator.share({ files }); } catch (e) {
          if (e.name !== 'AbortError') status(`Không mở được bảng chia sẻ: ${e.message}`, true);
          return;
        }
      } else files.forEach((f, i) => setTimeout(() => app.download(f, f.name), i * 400));
      for (const x of list) { x.shared = true; x.savedAt = Date.now(); }
      mark(list, true);
      sel = null;
      status(`Đã chia sẻ ${list.length} ảnh.${skipped ? ` Bỏ qua ${skipped} ảnh đã lưu.` : ''} Ảnh vẫn còn trong cuộn tới khi bạn xoá.`);
      sync();
    }
    /** Đổi máy hoặc khung cho một tấm đã chụp: làm lại từ bản gốc. to: {cam} hoặc {frame}; frame rỗng là khung của máy. */
    function refilm(item, to) {
      if (lookOf({ ...item, ...to }) === lookOf(item) && item.out) return;
      dropUrl(item);
      if (item.out) item.prev = { cam: item.cam, frame: item.frame, out: item.out, thumb: item.thumb, shared: item.shared, savedAt: item.savedAt }; // giữ bản cũ tới khi bản mới xong
      Object.assign(item, { ...to, out: null, shared: false, savedAt: 0 });
      mark([item], false);
      delete item.failed; delete item.tries;
      sync();
      develop();
    }

    /* ----- Ngăn chọn máy: xem thử ngay trên cảnh đang ngắm ----- */
    const sheetBody = el('div', { class: 'shSheetBody' }), sheetTitle = el('b');
    const sheet = el('div', { class: 'shSheet', hidden: '', role: 'dialog', 'aria-label': 'Chọn máy film' }, [el('div', { class: 'shSheetTop' }, [sheetTitle, icon('down', 'Đóng', () => { sheet.hidden = true; sync(); })]), sheetBody]);
    let sheetFor = null, paintJob = 0;
    /** load: đang chọn máy để lắp cuộn. */
    async function openSheet(item, load) {
      if (cam.counting || cam.locked) return;
      sheetFor = item; menu.hidden = true; hideTip();
      sheetTitle.textContent = item ? 'Đổi máy cho ảnh này' : load ? 'Lắp cuộn phim' : 'Chọn máy film';
      const g = cam.scene && !item ? cam.scene : null, cards = [];
      const group = (name, ids) => (ids.length ? [el('h3', { text: name }), el('div', { class: 'shCards' }, ids.map((id) => {
        const c = FL.cameraById(id), art = el('span', { class: 'art' });
        art.innerHTML = FL.cameraSvg(c);
        const b = el('button', { class: 'shCard', 'data-cam': id, onclick: () => { if (load) { load(id); sheet.hidden = true; } else if (sheetFor) { refilm(sheetFor, { cam: id }); sheet.hidden = true; } else setCam(id); sync(); } }, [art, el('b', { text: c.name }), el('small', { text: c.line })]);
        cards.push({ id, art });
        return b;
      }))] : []);
      const sizes = load ? S.REELS.map((n) => el('button', { class: 'btn', text: `${n} kiểu`, 'aria-pressed': String(n === pref.reel), onclick: () => { pref.reel = n; keep(); sizes.forEach((b, i) => b.setAttribute('aria-pressed', String(S.REELS[i] === n))); } })) : [];
      sheetBody.replaceChildren(...(load ? [el('div', { class: 'shSizes' }, sizes), el('p', { class: 'shNote', text: 'Chọn máy để lắp phim. Trong lúc chụp không đổi máy, không xem lại ảnh; màu film hiện ra khi tráng.' })] : []), ...group(g ? `Hợp cảnh này: ${g.why}` : '', g ? g.ids : []), ...(item ? [] : group('Vừa dùng', pref.recent.filter((id) => id !== pref.cam))),
        ...FL.CAM_CATS.flatMap((k) => group(k.name, FL.CAMERAS.filter((c) => c.cat === k.id).map((c) => c.id))));
      sheetBody.scrollTop = 0;
      sheet.hidden = false;
      sync();
      const job = ++paintJob, src = await sampleOf(item).catch(() => null);
      if (!src) return; // chưa có cảnh: chỉ có hình thân máy
      for (const id of [...new Set(cards.map((x) => x.id))]) {
        if (job !== paintJob || sheet.hidden) return;
        const pic = app.paintLook(src, { ...recipeOf(id, false), frameStyle: 'none' });
        if (!pic) return;
        for (const x of cards) if (x.id === id) { const c = makeCanvas(pic.width, pic.height); c.getContext('2d').drawImage(pic, 0, 0); x.art.append(c); }
        await wait(0);
      }
    }
    /** Đổi khung nhanh: mỗi ô là chính tấm ảnh này trong khung đó. */
    async function openFrames(item) {
      if (!item || cam.counting || cam.locked) return;
      sheetFor = item; menu.hidden = true; hideTip();
      sheetTitle.textContent = 'Đổi khung cho ảnh này';
      const own = recipeOf(item.cam, false).frameStyle, cards = [];
      const group = (name, ids) => [el('h3', { text: name }), el('div', { class: 'shCards shFrames' }, ids.map((id) => {
        const F = FL.frames.STYLES[id], art = el('span', { class: 'art' });
        cards.push({ id, art });
        return el('button', { class: 'shCard', 'data-frame': id, onclick: () => { refilm(item, { frame: id === own ? null : id }); sheet.hidden = true; sync(); } }, [art, el('b', { text: F ? F.name : 'Không khung' }), el('small', { text: F ? F.note : 'Chỉ có ảnh' })]);
      }))];
      sheetBody.replaceChildren(...group('Khung của máy', [own]), ...group('Khung khác', FL.ENUMS.frameStyle.filter((id) => id !== own)));
      sheetBody.scrollTop = 0;
      sheet.hidden = false;
      sync();
      const job = ++paintJob, src = await sampleOf(item, true).catch(() => null);
      if (!src || job !== paintJob || sheet.hidden) return;
      const pic = app.paintLook(src, { ...recipeOf(item.cam, false), frameStyle: 'none' });
      if (!pic) return;
      for (const { id, art } of cards) {
        const r = S.withFrame(recipeOf(item.cam, false), id), c = makeCanvas(pic.width, pic.height);
        if (id === 'none') c.getContext('2d').drawImage(pic, 0, 0);
        else {
          const L = FL.frames.layout(id, pic.width, pic.height, { pad: r.framePad, fit: r.frameFit, shift: r.frameShift, maxSize: 320 });
          c.width = L.W; c.height = L.H;
          FL.frames.draw(c.getContext('2d'), pic, L, id, { paper: r.frameColor, text: '', lines: ['', ''], label: '', n: 1, mono: r.preset === 'trix' });
        }
        art.append(c);
      }
    }
    /** whole: đúng phần ảnh được giữ lại, không cắt vuông. */
    async function sampleOf(item, whole) {
      const side = 168, c = makeCanvas(side, side);
      if (item) {
        if (item.disk) await inLine(() => hold(item));
        const bmp = await createImageBitmap(item.file, { imageOrientation: 'from-image' }), m = Math.min(bmp.width, bmp.height), x = c.getContext('2d');
        let cut = [(bmp.width - m) / 2, (bmp.height - m) / 2, m, m];
        if (whole) {
          const k = S.crop(bmp.width, bmp.height, item.aspect, item.zoom || 1);
          cut = [k.x * bmp.width, k.y * bmp.height, k.w * bmp.width, k.h * bmp.height];
          [c.width, c.height] = S.fit(cut[2], cut[3], 300);
        }
        if (item.mirror) x.setTransform(-1, 0, 0, 1, c.width, 0);
        x.drawImage(bmp, ...cut, 0, 0, c.width, c.height);
        bmp.close();
      } else {
        if (!cam.stream || !video.videoWidth) return null;
        paintVideo(c, S.crop(video.videoWidth, video.videoHeight, '1:1', digital()), mirrored());
      }
      return c;
    }

    function drawRoll() {
      const list = S.targets(items, sel, big), wet = list.filter((x) => !x.out && !x.failed).length, done = S.splitSaved(list.filter((x) => x.out)), okay = done.fresh.length + done.old.length, mixed = !!sel && !!done.fresh.length && !!done.old.length;
      title.textContent = big ? `${items.length - items.indexOf(big)} / ${items.length}` : sel ? `Đã chọn ${sel.size}` : `Cuộn phim, ${items.length} ảnh`;
      grid.classList.toggle('dark', items.some((x) => x.reel && !x.out && !x.failed));
      pickBtn.style.display = big || !items.length ? 'none' : '';
      pickBtn.textContent = sel ? 'Xong' : 'Chọn';
      grid.hidden = !!big; photo.hidden = !big;
      if (big) { const u = big.out ? urlOf(big) : big.thumb; photo.alt = u ? 'Ảnh đang xem' : big.failed ? 'Lỗi màu' : 'Đang áp màu…'; if (!u) photo.removeAttribute('src'); else if (photo.getAttribute('src') !== u) photo.src = u; }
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
      info.textContent = big ? `${c ? c.name : ''}${big.frame ? ` · khung ${(FL.frames.STYLES[big.frame] || { name: 'không' }).name}` : ''}${big.w ? ` · gốc ${big.w} × ${big.h}` : ''} · ${big.via}${big.reel ? ' · từ cuộn' : ''}${big.shared ? ' · đã chia sẻ' : ' · chưa lưu'}` : mixed ? `Bỏ qua ${done.old.length} ảnh đã lưu.` : items.some((x) => !x.shared) ? 'Chấm cam: chưa lưu vào thư viện.' : '';
      vis(allBtn, mixed && !wet); allBtn.textContent = `Lưu cả ${okay}`;
      vis(editBtn, big); vis(filmOf, big); vis(frameBtn, big); vis(delBtn, big || sel);
      delBtn.disabled = !list.length;
      saveBtn.disabled = !okay || wet > 0;
      saveBtn.textContent = wet ? `Đang áp màu, còn ${wet}…` : big ? 'Lưu ảnh' : mixed ? `Lưu ${done.fresh.length} ảnh mới` : okay ? `Lưu ${okay} ảnh` : sel ? 'Chọn ảnh để lưu' : 'Đã lưu hết';
    }
    function sync() {
      const live = !!cam.stream && !cam.opening, c = FL.cameraById(reel ? reel.cam : pref.cam), waiting = !!first && !reel;
      vis(cover, !live); vis(open, !cam.opening || cam.slow);
      finder.classList.toggle('off', !live);
      vis(over, live);
      vis(mirrorBtn, pref.front);
      mirrorBtn.textContent = `Soi gương: ${pref.mirror ? 'bật' : 'tắt'}`;
      mirrorBtn.setAttribute('aria-pressed', String(pref.mirror));
      vis(flashBtn, pref.front || !!cam.caps.torch);
      flashBtn.lastChild.textContent = FLASH[pref.flash];
      flashBtn.setAttribute('aria-label', `Đèn: ${FLASH[pref.flash]}`);
      flashBtn.classList.toggle('lit', pref.flash !== 'off');
      timerBtn.lastChild.textContent = pref.timer ? `${pref.timer} giây` : 'Tắt';
      timerBtn.setAttribute('aria-label', `Hẹn giờ: ${timerBtn.lastChild.textContent}`);
      timerBtn.classList.toggle('lit', pref.timer > 0);
      aspectBtn.textContent = pref.aspect;
      aspectBtn.setAttribute('aria-label', `Tỉ lệ ${pref.aspect}`);
      moreBtn.setAttribute('aria-expanded', String(!menu.hidden));
      for (const b of rowsOf) b.setAttribute('aria-checked', String(pref[b.key]));
      vis(lines, pref.grid);
      vis(modes, !reel); vis(reelBar, reel); vis(strip, !reel);
      for (const b of modeBtns) b.setAttribute('aria-pressed', String(b.mode === pref.mode));
      gapSub.textContent = S.GAPS[pref.gap];
      vis(pairChip, waiting); vis(ghost, waiting && pref.mode === 'double');
      if (first && pairPic.getAttribute('src') !== first.thumb) pairPic.src = ghost.src = first.thumb;
      if (reel) {
        reelName.textContent = `Cuộn ${c.name}`;
        reelLeft.textContent = reelFull() ? `Đã hết ${reel.size} kiểu` : `Đã chụp ${latent.length} / ${reel.size}`;
        reelGo.disabled = !latent.length;
        reelGo.classList.toggle('primary', reelFull());
      }
      filmBtn.disabled = !!reel;
      shut.disabled = !live || reelFull();
      shut.classList.toggle('wait', cam.locked);
      shut.setAttribute('aria-label', cam.counting ? 'Huỷ chụp' : 'Chụp');
      for (const b of [...strip.children, ...sheetBody.querySelectorAll('.shCard')]) b.setAttribute('aria-pressed', String(b.dataset.frame ? !!sheetFor && b.dataset.frame === S.withFrame(recipeOf(sheetFor.cam, false), sheetFor.frame).frameStyle : b.dataset.cam === (sheetFor && !sheet.hidden ? sheetFor.cam : pref.cam)));
      if (filmBtn.cam !== c.id) { filmBtn.cam = c.id; filmBtn.innerHTML = FL.cameraSvg(c); filmBtn.append(el('span', { text: c.name })); filmBtn.setAttribute('aria-label', `Máy ${c.name}, bấm để đổi`); }
      const last = items[items.length - 1];
      rollBtn.style.backgroundImage = last && last.thumb ? `url(${last.thumb})` : '';
      rollBtn.replaceChildren(el('span', { text: String(items.length) }));
      rollBtn.setAttribute('aria-label', `Mở cuộn phim, ${items.length} ảnh`);
      if (!spec.hidden) showSpec();
      if (!roll.hidden) drawRoll();
    }

    for (const k of ['gesturestart', 'gesturechange']) box.addEventListener(k, (e) => { if (!box.classList.contains('zoomed')) e.preventDefault(); }); // Safari: đừng phóng cả trang
    const pageZoom = () => box.classList.toggle('zoomed', !!root.visualViewport && root.visualViewport.scale > 1.01); // vào đây khi trang đang phóng sẵn: phải cho thu lại
    if (root.visualViewport) root.visualViewport.addEventListener('resize', pageZoom);
    box.append(top, view, modes, reelBar, strip, keys, menu, roll, sheet, video, white);
    document.addEventListener('visibilitychange', () => {
      if (state.tab !== 'shoot') return;
      if (document.hidden) { if (active()) { cam.resume = true; stop(); } } else wake();
    });
    if (store) store.all().then((old) => {
      const m = marks();
      for (const x of old) { x.disk = true; x.shared = x.shared || m.has(x.id); x.savedAt = m.get(x.id) || x.savedAt || 0; }
      const now = [...items, ...latent], all = [...old.filter((x) => x.id > 0 && !now.some((y) => y.id === x.id)), ...now].sort((a, b) => a.id - b.id), part = old.find((x) => x.id === FIRST);
      ({ shown: items, latent } = S.splitReel(all, reel));
      lastId = all.length ? all[all.length - 1].id : 0;
      if (part && !first) inPair(async () => { const file = await copy(part.file); if (!first) { first = { id: FIRST, file, thumb: part.thumb, cam: part.cam, date: part.date }; sync(); } });
      sync();
      developSoon();
    }).catch(() => status('Không đọc được cuộn phim đã cất.', true));
    sync();

    return {
      enter() { sheet.hidden = menu.hidden = true; sync(); reveal('instant'); developSoon(); if (roll.hidden && !active()) start(); },
      leave() { if (active()) stop(); if (!roll.hidden) { if (big) dropUrl(big); big = sel = null; roll.hidden = true; } sheet.hidden = menu.hidden = true; hideTip(); },
    };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
