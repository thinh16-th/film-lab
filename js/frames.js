/* Film Lab — khung kiểu film (viền trắng, ảnh lấy liền, cuộn phim, khung chiếu) và dấu ngày.
   Kích thước tính theo mm của vật thật; hoạ tiết tự vẽ. FL.frames.layout là hàm thuần. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});
  const frames = FL.frames = {};
  // Safari trước bản 16 chưa có roundRect: dùng góc vuông
  const Ctx = root.CanvasRenderingContext2D;
  if (Ctx && !Ctx.prototype.roundRect) Ctx.prototype.roundRect = function (x, y, w, h) { this.rect(x, y, w, h); };

  /* card: cỡ tấm ảnh, img: ô ảnh [x, y, w, h], tính bằng mm.
     Cỡ tấm và cỡ ô theo số liệu của hãng; vị trí ô theo chiều dọc hãng không công bố nên là số đo gần đúng (lệch khoảng 1 mm). */
  frames.STYLES = {
    white: { name: 'Viền trắng', note: 'Ảnh lab kiểu cũ, giữ trọn ảnh', pad: 5 },
    caption: { name: 'Viền chú thích', note: 'Đáy dày, ghi máy và thông số chụp', pad: 4, text: 'Tên máy hoặc lời ghi' },
    mini: { name: 'Lấy liền Mini', note: 'Tấm 54 × 86 mm', card: [54, 86], img: [4, 8, 46, 62], text: 'Viết lên viền' },
    square: { name: 'Lấy liền Vuông', note: 'Tấm 72 × 86 mm', card: [72, 86], img: [5, 8, 62, 62], text: 'Viết lên viền' },
    wide: { name: 'Lấy liền Rộng', note: 'Tấm 108 × 86 mm', card: [108, 86], img: [4.5, 8, 99, 62], text: 'Viết lên viền' },
    classic: { name: 'Lấy liền Cổ điển', note: 'Tấm 88 × 107 mm, đáy dày', card: [88.5, 107.5], img: [4.8, 5.5, 78.9, 76.8], text: 'Viết lên viền' },
    film: { name: 'Phim 35mm', note: 'Có lỗ phim, giữ trọn ảnh', pad: 5 },
    film120: { name: 'Phim 120', note: 'Viền phim đen, giữ trọn ảnh', pad: 5 },
    slide: { name: 'Slide', note: 'Bìa 50 × 50 mm', card: [50, 50], img: [7.5, 13.5, 35, 23], radius: 1, corner: 2, text: 'Viết lên bìa' },
  };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /** Tính khung cho ảnh cw x ch. o: {pad (0..30), fit: 'cover'|'contain', shift (-100..100), maxSize}.
      Trả về {W, H, s (điểm ảnh mỗi mm), turned, card: [w, h], win: [x, y, w, h] theo mm,
      crop: phần ảnh được lấy (điểm ảnh gốc), rect: chỗ đặt ảnh trên khung (điểm ảnh khung), box: cả ô ảnh}.
      Tấm có chiều nhất định mà ảnh ngược chiều thì xoay cả tấm, phần đáy dày sang phải. */
  frames.layout = function (id, cw, ch, o) {
    const S = frames.STYLES[id];
    if (!S) return null;
    const a = cw / ch, long = Math.max(a, 1 / a), short = Math.min(cw, ch);
    let card, win, turned = false, s, crop = { x: 0, y: 0, w: cw, h: ch };
    if (S.card) {
      card = S.card; win = S.img;
      turned = Math.abs(win[2] / win[3] - 1) > 0.1 && (win[2] / win[3] - 1) * (a - 1) < 0; // ô gần vuông thì không cần xoay
      const ww = turned ? win[3] : win[2], wh = turned ? win[2] : win[3], wa = ww / wh;
      if (o.fit === 'contain') s = Math.max(cw / ww, ch / wh);
      else {
        if (a > wa) crop.w = ch * wa; else crop.h = cw / wa;
        const t = clamp((o.shift || 0) / 200 + 0.5, 0, 1);
        crop.x = (cw - crop.w) * t; crop.y = (ch - crop.h) * t;
        s = crop.w / ww;
      }
    } else if (id === 'film' || id === 'film120') {
      const f = id === 'film', near = f ? 24 : 56, edge = f ? 35 : 61, end = f ? 1 : 3, m = o.pad / 100 * edge * 1.5;
      const len = near * long;
      turned = a < 1;
      card = [len + 2 * end + 2 * m, edge + 2 * m];
      win = [m + end, m + (edge - near) / 2, len, near];
      s = short / near;
    } else {
      const m = o.pad / 100 * 100, foot = id === 'caption' ? Math.max(m, 14) : m; // cạnh ngắn của ảnh = 100
      s = short / 100;
      card = [cw / s + 2 * m, ch / s + m + foot];
      win = [m, m, cw / s, ch / s];
    }
    const outW = turned ? card[1] : card[0], outH = turned ? card[0] : card[1];
    s = Math.min(s, (o.maxSize || 16384) / Math.max(outW, outH));
    const box = turned ? { x: win[1] * s, y: (card[0] - win[0] - win[2]) * s, w: win[3] * s, h: win[2] * s }
      : { x: win[0] * s, y: win[1] * s, w: win[2] * s, h: win[3] * s };
    const k = Math.min(box.w / crop.w, box.h / crop.h), w = crop.w * k, h = crop.h * k;
    return { W: Math.max(1, Math.round(outW * s)), H: Math.max(1, Math.round(outH * s)), s, turned, card, win, crop, box,
      rect: { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h } };
  };

  /** Tâm các lỗ phim 35mm dọc theo dải dài len mm, bước 4,75 mm, cân giữa. */
  frames.holes = function (len) {
    const n = Math.max(1, Math.floor(len / 4.75 + 1e-6));
    return Array.from({ length: n }, (_, i) => len / 2 + (i - (n - 1) / 2) * 4.75);
  };

  const FONT = { hand: '"Patrick Hand", cursive', edge: 'Oswald, sans-serif', sans: '"Be Vietnam Pro", system-ui, sans-serif' };
  /** Các phông khung cần, để nạp trước khi vẽ. */
  frames.fonts = (id) => (id === 'film' || id === 'film120' ? [`600 20px ${FONT.edge}`] : id === 'caption' ? [`600 20px ${FONT.sans}`, `400 20px ${FONT.sans}`] : id === 'white' ? [] : [`400 20px ${FONT.hand}`]);

  /** Vẽ khung và ảnh. photo: canvas nội dung. meta: {paper, text, lines: [dòng 1, dòng 2], label, n, mono}. */
  frames.draw = function (ctx, photo, L, id, meta) {
    const S = frames.STYLES[id], [cw, ch] = L.card, [wx, wy, ww, wh] = L.win;
    const dark = FL.isDark(meta.paper), ink = dark ? '#f1ede4' : '#2b2926';
    const mm = () => { if (L.turned) ctx.setTransform(0, -L.s, L.s, 0, 0, cw * L.s); else ctx.setTransform(L.s, 0, 0, L.s, 0, 0); };
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = meta.paper;
    ctx.fillRect(0, 0, L.W, L.H);
    mm();
    if (id === 'film' || id === 'film120') {
      const f = id === 'film', end = f ? 1 : 3, edge = f ? 35 : 61, x0 = wx - end, y0 = (ch - edge) / 2, len = ww + 2 * end;
      ctx.fillStyle = '#100e0d';
      ctx.fillRect(x0, y0, len, edge);
      if (f) {
        ctx.fillStyle = meta.paper;
        for (const c of frames.holes(len)) for (const y of [2, 30.2]) { ctx.beginPath(); ctx.roundRect(x0 + c - 0.99, y0 + y, 1.98, 2.8, 0.5); ctx.fill(); }
      }
      // chữ mép phim: tên film ở trên; số khung và số phụ ở dưới, cách nhau nửa khung
      ctx.fillStyle = meta.mono ? '#cfccc4' : '#f0a23a';
      ctx.globalAlpha = 0.88;
      ctx.textBaseline = 'middle';
      const size = f ? 1.75 : 1.9, top = y0 + (f ? 1.02 : 1.3), low = y0 + edge - (f ? 0.98 : 1.25);
      text(ctx, meta.label, x0 + len * 0.08, top, size, FONT.edge, 600, 'left', len * 0.7);
      for (const [t, at] of [[`${meta.n}`, 0.25], [`${meta.n}A`, 0.75]]) {
        text(ctx, t, x0 + len * at, low, size, FONT.edge, 600, 'center', 9);
        ctx.beginPath();
        const x = x0 + len * at + 2.2;
        ctx.moveTo(x, low - size * 0.32); ctx.lineTo(x + size * 0.55, low); ctx.lineTo(x, low + size * 0.32);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const r = (S.radius || (id === 'film120' ? 0.5 : id === 'film' ? 0.3 : 0)) * L.s, R = L.rect, C = L.crop;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(R.x, R.y, R.w, R.h, r);
    ctx.clip();
    ctx.drawImage(photo, C.x, C.y, C.w, C.h, R.x, R.y, R.w, R.h);
    ctx.restore();
    if (S.card) { // mép ô ảnh hơi lõm xuống như giấy thật
      ctx.strokeStyle = dark ? 'rgba(255,255,255,.16)' : 'rgba(0,0,0,.2)';
      ctx.lineWidth = Math.max(1, L.s * 0.12);
      ctx.beginPath();
      ctx.roundRect(L.box.x, L.box.y, L.box.w, L.box.h, r);
      ctx.stroke();
    }
    mm();
    ctx.fillStyle = ink;
    ctx.textBaseline = 'middle';
    const y = wy + wh, foot = ch - y;
    if (id === 'caption') {
      const [a, b] = meta.lines;
      if (a) text(ctx, a, cw / 2, y + foot * (b ? 0.38 : 0.5), 3.4, FONT.sans, 600, 'center', ww);
      ctx.globalAlpha = 0.68;
      if (b) text(ctx, b, cw / 2, y + foot * (a ? 0.67 : 0.5), 2.5, FONT.sans, 400, 'center', ww);
    } else if (S.card && meta.text) text(ctx, meta.text, cw / 2, y + foot * 0.52, foot * 0.32, FONT.hand, 400, 'center', ww);
    ctx.restore();
  };
  /** Viết một dòng, tự thu nhỏ cho vừa bề rộng max. Vẽ ở cỡ lớn rồi thu lại vì cỡ chữ dưới 1 đơn vị bị trình duyệt làm tròn. */
  function text(ctx, s, x, y, size, family, weight, align, max) {
    if (!s) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size / 100, size / 100);
    ctx.font = `${weight} 100px ${family}`;
    ctx.textAlign = align;
    const w = ctx.measureText(s).width, k = Math.min(1, max / size * 100 / (w || 1));
    ctx.scale(k, k);
    ctx.fillText(s, 0, 0);
    ctx.restore();
  }
  FL.isDark = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return 0.299 * r + 0.587 * g + 0.114 * b < 110; };

  /* ---------- Dấu ngày kiểu lưng máy film ---------- */
  const stamp = FL.stamp = {};
  stamp.FORMATS = { none: 'Không', dmy: 'Ngày tháng năm', ymd: 'Năm tháng ngày', time: 'Ngày và giờ' };
  stamp.COLORS = { orange: '#ff8a2b', red: '#ff4326', green: '#a6f56a', white: '#f6f4ec' };
  const p2 = (n) => String(n).padStart(2, '0');
  /** date: Date. Ví dụ dmy: "27 12 '26". */
  stamp.text = function (fmt, date) {
    const d = p2(date.getDate()), m = p2(date.getMonth() + 1), y = `'${p2(date.getFullYear() % 100)}`;
    return fmt === 'dmy' ? `${d} ${m} ${y}` : fmt === 'ymd' ? `${y} ${m} ${d}` : fmt === 'time' ? `${d} ${m} ${p2(date.getHours())}:${p2(date.getMinutes())}` : '';
  };
  //      a
  //    f   b      bảy vạch của một chữ số, toạ độ trong ô 0.56 x 1
  //      g
  //    e   c
  //      d
  const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
  const W = 0.56, T = 0.115, G = 0.022;
  const horiz = (y) => [[G + T / 2, y], [T + G, y - T / 2], [W - T - G, y - T / 2], [W - G - T / 2, y], [W - T - G, y + T / 2], [T + G, y + T / 2]];
  const vert = (x, a, b) => [[x, a + G], [x + T / 2, a + G + T / 2], [x + T / 2, b - G - T / 2], [x, b - G], [x - T / 2, b - G - T / 2], [x - T / 2, a + G + T / 2]];
  const PART = { a: horiz(T / 2), g: horiz(0.5), d: horiz(1 - T / 2), f: vert(T / 2, T / 2, 0.5), b: vert(W - T / 2, T / 2, 0.5), e: vert(T / 2, 0.5, 1 - T / 2), c: vert(W - T / 2, 0.5, 1 - T / 2) };
  const ADV = { ' ': 0.42, "'": 0.24, ':': 0.3 };
  const advance = (c) => ADV[c] || W + 0.17;
  /** Chuỗi -> {w, polys}: các đa giác trong hệ có chiều cao chữ = 1, đã nghiêng nhẹ. */
  stamp.shape = function (str) {
    const polys = [], lean = (x, y) => [x + (1 - y) * 0.1, y];
    let x = 0;
    for (const c of str) {
      const put = (pts) => polys.push(pts.map(([px, py]) => lean(px + x, py)));
      if (SEG[c]) for (const k of SEG[c]) put(PART[k]);
      else if (c === "'") put([[0.05, 0], [0.05 + T, 0], [0.05 + T * 0.7, 0.24], [0.05, 0.24]]);
      else if (c === ':') for (const y of [0.3, 0.64]) put([[0.07, y], [0.07 + T, y], [0.07 + T, y + T], [0.07, y + T]]);
      x += advance(c);
    }
    return { w: x - 0.17 + 0.1, polys };
  };
  /** Dựng dấu ngày cho ảnh W x H; area: phần ảnh sẽ thấy khi vào khung {x, y, w, h}, mặc định cả ảnh. Trả về {canvas, rect: [x, y, w, h] theo ảnh (gốc trên trái), color}; kênh đỏ là nét chữ, kênh lục là quầng. */
  stamp.make = function (r, date, W0, H0, area) {
    const { x: ax, y: ay, w, h } = area || { x: 0, y: 0, w: W0, h: H0 };
    const str = stamp.text(r.stampFmt, date);
    if (!str) return null;
    const px = Math.max(6, Math.min(w, h) * 0.034), sh = stamp.shape(str), pad = px * 0.8;
    const c = document.createElement('canvas');
    c.width = Math.ceil(sh.w * px + 2 * pad); c.height = Math.ceil(px + 2 * pad);
    const ctx = c.getContext('2d'), path = new Path2D();
    for (const p of sh.polys) { p.forEach(([x, y], i) => path[i ? 'lineTo' : 'moveTo'](pad + x * px, pad + y * px)); path.closePath(); }
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.globalCompositeOperation = 'lighter';
    ctx.save(); // chỉ lấy bóng: vẽ chữ ở ngoài khung, bóng đổ vào trong
    ctx.shadowColor = '#0f0';
    ctx.shadowOffsetX = c.width * 2;
    ctx.translate(-c.width * 2, 0);
    ctx.fillStyle = '#000';
    for (const b of [0.18, 0.55]) { ctx.shadowBlur = px * b; ctx.fill(path); }
    ctx.restore();
    ctx.fillStyle = '#f00';
    ctx.fill(path);
    const m = Math.min(w, h) * 0.05, right = r.stampPos[1] === 'r', low = r.stampPos[0] === 'b';
    return { canvas: c, color: stamp.COLORS[r.stampColor],
      rect: [(ax + (right ? w - m - c.width + pad : m - pad)) / W0, (ay + (low ? h - m - c.height + pad : m - pad)) / H0, c.width / W0, c.height / H0] };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
