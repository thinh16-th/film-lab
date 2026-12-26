/* Film Lab — tab Ảnh thẻ: cắt đúng cỡ cm, đổi nền, xếp tờ in. Tắt mọi filter và chất liệu.
   FL.idp là phần tính toán thuần; FL.initIdPhoto(app) dựng giao diện. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});
  const idp = FL.idp = {};
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* w, h: mm. crown, chin: đỉnh đầu và cằm nên nằm ở đâu, tính theo chiều cao ảnh từ trên xuống.
     Cỡ Việt Nam: mắt ở 40% từ trên; độ cao đầu là gợi ý vì chưa thấy văn bản ghi số mm. */
  idp.SIZES = [
    { id: '3x4', name: '3 × 4 cm', use: 'Hồ sơ, thẻ', w: 30, h: 40, crown: 0.1, chin: 0.7 },
    { id: '4x6', name: '4 × 6 cm', use: 'Hộ chiếu, hồ sơ', w: 40, h: 60, crown: 0.1, chin: 0.7 },
    { id: '2x3', name: '2 × 3 cm', use: 'Thẻ nhỏ', w: 20, h: 30, crown: 0.1, chin: 0.7 },
    { id: '35x45', name: '3,5 × 4,5 cm', use: 'Visa Âu, Nhật, Hàn', w: 35, h: 45, crown: 0.09, chin: 0.84 },
    { id: '51x51', name: '5 × 5 cm', use: 'Visa Mỹ', w: 50.8, h: 50.8, crown: 0.12, chin: 0.72 },
  ];
  idp.PAPERS = { '10x15': { name: '10 × 15 cm', w: 101.6, h: 152.4 }, '13x18': { name: '13 × 18 cm', w: 127, h: 177.8 }, a4: { name: 'A4', w: 210, h: 297 } };
  idp.GAP = 2;       // mm giữa hai ảnh, đủ một đường kéo
  idp.MARGIN = 3.7;  // mm chừa mép giấy
  idp.sizeById = (id) => idp.SIZES.find((s) => s.id === id) || idp.SIZES[0];
  idp.px = (mm, dpi) => Math.round(mm / 25.4 * dpi);

  /** Xếp hàng loạt một cỡ, chọn chiều giấy chứa được nhiều hơn. {w, h (mm giấy), items: [{x, y, size}]}. */
  idp.sheet = function (paper, size) {
    const one = (W, H) => {
      const n = (len, item) => Math.max(0, Math.floor((len - 2 * idp.MARGIN + idp.GAP) / (item + idp.GAP) + 1e-6));
      return { W, H, cols: n(W, size.w), rows: n(H, size.h) };
    };
    const a = one(paper.w, paper.h), b = one(paper.h, paper.w), best = b.cols * b.rows > a.cols * a.rows ? b : a;
    return idp.pack(best.W, best.H, Array(best.rows).fill([size, best.cols]));
  };
  /** Tờ trộn: phần trên 4 × 6, phần dưới 3 × 4. */
  idp.mixed = function (paper) {
    const A = idp.sizeById('4x6'), B = idp.sizeById('3x4'), W = paper.w - 2 * idp.MARGIN + idp.GAP, H = paper.h - 2 * idp.MARGIN + idp.GAP;
    const ra = Math.max(1, Math.floor(H * 0.45 / (A.h + idp.GAP))), rb = Math.floor((H - ra * (A.h + idp.GAP)) / (B.h + idp.GAP) + 1e-6);
    const cols = (s) => Math.floor(W / (s.w + idp.GAP) + 1e-6);
    return idp.pack(paper.w, paper.h, [...Array(ra).fill([A, cols(A)]), ...Array(rb).fill([B, cols(B)])]);
  };
  /** rows: [[cỡ, số ảnh]...]; mỗi hàng cân giữa, cả khối cân giữa tờ giấy. */
  idp.pack = function (W, H, rows) {
    const items = [], total = rows.reduce((s, [z]) => s + z.h + idp.GAP, -idp.GAP);
    let y = (H - total) / 2;
    for (const [size, n] of rows) {
      const x0 = (W - n * size.w - (n - 1) * idp.GAP) / 2;
      for (let i = 0; i < n; i++) items.push({ x: x0 + i * (size.w + idp.GAP), y, size });
      y += size.h + idp.GAP;
    }
    return { w: W, h: H, items };
  };

  /** Đặt ảnh nguồn W x H vào khung fw x fh sao cho đầu nằm đúng chỗ.
      head: {x, crown, chin} theo tỉ lệ ảnh nguồn, rot (độ). free: được phép hở mép (khi nền đã thay).
      Trả về {k, a (radian), qx, qy}: điểm (qx, qy) của nguồn nằm giữa khung, phóng k lần. */
  idp.place = function (W, H, fw, fh, head, size, free) {
    const a = head.rot * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
    let k = (size.chin - size.crown) * fh / Math.max(1, (head.chin - head.crown) * H);
    const ex = (fw * cos + fh * Math.abs(sin)) / 2, ey = (fw * Math.abs(sin) + fh * cos) / 2;
    if (!free) k = Math.max(k, 2 * ex / W, 2 * ey / H);
    const dy = fh / 2 - (size.crown + size.chin) / 2 * fh; // từ giữa đầu tới giữa khung
    let qx = head.x * W + sin * dy / k, qy = (head.crown + head.chin) / 2 * H + cos * dy / k;
    if (free) { qx = clamp(qx, 0, W); qy = clamp(qy, 0, H); } else { qx = clamp(qx, ex / k, W - ex / k); qy = clamp(qy, ey / k, H - ey / k); }
    return { k, a, qx, qy };
  };
  /** Ngược của place: từ vị trí đã kẹp suy ra head. */
  idp.headOf = function (W, H, fh, p, size, rot) {
    const dy = fh / 2 - (size.crown + size.chin) / 2 * fh, half = (size.chin - size.crown) * fh / p.k / 2;
    const x = p.qx - Math.sin(p.a) * dy / p.k, y = p.qy - Math.cos(p.a) * dy / p.k;
    return { x: x / W, crown: (y - half) / H, chin: (y + half) / H, rot };
  };

  /** Đoán đỉnh đầu, cằm, trục giữa từ vùng chủ thể (độ đục 0..255). null nếu không giống người chụp thẳng. */
  idp.findHead = function (alpha, w, h) {
    const L = new Int32Array(h).fill(-1), N = new Int32Array(h);
    let crown = -1;
    for (let y = 0; y < h; y++) { // đoạn liền dài nhất mỗi hàng
      let run = 0, best = 0, end = 0;
      for (let x = 0; x < w; x++) { if (alpha[y * w + x] > 127) { if (++run > best) { best = run; end = x; } } else run = 0; }
      N[y] = best; L[y] = end - best + 1;
      if (crown < 0 && best > w * 0.03) crown = y;
    }
    if (crown < 0 || crown > h * 0.75) return null;
    let wide = 0, neck = -1, low = Infinity;
    for (let y = crown; y < h; y++) {
      if (neck < 0 && N[y] >= wide) { wide = N[y]; continue; }
      if (y - crown > wide * 0.7 && N[y] < wide * 0.88 && N[y] < low) { low = N[y]; neck = y; } // hẹp nhất dưới mặt là cổ
      if (neck > 0 && N[y] > wide * 1.05) break; // đã tới vai
    }
    let chin = neck > 0 ? crown + (neck - crown) * 0.95 : 0;
    if (neck < 0) { // tóc dài che cổ: tính theo bề ngang đầu, lấy ở vùng ngay dưới đỉnh
      const probe = Math.min(h - 1, crown + Math.round(h * 0.12));
      chin = crown + Math.max(N[probe], w * 0.12) * 1.3;
    }
    if (chin > h) return null;
    let sx = 0, n = 0;
    for (let y = crown; y < chin; y++) { sx += (L[y] + N[y] / 2) * N[y]; n += N[y]; }
    return { x: sx / n / w, crown: crown / h, chin: chin / h };
  };

  /** Thay nền: rgba (sửa tại chỗ), alpha 0..255 của chủ thể, bg: rgba nền cũ đã ước lượng, color [r, g, b], cut -1..1 (dương: cắt sát hơn).
      Viền tóc còn lẫn nền cũ nên trừ phần nền cũ ra rồi cộng nền mới vào. */
  idp.recolor = function (rgba, alpha, bg, color, cut) {
    const s = cut * 0.4;
    for (let i = 0, n = alpha.length; i < n; i++) {
      const a = clamp(s >= 0 ? (alpha[i] / 255 - s) / (1 - s) : alpha[i] / 255 / (1 + s), 0, 1);
      if (a >= 1) continue;
      const t = clamp(a / 0.3, 0, 1), m = t * t * (3 - 2 * t);
      for (let c = 0; c < 3; c++) {
        const o = i * 4 + c, v = clamp(rgba[o] + (1 - a) * (color[c] - bg[o]), 0, 255);
        rgba[o] = color[c] + (v - color[c]) * m;
      }
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
  if (typeof window === 'undefined') return;

  /* ---------- Giao diện ---------- */
  FL.initIdPhoto = function (app) {
    const { $, el, state, status, makeCanvas, ui } = app;
    const { sliderRow, colorRow, button, seg, pair, hint, controls } = ui;
    const D = state.idp = { page: 'size', size: '3x4', bg: 'keep', color: '#1694ff', cut: 0, light: 0, warm: 0, paper: '10x15', mix: 'one', marks: 'line', dpi: '300', out: 'sheet' };
    const BG = { white: '#ffffff', blue: '#1694ff' };
    const heads = new Map(); // ảnh -> {x, crown, chin, rot}
    const subjects = new Map(); // ảnh -> vùng chủ thể (theo ảnh gốc), null nếu không tìm thấy
    let src = null;  // {img, key, plain, toned, tone, alpha, back} của ảnh đang chọn, cỡ xem trước
    const merged = new Map(), failed = new Set(); // vùng đã gộp nét cọ; ảnh không tìm thấy người
    let drag = null, live = 0, token = 0, job = null; // job: {img, p} lượt nhận diện đang chạy

    const cur = () => app.current();
    const size = () => idp.sizeById(D.size);
    const paper = () => idp.PAPERS[D.paper];
    const bgColor = () => (D.bg === 'keep' ? null : BG[D.bg] || D.color);
    const layout = () => (D.mix === 'mix' ? idp.mixed(paper()) : idp.sheet(paper(), size()));
    const headFor = (img) => {
      const h = heads.get(img), geo = JSON.stringify(img.geo);
      if (h && h.geo === geo) return h;
      if (h) status('Bố cục ảnh đã đổi, hãy căn lại mặt.', true);
      return setHead(img, { x: 0.5, crown: 0.12, chin: 0.52, rot: 0 });
    };
    /** Vị trí đầu tính theo ảnh đã xoay, cắt, nên nhớ kèm bố cục lúc căn. */
    function setHead(img, h) { const v = { ...h, geo: JSON.stringify(img.geo) }; heads.set(img, v); return v; }
    const toneKey = () => `${D.light}|${D.warm}`;

    /** Vùng người: vùng nhận diện ở tab Cọ hoặc ở đây, cộng các nét Thêm, Bớt user đã tô. Chỉ có nét cọ thì chưa đủ. */
    function maskOf(img) {
      if (img.subject) return app.selectionOf(img);
      const s = subjects.get(img), strokes = img.strokes.filter((x) => x.tool === 'blur');
      if (!s || !strokes.length) return s || null;
      const key = `${img.eraseVer}|${strokes.length}`, old = merged.get(img);
      if (old && old.key === key && old.s === s) return old.mask;
      const mask = FL.composeSelection(img.gw, img.gh, s, strokes);
      merged.set(img, { key, s, mask });
      return mask;
    }

    /** Dựng ảnh nguồn (chỉ xoay, lật, cắt; không màu film) ở cạnh dài maxSide. */
    async function sourceFor(img, maxSide) {
      const { content, alpha } = await app.renderPlain(img, maxSide, maskOf(img));
      const s = { img, plain: content, alpha, back: null, tone: '', toned: content };
      if (alpha) s.back = s.plainBack = backOf(content, alpha);
      return s;
    }
    function toned(s) {
      if (!D.light && !D.warm) { s.back = s.plainBack; s.tone = ''; return s.plain; }
      if (s.tone !== toneKey()) { s.toned = app.tone(s.plain, { exposure: D.light, temp: D.warm }); s.tone = toneKey(); if (s.alpha) s.back = backOf(s.toned, s.alpha); }
      return s.toned;
    }
    /** Nền cũ nếu không có người: thu nhỏ, bỏ vùng chủ thể rồi lấp từ xung quanh. */
    function backOf(photo, alpha) {
      const k = 96 / Math.max(photo.width, photo.height), w = Math.max(2, Math.round(photo.width * k)), h = Math.max(2, Math.round(photo.height * k));
      const shrink = (c) => { // thu theo từng nửa để không bỏ sót điểm
        let from = c;
        while (from.width > w * 2) { const n = makeCanvas(Math.max(w, from.width >> 1), Math.max(h, from.height >> 1)); n.getContext('2d').drawImage(from, 0, 0, n.width, n.height); from = n; }
        const o = makeCanvas(w, h), x = o.getContext('2d', { willReadFrequently: true });
        x.drawImage(from, 0, 0, w, h);
        return [o, x];
      };
      const [out, x] = shrink(photo), id = x.getImageData(0, 0, w, h), a = shrink(alpha)[1].getImageData(0, 0, w, h).data, m = new Float32Array(w * h);
      for (let i = 0; i < m.length; i++) m[i] = a[i * 4 + 3] / 255;
      const wide = FL.boxMean(m, w, h, 1), hole = new Uint8Array(w * h);
      for (let i = 0; i < m.length; i++) hole[i] = wide[i] > 0.03 ? 1 : 0;
      FL.inpaint(id.data, w, h, hole);
      x.putImageData(id, 0, 0);
      return out;
    }

    /** Một ảnh thẻ hoàn chỉnh, W x H điểm ảnh. */
    function photo(s, sz, W, H) {
      const pic = toned(s), color = s.alpha ? bgColor() : null;
      const p = idp.place(pic.width, pic.height, W, H, headFor(s.img), sz, !!color);
      const put = (img, fill) => {
        const c = makeCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true });
        if (fill) { x.fillStyle = fill; x.fillRect(0, 0, W, H); }
        x.imageSmoothingQuality = 'high';
        x.translate(W / 2, H / 2);
        x.rotate(p.a);
        x.scale(p.k, p.k);
        x.drawImage(img, -p.qx, -p.qy, pic.width, pic.height);
        return [c, x];
      };
      const [out, x] = put(pic, color || '#ffffff');
      if (color) {
        const id = x.getImageData(0, 0, W, H), a = put(s.alpha)[1].getImageData(0, 0, W, H).data, b = put(s.back, color)[1].getImageData(0, 0, W, H).data;
        const alpha = new Uint8Array(W * H);
        for (let i = 0; i < alpha.length; i++) alpha[i] = a[i * 4 + 3];
        idp.recolor(id.data, alpha, b, [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)), D.cut / 100);
        x.setTransform(1, 0, 0, 1, 0, 0);
        x.putImageData(id, 0, 0);
      }
      return out;
    }

    /** Tờ in: nền trắng, các ảnh, dấu cắt nằm ngoài ảnh. s = điểm ảnh mỗi mm. */
    function sheet(from, s) {
      const L = layout(), c = makeCanvas(Math.round(L.w * s), Math.round(L.h * s)), x = c.getContext('2d'), done = new Map();
      x.fillStyle = '#ffffff';
      x.fillRect(0, 0, c.width, c.height);
      for (const it of L.items) {
        const X = Math.round(it.x * s), Y = Math.round(it.y * s), W = Math.round(it.size.w * s), H = Math.round(it.size.h * s);
        if (!done.has(it.size.id)) done.set(it.size.id, photo(from, it.size, W, H));
        const t = Math.max(1, Math.round(0.12 * s)), g = Math.round(idp.GAP / 2 * s);
        if (D.marks === 'line') { x.fillStyle = '#b4b4b4'; x.fillRect(X - t, Y - t, W + 2 * t, H + 2 * t); }
        if (D.marks === 'tick') {
          x.fillStyle = '#7d7d7d';
          for (const ex of [X - t, X + W]) for (const ey of [Y - g, Y + H]) x.fillRect(ex, ey, t, g);
          for (const ey of [Y - t, Y + H]) for (const ex of [X - g, X + W]) x.fillRect(ex, ey, g, t);
        }
        x.drawImage(done.get(it.size.id), X, Y);
      }
      return c;
    }

    /* Khung căn mặt: đường đỉnh đầu, cằm, mắt, trục giữa và hình bầu dục. */
    function guides(x, W, H, sz) {
      const y0 = sz.crown * H, y1 = sz.chin * H, m = (y0 + y1) / 2, r = (y1 - y0) / 2, u = Math.max(1, H / 420);
      const stroke = (draw) => { for (const [c, w] of [['rgba(0,0,0,.45)', 3 * u], ['#ffffff', 1.3 * u]]) { x.strokeStyle = c; x.lineWidth = w; x.beginPath(); draw(); x.stroke(); } };
      x.save();
      stroke(() => x.ellipse(W / 2, m, r * 0.74, r, 0, 0, 7));
      x.setLineDash([6 * u, 5 * u]);
      for (const y of [y0, y1, y0 + (y1 - y0) * 0.5]) stroke(() => { x.moveTo(0, y); x.lineTo(W, y); });
      stroke(() => { x.moveTo(W / 2, 0); x.lineTo(W / 2, H); });
      x.setLineDash([]);
      x.font = `600 ${12 * u}px ${FL.FONTS.sans}`;
      x.textBaseline = 'bottom';
      for (const [t, y] of [['Đỉnh đầu', y0], ['Mắt', y0 + (y1 - y0) * 0.5], ['Cằm', y1]]) {
        x.lineWidth = 3 * u; x.strokeStyle = 'rgba(0,0,0,.6)'; x.strokeText(t, 5 * u, y - 2 * u);
        x.fillStyle = '#ffffff'; x.fillText(t, 5 * u, y - 2 * u);
      }
      x.restore();
    }

    async function draw() {
      const img = cur(), view = $('idView');
      if (state.tab !== 'idphoto' || state.busy) return;
      const mine = ++token;
      if (!img) { view.width = view.height = 1; src = null; app.layoutView(); return; }
      try {
        const key = [app.plainKey(img), !!maskOf(img)].join('|');
        if (!src || src.img !== img || src.key !== key) {
          const s = await sourceFor(img, 1400);
          if (mine !== token || state.tab !== 'idphoto') return;
          s.key = key;
          src = s;
        }
        paint();
      } catch (e) { status(`Không dựng được ảnh thẻ: ${e.message}`, true); }
    }
    function paint() {
      if (!src) return;
      const view = $('idView'), sz = size();
      let out;
      if (D.page === 'sheet' && D.out === 'sheet') out = sheet(src, 1500 / Math.max(paper().w, paper().h));
      else { const H = drag ? 640 : 900; out = photo(src, sz, Math.round(H * sz.w / sz.h), H); }
      view.width = out.width; view.height = out.height;
      const x = view.getContext('2d');
      x.drawImage(out, 0, 0);
      if (D.page === 'size') guides(x, out.width, out.height, sz);
      app.layoutView();
    }
    /** Vẽ lại ở khung hình kế tiếp. */
    function redraw() { if (!live) live = requestAnimationFrame(() => { live = 0; draw(); }); }
    const changed = () => { app.syncAll(); redraw(); };

    /* ---------- Nhận diện ---------- */
    /** Tìm người trong ảnh. Trả về true nếu có vùng để dùng. Đang chạy cho ảnh đó thì chờ chung kết quả. */
    async function detect(img) {
      if (!img) return false;
      while (job && job.img !== img) await job.p;
      if (maskOf(img)) return true;
      if (!job) job = { img, p: find(img).finally(() => { job = null; app.syncAll(); }) };
      app.syncAll();
      return job.p;
    }
    async function find(img) {
      if (!FL.detect.available()) { status('Hãy mở app bằng Mo_Film_Lab.bat để tự căn mặt và đổi nền.', true); return false; }
      status('Đang tìm người trong ảnh… Lần đầu trên web phải tải khoảng 59 MB.', false, true);
      try {
        const found = await FL.detect.run(await app.original(img));
        if (!found) {
          failed.add(img);
          status('Không thấy người rõ ràng trong ảnh này. Hãy tự kéo ảnh cho khớp khung.', true);
          return false;
        }
        subjects.set(img, found);
        status('Đã tìm thấy người trong ảnh.');
        return true;
      } catch (e) {
        status(`Không nhận diện được: ${e.message}`, true);
        return false;
      }
    }
    async function autoHead() {
      const img = cur();
      if (!await detect(img) || img !== cur()) return;
      const { alpha } = await app.renderPlain(img, 700, maskOf(img));
      const d = alpha.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, alpha.width, alpha.height).data, a = new Uint8Array(alpha.width * alpha.height);
      for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
      const h = idp.findHead(a, alpha.width, alpha.height);
      if (!h) { status('Không đoán được vị trí mặt. Hãy tự kéo ảnh cho khớp khung.', true); return; }
      setHead(img, { ...h, rot: headFor(img).rot });
      status('Đã căn thử. Kéo và phóng ảnh để mắt, cằm khớp các đường.');
      changed();
    }
    async function setBg(v) {
      const img = cur();
      D.bg = v;
      changed();
      if (v !== 'keep' && !await detect(img) && D.bg === v && img === cur()) D.bg = 'keep';
      changed();
    }
    /** Nền đã chọn dùng cho mọi ảnh: sang ảnh mới thì tìm người luôn. */
    function follow() {
      const img = cur();
      if (state.tab === 'idphoto' && img && D.bg !== 'keep' && !maskOf(img) && !failed.has(img)) detect(img).then(changed);
    }

    /* ---------- Kéo, phóng, xoay ---------- */
    const frameH = () => $('idView').height;
    /** Kẹp lại sau khi chỉnh để thanh trượt và ảnh luôn khớp nhau. */
    function settle(h) {
      const sz = size(), H = 900, W = H * sz.w / sz.h, P = src.plain, free = !!(src.alpha && bgColor());
      return setHead(src.img, idp.headOf(P.width, P.height, H, idp.place(P.width, P.height, W, H, h, sz, free), sz, h.rot));
    }
    function zoomHead(k) {
      const h = headFor(src.img), m = (h.crown + h.chin) / 2, half = clamp((h.chin - h.crown) / 2 / k, 0.02, 1.5);
      settle({ ...h, crown: m - half, chin: m + half });
    }
    const editable = () => !!src && state.tab === 'idphoto' && !(D.page === 'sheet' && D.out === 'sheet');
    function pointerDown(e) {
      if (!editable()) return false;
      drag = { x: e.clientX, y: e.clientY, h: settle(headFor(src.img)) }; // bắt đầu từ đúng vị trí đang thấy
      return true;
    }
    function pointerMove(e) {
      if (!drag) return;
      const sz = size(), P = src.plain, r = $('idView').getBoundingClientRect(), a = drag.h.rot * Math.PI / 180;
      const k = (sz.chin - sz.crown) * r.height / ((drag.h.chin - drag.h.crown) * P.height); // điểm màn hình mỗi điểm ảnh nguồn
      const dx = (e.clientX - drag.x) / k, dy = (e.clientY - drag.y) / k, ox = dx * Math.cos(a) + dy * Math.sin(a), oy = dy * Math.cos(a) - dx * Math.sin(a);
      settle({ ...drag.h, x: drag.h.x - ox / P.width, crown: drag.h.crown - oy / P.height, chin: drag.h.chin - oy / P.height });
      redraw();
    }
    function pointerUp() { drag = null; app.syncAll(); redraw(); }
    function scale(k) { if (!editable()) return false; zoomHead(k); redraw(); return true; }
    function key(e) {
      const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!move || !editable() || (e.target && /INPUT|BUTTON|SUMMARY/.test(e.target.tagName))) return false;
      const h = headFor(src.img), n = (e.shiftKey ? 0.05 : 0.01) * (h.chin - h.crown);
      settle({ ...h, x: h.x - move[0] * n * src.plain.height / src.plain.width, crown: h.crown - move[1] * n, chin: h.chin - move[1] * n });
      changed();
      return true;
    }

    /* ---------- Bảng điều khiển ---------- */
    const has = () => (cur() ? D : null);
    function buildSize() {
      const btns = idp.SIZES.map((s) => {
        const b = el('button', { class: 'basicBtn', onclick: () => { D.size = s.id; app.resetView(); changed(); } }, [
          el('div', { class: 'mini', style: `aspect-ratio:${s.w}/${s.h}` }, [el('i', { style: 'inset:0' }), el('i', { class: 'head' })]), el('b', { text: s.name }), el('span', { text: s.use })]);
        controls.push({ sync: () => b.setAttribute('aria-pressed', D.size === s.id ? 'true' : 'false') });
        return b;
      });
      const auto = button('Tự căn mặt', autoHead, 'primary');
      controls.push({ sync: () => { auto.disabled = !cur() || !!job; auto.textContent = job ? 'Đang tìm…' : 'Tự căn mặt'; } });
      const zoom = sliderRow('Cỡ mặt', [20, 400], () => 100, () => Math.round(40 / (headFor(cur()).chin - headFor(cur()).crown)), (d, v) => { if (src) zoomHead(v / (40 / (headFor(src.img).chin - headFor(src.img).crown))); }, { target: has, after: changed });
      const turn = sliderRow('Xoay', [-20, 20], () => 0, () => headFor(cur()).rot, (d, v) => { setHead(cur(), { ...headFor(cur()), rot: v }); }, { target: has, after: changed });
      return [el('div', { class: 'basics ids' }, btns), el('div', { class: 'btnRow' }, [auto]), pair(zoom, turn),
        pair(sliderRow('Sáng', [-50, 50], () => 0, (d) => d.light, (d, v) => { d.light = v; }, { target: has, after: changed }),
          sliderRow('Ấm, lạnh', [-50, 50], () => 0, (d) => d.warm, (d, v) => { d.warm = v; }, { target: has, after: changed })),
        el('p', { class: 'hint lead', text: 'Kéo và chụm ảnh để đỉnh đầu, mắt, cằm khớp các đường.' }),
        hint('Các đường là gợi ý, nơi nhận hồ sơ có thể yêu cầu khác. Ảnh hộ chiếu: chụp trong 6 tháng, nhìn thẳng, rõ hai tai, không đeo kính, nền trắng. Tab này không dùng filter, hạt hay make up.')];
    }
    function buildBg() {
      const other = colorRow('Màu nền', (d) => d.color, (d, v) => { d.color = v; }, { target: has, after: changed });
      const cut = sliderRow('Sát viền', [-100, 100], () => 0, (d) => d.cut, (d, v) => { d.cut = v; }, { target: has, after: changed });
      controls.push({ sync: () => { other.style.display = D.bg === 'other' ? '' : 'none'; cut.style.display = D.bg === 'keep' ? 'none' : ''; } });
      return [seg('Nền ảnh', { keep: 'Giữ nguyên', white: 'Trắng', blue: 'Xanh', other: 'Màu khác' }, () => D.bg, setBg), cut, other,
        el('p', { class: 'hint lead', text: 'Hộ chiếu cần nền trắng. Ảnh 3 × 4 nền trắng hay xanh tuỳ nơi nhận.' }),
        hint('Nền gốc càng trơn và khác màu tóc thì viền càng đẹp; tốt nhất vẫn là chụp trước tường trắng. Viền còn sai: sang tab Cọ, mục Mờ nền, tự nhận diện rồi tô Thêm hoặc Bớt; ảnh thẻ sẽ dùng vùng đó.')];
    }
    function buildSheet() {
      const info = el('p', { class: 'hint lead' });
      const opt = (label, key, options) => seg(label, options, () => D[key], (v) => { D[key] = v; app.resetView(); changed(); });
      const row = (label, node) => el('div', { class: 'ratio' }, [el('span', { text: label }), node]);
      const rows = [row('Giấy', opt('Khổ giấy', 'paper', Object.fromEntries(Object.entries(idp.PAPERS).map(([k, v]) => [k, v.name])))),
        row('Ảnh', opt('Ảnh trên tờ', 'mix', { one: 'Một cỡ', mix: '4 × 6 và 3 × 4' })),
        row('Cắt', opt('Dấu cắt', 'marks', { line: 'Viền mảnh', tick: 'Vạch góc', none: 'Không' }))];
      const print = button('In ngay', printNow);
      controls.push({ sync: () => {
        const n = {}, one = D.out === 'single';
        for (const it of layout().items) n[it.size.name] = (n[it.size.name] || 0) + 1;
        const list = Object.entries(n).map(([k, v]) => `${v} ảnh ${k}`).join(', ');
        info.textContent = one ? `Một ảnh ${size().name}, ${idp.px(size().w, +D.dpi)} × ${idp.px(size().h, +D.dpi)} điểm ảnh, để nộp trực tuyến.`
          : `${list}. In khổ ${paper().name}, tỉ lệ 100%, tắt "vừa trang" và "tràn viền".`;
        rows.forEach((r) => { r.style.display = one ? 'none' : ''; });
        print.style.display = one || matchMedia('(pointer: coarse)').matches ? 'none' : '';
        print.disabled = !cur() || state.busy;
      } });
      return [opt('Xuất gì', 'out', { sheet: 'Tờ in', single: 'Một ảnh' }), ...rows,
        row('Độ nét', opt('Độ nét', 'dpi', { 300: '300 dpi', 600: '600 dpi' })), info, el('div', { class: 'btnRow' }, [print]),
        hint('Khổ 10 × 15 cm của tiệm ảnh là giấy 4 × 6 inch, khác ảnh thẻ 4 × 6 cm. Gửi file cho tiệm qua Zalo nên chọn gửi dạng tệp để không bị thu nhỏ. In xong đo thử một ảnh trước khi cắt.')];
    }
    function build() {
      const panel = $('panel-idphoto');
      const reset = button('Làm lại', () => { heads.delete(cur()); subjects.delete(cur()); failed.delete(cur()); Object.assign(D, { bg: 'keep', cut: 0, light: 0, warm: 0 }); app.resetView(); changed(); }, 'small');
      controls.push({ sync: () => { reset.disabled = !cur(); } });
      panel.append(el('div', { class: 'panelHead' }, [el('h2', { text: 'Ảnh thẻ' }), reset]),
        seg('Phần', { size: 'Cỡ, căn mặt', bg: 'Nền', sheet: 'Tờ in' }, () => D.page, (v) => { D.page = v; app.resetView(); redraw(); }, 'modes'));
      for (const [id, nodes] of [['size', buildSize()], ['bg', buildBg()], ['sheet', buildSheet()]]) {
        const box = el('div', { class: 'mode' }, nodes);
        controls.push({ sync: () => { box.style.display = D.page === id ? '' : 'none'; } });
        panel.append(box);
      }
    }

    /* ---------- Xuất ---------- */
    const asBlob = (c, mime, q) => new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('không tạo được file'))), mime, q));
    /** Dựng file hoàn chỉnh, có ghi DPI. */
    async function render() {
      const img = cur(), one = D.out === 'single';
      let dpi = +D.dpi;
      const P = paper(), most = app.maxSize();
      while (!one && dpi > 150 && Math.max(idp.px(P.w, dpi), idp.px(P.h, dpi)) > most) dpi -= 50; // máy yếu không dựng nổi tờ lớn
      if (bgColor() && !await detect(img)) throw new Error('chưa tách được người khỏi nền ở ảnh này. Hãy chọn nền "Giữ nguyên"');
      const from = await sourceFor(img, 4096);
      const out = one ? photo(from, size(), idp.px(size().w, dpi), idp.px(size().h, dpi)) : sheet(from, dpi / 25.4);
      const dpiOf = (z) => 1000 / idp.place(from.plain.width, from.plain.height, 1000 * z.w / z.h, 1000, headFor(img), z, !!(from.alpha && bgColor())).k / (z.h / 25.4);
      const real = Math.round(Math.min(...(one ? [size()] : layout().items.map((it) => it.size)).map(dpiOf))); // số điểm thật của ảnh gốc trên mỗi inch in ra
      const f = app.exportFormat(), png = f.ext === 'png', mime = png ? 'image/png' : 'image/jpeg'; // WebP không ghi được cỡ in
      const bytes = FL.setDpi(new Uint8Array(await (await asBlob(out, mime, Math.max(0.95, f.quality))).arrayBuffer()), dpi);
      const what = !one && D.mix === 'mix' ? '4x6_va_3x4cm' : `${D.size === '51x51' ? '2x2inch' : D.size === '35x45' ? '3.5x4.5cm' : D.size + 'cm'}`;
      return { blob: new Blob([bytes], { type: mime }), name: `anh_the_${what}${one ? '' : `_giay_${D.paper}`}_${dpi}dpi.${png ? 'png' : 'jpg'}`, dpi, real, w: out.width, h: out.height };
    }
    async function exportNow() {
      if (state.busy || !cur()) return;
      app.setBusy(true);
      status('Đang dựng ảnh thẻ…', false, true);
      try {
        const f = await render();
        app.deliver([f]);
        const low = f.real < 250 ? ` Ảnh gốc chỉ đủ khoảng ${f.real} dpi nên có thể hơi mờ.` : '';
        status(`Đã xuất ${f.w}×${f.h}, ${f.dpi} dpi.${low}`, !!low);
      } catch (e) { status(`Không xuất được: ${e.message}`, true); } finally { app.setBusy(false); }
    }
    /** In thẳng từ trình duyệt với đúng khổ giấy tính bằng mm. */
    async function printNow() {
      if (state.busy || !cur()) return;
      app.setBusy(true);
      try {
        const f = await render(), L = layout(), url = URL.createObjectURL(f.blob), frame = el('iframe', { class: 'printer', title: 'Tờ in' });
        document.body.append(frame);
        const d = frame.contentDocument, css = d.createElement('style'), pic = d.createElement('img');
        css.textContent = `@page { size: ${L.w}mm ${L.h}mm; margin: 0 } html, body { margin: 0 } img { display: block; width: ${L.w}mm; height: ${L.h}mm }`;
        d.head.append(css);
        pic.src = url;
        d.body.append(pic);
        await pic.decode();
        frame.contentWindow.addEventListener('afterprint', () => setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 500));
        frame.contentWindow.print();
      } catch (e) { status(`Không mở được hộp in: ${e.message}. Hãy xuất file rồi in.`, true); } finally { app.setBusy(false); }
    }

    return { build, draw: redraw, enter: () => { src = null; changed(); follow(); }, ready: () => !!cur(), export: exportNow, scale, key, pointerDown, pointerMove, pointerUp, placeBox() {},
      pointerCancel: () => { if (drag) { heads.set(src.img, drag.h); drag = null; redraw(); } },
      wheel: (e, k) => scale(k) && (app.syncAll(), true),
      changed: () => { app.syncAll(); redraw(); follow(); }, forget: (img) => { for (const m of [heads, subjects, merged, failed]) m.delete(img); if (src && src.img === img) src = null; } };
  };
})(typeof window !== 'undefined' ? window : globalThis);
