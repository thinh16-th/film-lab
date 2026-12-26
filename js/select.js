/* Film Lab — cọ chọn chủ thể: nét cọ tự bám theo màu và đường viền của vật dưới cọ. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});
  const TOLERANCE = 34;   // lệch màu tối đa (0..255) so với chỗ tâm cọ đi qua
  const CORE = 0.4;       // phần lõi của cọ luôn được chọn

  /** Loang từ lõi nét cọ ra ngoài, dừng khi màu khác hẳn chỗ lõi gần đó. Không vượt ra ngoài vùng cọ.
      brush, core: độ phủ 0..255 của cả nét và của phần lõi. Trả về độ chọn 0..255. */
  FL.snapStroke = function (rgba, w, h, brush, core, tol) {
    const n = w * h, limit = tol === undefined ? TOLERANCE : tol;
    const cost = new Uint8Array(n).fill(255), seed = new Int32Array(n);
    const levels = Array.from({ length: limit + 1 }, () => []);
    for (let i = 0; i < n; i++) if (core[i] > 127) { cost[i] = 0; seed[i] = i; levels[0].push(i); }
    const visit = (p, q, lv) => {
      if (brush[q] === 0 || cost[q] <= lv) return;
      const a = seed[p] * 4, b = q * 4;
      const c = Math.max(lv, Math.abs(rgba[a] - rgba[b]), Math.abs(rgba[a + 1] - rgba[b + 1]), Math.abs(rgba[a + 2] - rgba[b + 2]));
      if (c <= limit && c < cost[q]) { cost[q] = c; seed[q] = seed[p]; levels[c].push(q); }
    };
    for (let lv = 0; lv <= limit; lv++) {
      const list = levels[lv];
      for (let k = 0; k < list.length; k++) { // list dài thêm trong lúc duyệt
        const p = list[k];
        if (cost[p] !== lv) continue;
        const x = p % w;
        if (x > 0) visit(p, p - 1, lv);
        if (x < w - 1) visit(p, p + 1, lv);
        if (p >= w) visit(p, p - w, lv);
        if (p < n - w) visit(p, p + w, lv);
      }
    }
    // chỗ khác màu nhưng nằm kín bên trong (chữ trên áo, mắt, cúc áo) thì chọn luôn: loang từ mép cọ vào, chỗ không tới được là lỗ
    const on = new Float32Array(n).fill(1), queue = [];
    const open = (q) => { if (on[q] && cost[q] > limit) { on[q] = 0; queue.push(q); } };
    for (let i = 0; i < n; i++) {
      const x = i % w;
      if (brush[i] === 0 || x === 0 || x === w - 1 || i < w || i >= n - w) open(i);
    }
    for (let k = 0; k < queue.length; k++) {
      const p = queue[k], x = p % w;
      if (x > 0) open(p - 1);
      if (x < w - 1) open(p + 1);
      if (p >= w) open(p - w);
      if (p < n - w) open(p + w);
    }
    const soft = FL.boxMean(on, w, h, 2), out = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const v = Math.min(1, Math.max(0, (soft[i] - 0.25) / 0.5));
      out[i] = Math.round(v * v * (3 - 2 * v) * brush[i]);
    }
    return out;
  };

  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

  /** Biến một nét cọ thành mảnh vùng chọn {canvas, x, y}, toạ độ theo ảnh dẫn guide.
      draw(ctx, w, h, k): vẽ nét với bề rộng nhân k. box: ô bao [x0, y0, x1, y1] chuẩn hoá, đã gồm bán kính. */
  FL.strokePatch = function (guide, box, draw, snap) {
    const W = guide.width, H = guide.height;
    const x = Math.max(0, Math.floor(box[0] * W) - 3), y = Math.max(0, Math.floor(box[1] * H) - 3);
    const w = Math.min(W, Math.ceil(box[2] * W) + 3) - x, h = Math.min(H, Math.ceil(box[3] * H) + 3) - y;
    if (w < 1 || h < 1) return null;
    const cover = (k) => {
      const ctx = canvas(w, h).getContext('2d', { willReadFrequently: true });
      ctx.translate(-x, -y);
      ctx.strokeStyle = '#000';
      draw(ctx, W, H, k);
      const d = ctx.getImageData(0, 0, w, h).data, a = new Uint8Array(w * h);
      for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
      return a;
    };
    let alpha = cover(1);
    if (snap) alpha = FL.snapStroke(guide.getContext('2d', { willReadFrequently: true }).getImageData(x, y, w, h).data, w, h, alpha, cover(CORE));
    const c = canvas(w, h), ctx = c.getContext('2d'), id = ctx.createImageData(w, h);
    for (let i = 0; i < alpha.length; i++) id.data[i * 4 + 3] = alpha[i];
    ctx.putImageData(id, 0, 0);
    return { canvas: c, x, y };
  };

  /** Gộp chủ thể nhận diện được và các nét cọ thành một vùng chọn (độ đục = được chọn). null nếu chưa chọn gì. */
  FL.composeSelection = function (W, H, subject, strokes) {
    if (!subject && !strokes.some((s) => !s.sub)) return null;
    const c = canvas(W, H), ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    if (subject) ctx.drawImage(subject, 0, 0, W, H);
    for (const s of strokes) {
      if (!s.patch) continue;
      ctx.globalCompositeOperation = s.sub ? 'destination-out' : 'source-over';
      ctx.drawImage(s.patch.canvas, s.patch.x, s.patch.y);
    }
    return c;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
