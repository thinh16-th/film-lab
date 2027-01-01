/* Film Lab — make up: tô màu, vẽ và dán tóc, kéo bóp đường nét. Toạ độ theo ảnh gốc (0..1), r theo cạnh dài. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

  /* Mỗi loại đặt sẵn cách hòa màu, độ đậm, độ mềm, cỡ cọ. User chỉnh lại được hết. */
  FL.MAKEUP_KINDS = [
    { id: 'lip', name: 'Son', blend: 'multiply', opacity: 45, soft: 20, size: 3, snap: true, colors: ['#c2263f', '#a5313a', '#d9576b', '#b5533c', '#7d1f33'] },
    { id: 'blush', name: 'Má hồng', blend: 'multiply', opacity: 24, soft: 100, size: 14, snap: false, colors: ['#f08a8f', '#f2a07b', '#e77fa0', '#d98a6a', '#c96f7d'] },
    { id: 'eye', name: 'Phấn mắt', blend: 'multiply', opacity: 32, soft: 80, size: 5, snap: false, colors: ['#a8705c', '#8a5a6e', '#b98a5b', '#6f7f86', '#d08f9a'] },
    { id: 'line', name: 'Kẻ mắt, mày', blend: 'multiply', opacity: 70, soft: 15, size: 1, snap: false, colors: ['#241c1a', '#4a3328', '#6b4a35', '#3a3c46', '#000000'] },
    { id: 'glow', name: 'Bắt sáng', blend: 'screen', opacity: 26, soft: 100, size: 6, snap: false, colors: ['#fff1dc', '#ffe3d6', '#ffffff', '#fbe0b8', '#f3e6ff'] },
    { id: 'plain', name: 'Màu phủ', blend: 'source-over', opacity: 50, soft: 40, size: 5, snap: false, colors: ['#e9c2a6', '#ffffff', '#d98a6a', '#8a5a6e', '#000000'] },
  ];

  /* ---------- Kéo bóp: lưới dịch chuyển ----------
     Ảnh ra tại p lấy màu ở p + D(p). D tính theo đơn vị cạnh dài. */
  const GRID = 256;
  FL.warpField = function (sw, sh) {
    const k = GRID / Math.max(sw, sh);
    const w = Math.max(2, Math.round(sw * k)), h = Math.max(2, Math.round(sh * k));
    return { w, h, ax: sw / Math.max(sw, sh), ay: sh / Math.max(sw, sh), d: new Float32Array(w * h * 2) };
  };
  function sampleField(f, d, u, v) {
    const x = clamp(u * f.w - 0.5, 0, f.w - 1), y = clamp(v * f.h - 0.5, 0, f.h - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(f.w - 1, x0 + 1), y1 = Math.min(f.h - 1, y0 + 1);
    const fx = x - x0, fy = y - y0, out = [0, 0];
    for (let c = 0; c < 2; c++) {
      const a = d[(y0 * f.w + x0) * 2 + c] * (1 - fx) + d[(y0 * f.w + x1) * 2 + c] * fx;
      const b = d[(y1 * f.w + x0) * 2 + c] * (1 - fx) + d[(y1 * f.w + x1) * 2 + c] * fx;
      out[c] = a * (1 - fy) + b * fy;
    }
    return out;
  }
  /** Điểm (u, v) trên ảnh đã kéo bóp nằm ở đâu trên ảnh gốc. */
  FL.warpPoint = function (f, u, v) {
    if (!f) return [u, v];
    const [dx, dy] = sampleField(f, f.d, u, v);
    return [u + dx / f.ax, v + dy / f.ay];
  };
  /** Một nhịp cọ. mode: push | pinch | bloat | restore. (u, v): tâm, (du, dv): quãng kéo, r: bán kính, amt: 0..1. */
  FL.warpDab = function (f, mode, u, v, du, dv, r, amt) {
    const cx = u * f.ax, cy = v * f.ay;
    const x0 = clamp(Math.floor((cx - r) / f.ax * f.w), 0, f.w), x1 = clamp(Math.ceil((cx + r) / f.ax * f.w) + 1, 0, f.w);
    const y0 = clamp(Math.floor((cy - r) / f.ay * f.h), 0, f.h), y1 = clamp(Math.ceil((cy + r) / f.ay * f.h) + 1, 0, f.h);
    const old = f.d.slice();
    let mx = du * f.ax, my = dv * f.ay;
    const len = Math.hypot(mx, my), most = r * 0.5; // kéo quá nhanh sẽ làm ảnh gấp nếp
    if (len > most) { mx *= most / len; my *= most / len; }
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const px = (x + 0.5) / f.w * f.ax, py = (y + 0.5) / f.h * f.ay;
      const q = Math.hypot(px - cx, py - cy) / r;
      if (q >= 1) continue;
      const w = (1 - q * q) * (1 - q * q) * amt, i = (y * f.w + x) * 2;
      if (mode === 'restore') { f.d[i] = old[i] * (1 - w); f.d[i + 1] = old[i + 1] * (1 - w); continue; }
      let ox, oy;
      if (mode === 'push') { ox = -mx * w; oy = -my * w; }
      else { const s = (mode === 'pinch' ? 1 : -1) * 0.12 * w; ox = (px - cx) * s; oy = (py - cy) * s; }
      const [ax, ay] = sampleField(f, old, (px + ox) / f.ax, (py + oy) / f.ay);
      f.d[i] = ox + ax;
      f.d[i + 1] = oy + ay;
    }
  };
  FL.warpActive = (f) => !!f && f.d.some((v) => Math.abs(v) > 1e-5);

  /** Vẽ ảnh qua lưới kéo bóp bằng GPU. Dùng chung một canvas nên kết quả phải được chép ra ngay. */
  class Warper {
    constructor() {
      const c = canvas(1, 1), gl = c.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false });
      if (!gl) throw new Error('Trình duyệt không hỗ trợ WebGL2.');
      const p = gl.createProgram();
      const add = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); };
      add(gl.VERTEX_SHADER, '#version 300 es\nin vec2 a; out vec2 v; void main(){ v = vec2(a.x, 1.0 - a.y); gl_Position = vec4(a * 2.0 - 1.0, 0.0, 1.0); }');
      add(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float; in vec2 v; out vec4 o; uniform sampler2D s; uniform highp sampler2D f; uniform vec2 a;\nvoid main(){ o = vec4(texture(s, v + texture(f, v).rg / a).rgb, 1.0); }');
      gl.bindAttribLocation(p, 0, 'a');
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Không dựng được phần kéo bóp.');
      gl.useProgram(p);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.tex = [0, 1].map((u) => {
        const t = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + u);
        gl.bindTexture(gl.TEXTURE_2D, t);
        for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
        for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
        return t;
      });
      gl.uniform1i(gl.getUniformLocation(p, 's'), 0);
      gl.uniform1i(gl.getUniformLocation(p, 'f'), 1);
      this.a = gl.getUniformLocation(p, 'a');
      this.c = c;
      this.gl = gl;
    }
    run(source, f) {
      const gl = this.gl, w = source.width, h = source.height;
      if (this.c.width !== w || this.c.height !== h) { this.c.width = w; this.c.height = h; }
      gl.viewport(0, 0, w, h);
      gl.activeTexture(gl.TEXTURE0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.activeTexture(gl.TEXTURE1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, f.w, f.h, 0, gl.RG, gl.FLOAT, f.d);
      gl.uniform2f(this.a, f.ax, f.ay);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      const out = canvas(w, h);
      out.getContext('2d').drawImage(this.c, 0, 0);
      return out;
    }
  }
  let warper = null;
  FL.warpCanvas = (source, f) => (warper && !warper.gl.isContextLost() ? warper : (warper = new Warper())).run(source, f);

  /* ---------- Tô màu ---------- */
  /** Vẽ một nét màu lên ctx (ảnh sw x sh). line(ctx, stroke, sw, sh): vẽ đường nét cứng. */
  FL.drawPaintStroke = function (ctx, s, sw, sh, line) {
    const long = Math.max(sw, sh), rad = s.r * long, feather = rad * s.soft / 100 * 0.7;
    const k = Math.min(1, 6 / Math.max(feather / 1.5, 0.01), 1400 / long); // vùng mềm không cần độ phân giải cao
    const pad = rad + feather * 2 + 2;
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (let i = 0; i < s.pts.length; i += 2) { x0 = Math.min(x0, s.pts[i]); x1 = Math.max(x1, s.pts[i]); y0 = Math.min(y0, s.pts[i + 1]); y1 = Math.max(y1, s.pts[i + 1]); }
    const bx = Math.floor(clamp(x0 * sw - pad, 0, sw)), by = Math.floor(clamp(y0 * sh - pad, 0, sh));
    const bw = Math.ceil(clamp(x1 * sw + pad, 0, sw)) - bx, bh = Math.ceil(clamp(y1 * sh + pad, 0, sh)) - by;
    if (bw < 1 || bh < 1) return;
    const c = canvas(bw * k, bh * k), cx = c.getContext('2d', { willReadFrequently: true });
    const kx = c.width / bw, ky = c.height / bh;
    cx.setTransform(kx, 0, 0, ky, -bx * kx, -by * ky);
    if (s.patch) cx.drawImage(s.patch.canvas, s.patch.x / s.gw * sw, s.patch.y / s.gh * sh, s.patch.canvas.width / s.gw * sw, s.patch.canvas.height / s.gh * sh);
    else {
      cx.strokeStyle = '#000';
      line(cx, feather > 0 ? { ...s, r: s.r * (1 - s.soft / 100 * 0.45) } : s, sw, sh);
    }
    cx.setTransform(1, 0, 0, 1, 0, 0);
    const id = cx.getImageData(0, 0, c.width, c.height), n = c.width * c.height;
    let a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = id.data[i * 4 + 3] / 255;
    const br = Math.round(feather * k * 0.6);
    if (br >= 1) for (let i = 0; i < 3; i++) a = FL.boxMean(a, c.width, c.height, br);
    const rgb = [1, 3, 5].map((i) => parseInt(s.color.slice(i, i + 2), 16));
    for (let i = 0; i < n; i++) {
      id.data[i * 4] = rgb[0]; id.data[i * 4 + 1] = rgb[1]; id.data[i * 4 + 2] = rgb[2];
      id.data[i * 4 + 3] = Math.round(a[i] * 255);
    }
    cx.putImageData(id, 0, 0);
    ctx.save();
    ctx.globalAlpha = s.opacity / 100;
    ctx.globalCompositeOperation = s.blend;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(c, bx, by, bw, bh);
    ctx.restore();
  };

  /* ---------- Tóc ---------- */
  function rng(seed) { // mulberry32: cùng hạt giống thì xem trước và xuất ra giống nhau
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function shade(hex, k) {
    return 'rgb(' + [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16);
      return Math.round(k < 1 ? v * k : v + (255 - v) * (k - 1));
    }).join(',') + ')';
  }
  /** Sợi tóc thuôn hai đầu. pts: [x, y, ...] điểm ảnh, w: bề rộng lớn nhất, root: gốc cũng thuôn. */
  function strand(ctx, pts, w, color, root) {
    const n = pts.length / 2;
    if (n < 2) return;
    const L = [], R = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), t = i / (n - 1);
      const dx = pts[b * 2] - pts[a * 2], dy = pts[b * 2 + 1] - pts[a * 2 + 1], len = Math.hypot(dx, dy) || 1;
      const half = w / 2 * Math.min(1, (1 - t) * 2.6 + 0.08) * (root ? Math.min(1, t * 5 + 0.15) : 1);
      L.push(pts[i * 2] - dy / len * half, pts[i * 2 + 1] + dx / len * half);
      R.push(pts[i * 2] + dy / len * half, pts[i * 2 + 1] - dx / len * half);
    }
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(L[0], L[1]);
    for (let i = 2; i < L.length; i += 2) ctx.lineTo(L[i], L[i + 1]);
    for (let i = R.length - 2; i >= 0; i -= 2) ctx.lineTo(R[i], R[i + 1]);
    ctx.fill();
  }

  /** Cọ tóc: mỗi nét là một lọn gồm nhiều sợi chạy theo đường kéo, chụm dần về ngọn. */
  FL.hairStrands = function (s, sw, sh) {
    const rnd = rng(s.seed), long = Math.max(sw, sh), P = [];
    for (let i = 0; i < s.pts.length; i += 2) P.push([s.pts[i] * sw, s.pts[i + 1] * sh]);
    let total = 0;
    const acc = [0];
    for (let i = 1; i < P.length; i++) { total += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); acc.push(total); }
    if (total < long * 0.004) return [];
    const steps = Math.round(clamp(total / long * 90, 8, 60)), line = [];
    for (let i = 0, j = 0; i <= steps; i++) {
      const d = total * i / steps;
      while (j < P.length - 2 && acc[j + 1] < d) j++;
      const t = clamp((d - acc[j]) / ((acc[j + 1] - acc[j]) || 1), 0, 1);
      line.push([P[j][0] + (P[j + 1][0] - P[j][0]) * t, P[j][1] + (P[j + 1][1] - P[j][1]) * t]);
    }
    for (let k = 0; k < 3; k++) for (let i = 1; i < steps; i++) for (let c = 0; c < 2; c++) line[i][c] = (line[i - 1][c] + 2 * line[i][c] + line[i + 1][c]) / 4; // bớt rung tay
    const rad = s.r * long, count = Math.round(clamp(s.r * 900, 5, 90)), out = [];
    for (let m = 0; m < count; m++) {
      const off = (rnd() + rnd() - 1) * rad, end = 0.72 + rnd() * 0.28, start = rnd() * 0.06, ph = rnd() * 6.28, amp = rad * 0.12 * rnd();
      const pts = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        if (t < start || t > end) continue;
        const a = line[Math.max(0, i - 1)], b = line[Math.min(steps, i + 1)], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const o = off * (1 - 0.6 * t * t) + Math.sin(t * 5 + ph) * amp;
        pts.push(line[i][0] - (b[1] - a[1]) / len * o, line[i][1] + (b[0] - a[0]) / len * o);
      }
      out.push({ pts, w: long * (0.0012 + rnd() * 0.0012), k: 0.65 + rnd() * 0.6 });
    }
    return out;
  };
  FL.drawHairStroke = function (ctx, s, sw, sh) {
    ctx.save();
    ctx.globalAlpha = s.opacity / 100;
    for (const h of FL.hairStrands(s, sw, sh)) strand(ctx, h.pts, h.w, shade(s.color, h.k), true);
    ctx.restore();
  };

  /* Mẫu tóc: danh sách lọn [gốc x, y, ngọn x, y, cong x, bề rộng lọn, số sợi, lượn sóng], trong ô -0.5..0.5. */
  const span = (n, f) => Array.from({ length: n }, (_, i) => f(n > 1 ? i / (n - 1) * 2 - 1 : 0, i));
  FL.HAIR_PIECES = [
    { id: 'thua', name: 'Mái thưa', locks: (r) => span(11, (t) => [t * 0.36, -0.26 + t * t * 0.1, t * 0.43 + (r() - 0.5) * 0.05, 0.13 + r() * 0.09 + t * t * 0.12, t * 0.06, 0.045, 13, 0]) },
    { id: 'bang', name: 'Mái bằng', locks: (r) => span(30, (t) => [t * 0.38, -0.28 + t * t * 0.1, t * 0.45 + (r() - 0.5) * 0.02, 0.14 + r() * 0.03 + t * t * 0.05, t * 0.05, 0.055, 26, 0]) },
    { id: 'bay', name: 'Mái bay', locks: (r) => [-1, 1].flatMap((s) => span(13, (t) => { const q = (t + 1) / 2; return [s * (0.01 + q * 0.12), -0.34 + q * 0.03, s * (0.27 + q * 0.2 + r() * 0.03), 0.34 - q * 0.22 + r() * 0.05, s * (0.02 + q * 0.18), 0.05, 26, 0]; })) },
    { id: 'lech', name: 'Mái lệch', locks: (r) => span(20, (t) => { const q = (t + 1) / 2; return [0.3 - q * 0.14, -0.28 - q * 0.04, -0.46 + (1 - q) * 0.3 + r() * 0.03, 0.22 - q * 0.2 + r() * 0.04, -0.02 - q * 0.05, 0.055, 26, 0]; }) },
    { id: 'dai', name: 'Lọn dài', locks: (r) => span(12, (t) => [t * 0.05, -0.49, t * 0.11 + 0.02 + r() * 0.03, 0.4 + r() * 0.09, t * 0.1 - 0.05, 0.05, 26, 0.012]) },
    { id: 'xoan', name: 'Lọn xoăn', locks: (r) => span(11, (t) => [t * 0.05, -0.49, t * 0.13 + r() * 0.03, 0.38 + r() * 0.1, t * 0.12, 0.05, 26, 0.055]) },
    { id: 'con', name: 'Tóc con', locks: (r) => span(16, (t) => [t * 0.42, 0.12 + t * t * 0.12 + r() * 0.03, t * 0.5 + (r() - 0.5) * 0.18, -0.08 - r() * 0.14 + t * t * 0.12, (r() - 0.5) * 0.14, 0.02, 4, 0]) },
  ];

  /** Vẽ mẫu tóc vào canvas vuông cạnh size. */
  FL.hairSprite = function (id, color, size) {
    const def = FL.HAIR_PIECES.find((p) => p.id === id), rnd = rng(id.length * 977 + id.charCodeAt(0) * 31);
    const c = canvas(size, size), ctx = c.getContext('2d');
    ctx.translate(size / 2, size / 2);
    const strands = [];
    def.locks(rnd).forEach(([x0, y0, x1, y1, bend, width, count, wave], li) => {
      const ph = li * 0.35, tone = 0.8 + rnd() * 0.3;
      for (let m = 0; m < count; m++) {
        const o = (rnd() + rnd() - 1) * width, end = 0.82 + rnd() * 0.18, loose = rnd() < 0.08 ? 2.2 : 1, pts = [];
        const p2 = ph + (rnd() - 0.5) * 0.5;
        for (let i = 0; i <= 26; i++) {
          const t = i / 26 * end, u = 1 - t;
          const spread = o * loose * (1 - 0.65 * t * t);
          const x = u * u * x0 + 2 * u * t * ((x0 + x1) / 2 + bend) + t * t * x1 + spread + Math.sin(t * 15 + p2) * wave * Math.min(1, t * 2.5);
          const y = u * u * y0 + 2 * u * t * (y0 * 0.45 + y1 * 0.55) + t * t * y1 - Math.abs(spread) * 0.3;
          pts.push(x * size, y * size);
        }
        strands.push({ pts, w: size * (0.0022 + rnd() * 0.0022), k: tone * (0.62 + rnd() * 0.62), z: rnd() });
      }
    });
    strands.sort((a, b) => a.z - b.z);
    for (const s of strands) strand(ctx, s.pts, s.w, shade(color, s.k), true);
    return c;
  };

  const sprites = new Map();
  function sprite(p, px) {
    const size = clamp(Math.ceil(px / 256) * 256, 256, 2048), key = `${p.id}|${p.color}|${size}`;
    if (!sprites.has(key)) {
      if (sprites.size > 12) sprites.delete(sprites.keys().next().value);
      sprites.set(key, FL.hairSprite(p.id, p.color, size));
    }
    return sprites.get(key);
  }
  /** p: {id, x, y, size (% cạnh dài), rot (độ), flip, color, opacity} */
  FL.drawHairPiece = function (ctx, p, sw, sh) {
    const px = p.size / 100 * Math.max(sw, sh);
    ctx.save();
    ctx.globalAlpha = p.opacity / 100;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(p.x * sw, p.y * sh);
    ctx.rotate(p.rot * Math.PI / 180);
    if (p.flip) ctx.scale(-1, 1);
    ctx.drawImage(sprite(p, px), -px / 2, -px / 2, px, px);
    ctx.restore();
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
