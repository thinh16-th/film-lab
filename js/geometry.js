/* Film Lab — hình học (xoay, lật, crop, khung), lấp vùng xóa, bố cục ghép. Hàm thuần, không đụng DOM. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});

  /* Ma trận affine kiểu canvas [a,b,c,d,e,f]: x' = a*x + c*y + e, y' = b*x + d*y + f */
  const mul = (m, n) => [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ];
  const T = (x, y) => [1, 0, 0, 1, x, y];
  const Sc = (x, y) => [x, 0, 0, y, 0, 0];
  const R = (rad) => { const c = Math.cos(rad), s = Math.sin(rad); return [c, s, -s, c, 0, 0]; };

  const geo = {};

  geo.defaults = () => ({ rot: 0, flipH: false, flipV: false, angle: 0, crop: { x: 0, y: 0, w: 1, h: 1 } });

  geo.isIdentity = (g) => g.rot === 0 && !g.flipH && !g.flipV && g.angle === 0
    && g.crop.x === 0 && g.crop.y === 0 && g.crop.w === 1 && g.crop.h === 1;

  /** Khung sau khi xoay 90 độ: {w0, h0} và hệ số phóng s để nắn thẳng không hở góc. */
  geo.frame = function (sw, sh, g) {
    const odd = g.rot % 2 === 1;
    const w0 = odd ? sh : sw, h0 = odd ? sw : sh;
    const a = Math.abs(g.angle) * Math.PI / 180;
    const s = Math.cos(a) + Math.max(w0 / h0, h0 / w0) * Math.sin(a);
    return { w0, h0, s };
  };

  geo.contentSize = function (sw, sh, g) {
    const f = geo.frame(sw, sh, g);
    return { w: Math.max(1, Math.round(g.crop.w * f.w0)), h: Math.max(1, Math.round(g.crop.h * f.h0)) };
  };

  /** Ma trận đưa điểm ảnh nguồn sang điểm ảnh nội dung (sau xoay, lật, nắn, crop). */
  geo.matrix = function (sw, sh, g) {
    const f = geo.frame(sw, sh, g);
    let m = T(-sw / 2, -sh / 2);
    m = mul(R(g.rot * Math.PI / 2), m);
    m = mul(Sc(g.flipH ? -1 : 1, g.flipV ? -1 : 1), m);
    m = mul(Sc(f.s, f.s), m);
    m = mul(R(g.angle * Math.PI / 180), m);
    m = mul(T(f.w0 / 2 - g.crop.x * f.w0, f.h0 / 2 - g.crop.y * f.h0), m);
    return m;
  };

  geo.invert = function (m) {
    const det = m[0] * m[3] - m[1] * m[2];
    return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det,
      (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
  };

  geo.apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  geo.scaleOf = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

  geo.parseAspect = function (str) {
    const p = String(str).split(':').map(Number);
    return (p.length === 2 && p[0] > 0 && p[1] > 0) ? p[0] / p[1] : 0;
  };

  /** Ô crop lớn nhất có tỉ lệ `aspect` (rộng/cao theo điểm ảnh), nằm giữa khung w0 x h0. Toạ độ chuẩn hoá 0..1. */
  geo.maxCrop = function (w0, h0, aspect) {
    if (!aspect) return { x: 0, y: 0, w: 1, h: 1 };
    let w = 1, h = (w0 / aspect) / h0;
    if (h > 1) { h = 1; w = (h0 * aspect) / w0; }
    return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
  };

  /** Khung có tỉ lệ cố định chứa trọn nội dung cw x ch, lề pad (% cạnh dài nội dung).
      Trả về kích thước khung và ô đặt nội dung, đã thu về maxSize nếu vượt. */
  geo.frameLayout = function (cw, ch, aspectStr, padPct, maxSize) {
    const a = geo.parseAspect(aspectStr);
    if (!a) return null;
    const pad = Math.max(cw, ch) * padPct / 100;
    let fw = cw + 2 * pad, fh = ch + 2 * pad;
    if (fw / fh > a) fh = fw / a; else fw = fh * a;
    const k = Math.min(1, maxSize / Math.max(fw, fh));
    const W = Math.max(1, Math.round(fw * k)), H = Math.max(1, Math.round(fh * k));
    const w = cw * k, h = ch * k;
    return { fw: W, fh: H, rect: { x: (W - w) / 2, y: (H - h) / 2, w, h } };
  };

  FL.geo = geo;

  /** Lấp vùng bị xóa bằng cách kéo màu từ viền vào (push-pull). Sửa trực tiếp `data` (RGBA).
      mask: mảng w*h, > 0 là vùng cần lấp. */
  FL.inpaint = function (data, w, h, mask) {
    let cur = new Float32Array(w * h * 4);
    let holes = 0;
    for (let i = 0; i < w * h; i++) {
      if (mask[i] > 0) { holes++; continue; }
      cur[i * 4] = data[i * 4]; cur[i * 4 + 1] = data[i * 4 + 1]; cur[i * 4 + 2] = data[i * 4 + 2]; cur[i * 4 + 3] = 1;
    }
    if (!holes || holes === w * h) return;

    // Đẩy xuống: mỗi tầng là trung bình 2x2 (màu đã nhân trọng số)
    const levels = [{ w, h, d: cur }];
    let lw = w, lh = h;
    while (lw > 1 || lh > 1) {
      const nw = Math.max(1, Math.ceil(lw / 2)), nh = Math.max(1, Math.ceil(lh / 2));
      const nd = new Float32Array(nw * nh * 4);
      for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
        const o = (y * nw + x) * 4;
        for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
          const sx = Math.min(lw - 1, x * 2 + dx), sy = Math.min(lh - 1, y * 2 + dy);
          const si = (sy * lw + sx) * 4;
          nd[o] += cur[si] * 0.25; nd[o + 1] += cur[si + 1] * 0.25; nd[o + 2] += cur[si + 2] * 0.25; nd[o + 3] += cur[si + 3] * 0.25;
        }
      }
      levels.push({ w: nw, h: nh, d: nd });
      cur = nd; lw = nw; lh = nh;
    }

    // Kéo lên: tầng thô nhất chuẩn hoá, rồi mỗi tầng mịn hơn lấp phần thiếu từ tầng thô
    const top = levels[levels.length - 1].d;
    for (let i = 0; i < top.length; i += 4) {
      const wt = top[i + 3] || 1;
      top[i] /= wt; top[i + 1] /= wt; top[i + 2] /= wt; top[i + 3] = 1;
    }
    for (let l = levels.length - 2; l >= 0; l--) {
      const F = levels[l], C = levels[l + 1];
      for (let y = 0; y < F.h; y++) for (let x = 0; x < F.w; x++) {
        const o = (y * F.w + x) * 4;
        const wt = Math.min(1, F.d[o + 3]);
        if (wt >= 0.999) { F.d[o + 3] = 1; continue; }
        const fx = Math.max(0, Math.min(C.w - 1, (x + 0.5) / 2 - 0.5));
        const fy = Math.max(0, Math.min(C.h - 1, (y + 0.5) / 2 - 0.5));
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const x1 = Math.min(C.w - 1, x0 + 1), y1 = Math.min(C.h - 1, y0 + 1);
        const tx = fx - x0, ty = fy - y0;
        for (let c = 0; c < 3; c++) {
          const v = (C.d[(y0 * C.w + x0) * 4 + c] * (1 - tx) + C.d[(y0 * C.w + x1) * 4 + c] * tx) * (1 - ty)
                  + (C.d[(y1 * C.w + x0) * 4 + c] * (1 - tx) + C.d[(y1 * C.w + x1) * 4 + c] * tx) * ty;
          F.d[o + c] = F.d[o + c] + (1 - wt) * v;
        }
        F.d[o + 3] = 1;
      }
    }
    const out = levels[0].d;
    for (let i = 0; i < w * h; i++) {
      if (mask[i] > 0) { data[i * 4] = out[i * 4]; data[i * 4 + 1] = out[i * 4 + 1]; data[i * 4 + 2] = out[i * 4 + 2]; }
    }
  };

  /* ---------- Ghép ảnh ---------- */
  const collage = {};
  const grid = (cols, rows) => {
    const r = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) r.push([x / cols, y / rows, 1 / cols, 1 / rows]);
    return r;
  };
  /** Mỗi hàng một số ảnh, các hàng cao bằng nhau: rows(3, 4, 3) là 10 ảnh. */
  const rows = (...n) => n.flatMap((c, y) => grid(c, 1).map(([x, , w]) => [x, y / n.length, w, 1 / n.length]));
  /* Bố cục theo số ảnh; mỗi ô là [x, y, w, h] chuẩn hoá. */
  collage.LAYOUTS = {
    1: [{ name: '1 ảnh', rects: grid(1, 1) }],
    2: [{ name: '2 cột', rects: grid(2, 1) }, { name: '2 hàng', rects: grid(1, 2) }],
    3: [{ name: '3 cột', rects: grid(3, 1) }, { name: '3 hàng', rects: grid(1, 3) },
        { name: '1 lớn trái', rects: [[0, 0, 0.6, 1], [0.6, 0, 0.4, 0.5], [0.6, 0.5, 0.4, 0.5]] },
        { name: '1 lớn trên', rects: [[0, 0, 1, 0.6], [0, 0.6, 0.5, 0.4], [0.5, 0.6, 0.5, 0.4]] }],
    4: [{ name: '2 × 2', rects: grid(2, 2) }, { name: '4 hàng', rects: grid(1, 4) }, { name: '4 cột', rects: grid(4, 1) },
        { name: '1 lớn trên', rects: [[0, 0, 1, 0.62], [0, 0.62, 1 / 3, 0.38], [1 / 3, 0.62, 1 / 3, 0.38], [2 / 3, 0.62, 1 / 3, 0.38]] },
        { name: '1 lớn trái', rects: [[0, 0, 0.62, 1], [0.62, 0, 0.38, 1 / 3], [0.62, 1 / 3, 0.38, 1 / 3], [0.62, 2 / 3, 0.38, 1 / 3]] }],
    5: [{ name: '2 trên 3 dưới', rects: [[0, 0, 0.5, 0.55], [0.5, 0, 0.5, 0.55], [0, 0.55, 1 / 3, 0.45], [1 / 3, 0.55, 1 / 3, 0.45], [2 / 3, 0.55, 1 / 3, 0.45]] },
        { name: '1 lớn trái', rects: [[0, 0, 0.5, 1], [0.5, 0, 0.25, 0.5], [0.75, 0, 0.25, 0.5], [0.5, 0.5, 0.25, 0.5], [0.75, 0.5, 0.25, 0.5]] }],
    6: [{ name: '2 × 3', rects: grid(2, 3) }, { name: '3 × 2', rects: grid(3, 2) }],
    7: [{ name: '1 lớn trên', rects: [[0, 0, 1, 0.4], ...grid(3, 2).map(([x, y, w, h]) => [x, 0.4 + y * 0.6, w, h * 0.6])] }],
    8: [{ name: '2 × 4', rects: grid(2, 4) }, { name: '4 × 2', rects: grid(4, 2) }],
    9: [{ name: '3 × 3', rects: grid(3, 3) }],
    10: [{ name: '3, 4, 3', rects: rows(3, 4, 3) }, { name: '2 × 5', rects: grid(2, 5) }],
    11: [{ name: '4, 3, 4', rects: rows(4, 3, 4) }],
    12: [{ name: '3 × 4', rects: grid(3, 4) }, { name: '4 × 3', rects: grid(4, 3) }],
    13: [{ name: '3, 3, 3, 4', rects: rows(3, 3, 3, 4) }],
    14: [{ name: '4, 3, 3, 4', rects: rows(4, 3, 3, 4) }],
    15: [{ name: '3 × 5', rects: grid(3, 5) }, { name: '5 × 3', rects: grid(5, 3) }],
    16: [{ name: '4 × 4', rects: grid(4, 4) }],
  };
  /* Khung cơ bản bày sẵn ở đầu tab Ghép: [số ảnh, thứ tự trong LAYOUTS]. Tên lưới là cột × hàng. */
  collage.BASIC = [[1, 0], [2, 0], [2, 1], [3, 0], [3, 1], [3, 3], [4, 0], [4, 1], [4, 3], [5, 0], [6, 0], [6, 1], [8, 0], [9, 0], [12, 0], [12, 1], [16, 0]];

  /** Đổi ô chuẩn hoá sang điểm ảnh: `gap` giữa các ô, `pad` quanh mép khung (mặc định bằng gap). */
  collage.cells = function (rects, W, H, gap, pad) {
    const p = pad === undefined ? gap : pad;
    const aw = W - 2 * p + gap, ah = H - 2 * p + gap;
    return rects.map(([x, y, w, h]) => ({ x: p + x * aw, y: p + y * ah, w: Math.max(1, w * aw - gap), h: Math.max(1, h * ah - gap) }));
  };

  /** Như cells, nhưng thu gọn cả khối ảnh cho khít khi ảnh nằm trọn trong ô, để khoảng cách giữa các ảnh đều nhau
      và phần thừa dồn ra ngoài. aspects: tỉ lệ w/h từng ảnh. */
  collage.tighten = function (rects, aspects, W, H, gap, pad) {
    const make = (kx, ky) => {
      const bw = (W - 2 * pad) * kx, bh = (H - 2 * pad) * ky;
      return collage.cells(rects, bw, bh, gap, 0).map((c) => ({ ...c, x: c.x + (W - bw) / 2, y: c.y + (H - bh) / 2 }));
    };
    const area = (cells) => cells.reduce((s, c, i) => { const w = Math.min(c.w, c.h * (aspects[i] || 1)); return s + w * w / (aspects[i] || 1); }, 0);
    const full = area(make(1, 1)) * 0.999;
    let kx = 1, ky = 1;
    for (let k = 0.995; k > 0.1 && area(make(1, k)) >= full; k -= 0.005) ky = k;
    for (let k = 0.995; k > 0.1 && area(make(k, ky)) >= full; k -= 0.005) kx = k;
    return make(kx, ky);
  };

  /** Vị trí vẽ ảnh iw x ih vào ô: 'cover' lấp đầy (cắt bớt), 'contain' nằm trọn. Ảnh luôn ở giữa ô. */
  collage.fit = function (iw, ih, cell, mode) {
    const k = mode === 'cover' ? Math.max(cell.w / iw, cell.h / ih) : Math.min(cell.w / iw, cell.h / ih);
    const w = iw * k, h = ih * k;
    return { x: cell.x + (cell.w - w) / 2, y: cell.y + (cell.h - h) / 2, w, h };
  };

  /** Vị trí ảnh trong ô khi user đã phóng và dời. view: {z, x, y}, x/y theo cạnh ô.
      Trả về ô vẽ và view đã kẹp trong giới hạn (ảnh không chạy mất khỏi ô). */
  collage.place = function (iw, ih, cell, mode, view) {
    const z = Math.min(5, Math.max(mode === 'contain' ? 0.3 : 1, view.z));
    const f = collage.fit(iw, ih, cell, mode === 'contain' ? 'contain' : 'cover');
    const w = f.w * z, h = f.h * z;
    const lx = Math.abs(w - cell.w) / 2, ly = Math.abs(h - cell.h) / 2;
    const dx = Math.min(lx, Math.max(-lx, view.x * cell.w)), dy = Math.min(ly, Math.max(-ly, view.y * cell.h));
    return { x: cell.x + (cell.w - w) / 2 + dx, y: cell.y + (cell.h - h) / 2 + dy, w, h, view: { z, x: dx / cell.w, y: dy / cell.h } };
  };

  /** Độ góp của từng ảnh khi hòa trộn, lưới w x h, tổng tại mỗi điểm bằng 1.
      f: nửa bề rộng dải chuyển (điểm lưới). Mép ngoài của khung không mờ. */
  collage.blendWeights = function (rects, w, h, f) {
    const ramp = (t) => { const v = Math.min(1, Math.max(0, t)); return v * v * (3 - 2 * v); };
    const axis = (a, len, n) => Float32Array.from({ length: n }, (_, i) => {
      const p = i + 0.5, lo = a * n, hi = (a + len) * n;
      return (a > 1e-6 ? ramp((p - lo + f) / (2 * f)) : 1) * (a + len < 1 - 1e-6 ? ramp((hi + f - p) / (2 * f)) : 1);
    });
    const sum = new Float32Array(w * h);
    const out = rects.map(([x, y, rw, rh]) => {
      const ax = axis(x, rw, w), ay = axis(y, rh, h), m = new Float32Array(w * h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { m[j * w + i] = ax[i] * ay[j]; sum[j * w + i] += m[j * w + i]; }
      return m;
    });
    for (const m of out) for (let i = 0; i < m.length; i++) m[i] /= sum[i] || 1;
    return out;
  };

  FL.collage = collage;

  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
