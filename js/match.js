/* Film Lab — theo ảnh mẫu: dò phần Chỉnh sao cho ảnh mang tông của ảnh mẫu, và chấm % giống. Hàm thuần, không đụng DOM. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});
  // Điểm đen và điểm trắng là đặc trưng của film; phần giữa phần lớn là nội dung ảnh nên chỉ bám nhẹ.
  const Q = [0.01, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99], QW = [2, 0.15, 0.1, 0.2, 0.1, 0.15, 1.5];
  const COLORED = 0.03, GREY = 0.016; // độ đậm màu OKLab: từ đâu tính là có màu, quanh đâu tính là trung tính
  const TAU = Math.PI * 2;
  const lin = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });

  /** RGBA -> OKLab phẳng [L, a, b, ...]. */
  function toLab(d) {
    const n = d.length >> 2, o = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = lin[d[i * 4]], g = lin[d[i * 4 + 1]], b = lin[d[i * 4 + 2]];
      const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
      const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
      const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
      o[i * 3] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
      o[i * 3 + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
      o[i * 3 + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    }
    return o;
  }
  function quantiles(o) {
    const n = o.length / 3, h = new Uint32Array(512), out = [];
    for (let i = 0; i < n; i++) h[Math.max(0, Math.min(511, Math.round(o[i * 3] * 511)))]++;
    for (let i = 0, sum = 0; i < 512; i++) { sum += h[i]; while (out.length < Q.length && sum >= Q[out.length] * n) out.push(i / 511); }
    return out;
  }
  const chroma = (o, i) => Math.hypot(o[i * 3 + 1], o[i * 3 + 2]);
  const greyness = (o) => Float32Array.from({ length: o.length / 3 }, (_, i) => Math.exp(-((chroma(o, i) / GREY) ** 2)));
  /** Sắc của phần gần như không màu ở vùng tối, giữa, sáng: đó là ám màu của film chứ không phải màu của vật. */
  function neutrals(o, grey) {
    const z = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], n = o.length / 3;
    for (let i = 0; i < n; i++) {
      const L = o[i * 3], v = [Math.max(0, 1 - L / 0.5), Math.max(0, 1 - Math.abs(L - 0.6) / 0.25), Math.max(0, (L - 0.7) / 0.3)];
      for (let k = 0; k < 3; k++) { const w = v[k] * grey[i]; z[k][0] += w; z[k][1] += w * o[i * 3 + 1]; z[k][2] += w * o[i * 3 + 2]; }
    }
    return z.map(([w, a, b]) => [w / n, a / (w || 1), b / (w || 1)]);
  }
  /** Màu trung bình của một nhóm điểm: độ sáng, sắc, độ đậm. */
  function mean(o, list) {
    let L = 0, a = 0, b = 0, C = 0;
    for (const i of list) { L += o[i * 3]; a += o[i * 3 + 1]; b += o[i * 3 + 2]; C += chroma(o, i); }
    const n = list.length;
    return { L: L / n, a: a / n, b: b / n, C: C / n };
  }
  const turn = (x, y) => Math.atan2(x.a * y.b - x.b * y.a, x.a * y.a + x.b * y.b); // góc lệch màu
  /** Dải màu của tab Chỉnh gần nhất với một điểm ảnh. */
  function bandOf(d, i) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], mx = Math.max(r, g, b), k = mx - Math.min(r, g, b) || 1;
    const h = 60 * (mx === r ? ((g - b) / k + 6) % 6 : mx === g ? (b - r) / k + 2 : (r - g) / k + 4);
    const off = (x) => Math.min(Math.abs(h - x.hue), 360 - Math.abs(h - x.hue));
    return FL.HSL_BANDS.reduce((best, x) => (off(x) < off(best) ? x : best)).key;
  }

  /** Đọc ảnh mẫu. rgba: cỡ khoảng 400px để chi tiết nhỏ không bị trộn màu; tiny: cùng cỡ với ảnh đích (96px) để so sáng tối cho công bằng. */
  function read(rgba, tiny) {
    const o = toLab(rgba), t = tiny ? toLab(tiny) : o, n = o.length / 3, wheel = Array.from({ length: 24 }, () => ({ n: 0, L: 0, a: 0, b: 0, C: 0 }));
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const C = chroma(o, i);
      sum += C;
      if (C < COLORED) continue;
      const w = wheel[Math.floor((Math.atan2(o[i * 3 + 2], o[i * 3 + 1]) / TAU + 1) * 24) % 24];
      w.n++; w.L += o[i * 3]; w.a += o[i * 3 + 1]; w.b += o[i * 3 + 2]; w.C += C;
    }
    return { n, q: quantiles(t), grey: neutrals(t, greyness(t)), wheel: wheel.filter((w) => w.n), mono: sum / n < 0.008 };
  }

  /** Ghép một ảnh mẫu đã đọc với ảnh đích chưa chỉnh (RGBA nhỏ). Vùng màu lấy theo ảnh gốc nên không nhảy khi chỉnh. */
  function matcher(ref, base) {
    const O = toLab(base), n = O.length / 3, grey = greyness(O), groups = [], missing = [], byBand = {};
    if (!ref.mono) for (let i = 0; i < n; i++) if (chroma(O, i) >= COLORED) { const k = bandOf(base, i); (byBand[k] || (byBand[k] = [])).push(i); }
    for (const { key, label } of FL.HSL_BANDS) {
      const list = byBand[key];
      if (!list || list.length < n * 0.015) continue;
      // cụm màu gần góc màu nhất trong ảnh mẫu
      const me = mean(O, list), t = { L: 0, a: 0, b: 0, C: 0 };
      let w = 0;
      for (const h of ref.wheel) { const k = Math.exp(-((turn(me, h) * 180 / Math.PI / 28) ** 2)); w += k * h.n; for (const c of ['L', 'a', 'b', 'C']) t[c] += k * h[c]; }
      const share = w / ref.n;
      if (share < 0.01) { if (list.length > n * 0.04) missing.push(key); continue; }
      for (const c of ['L', 'a', 'b', 'C']) t[c] /= w;
      groups.push({ key, label, list, to: t, w: Math.min(1, list.length / n * 4) * Math.min(1, share * 12) });
    }
    const castW = (v, k) => Math.min(1, 12 * Math.min(v[0], ref.grey[k][0]));
    const castD = (v, k) => (v[1] - ref.grey[k][1]) ** 2 + (v[2] - ref.grey[k][2]) ** 2;

    /** Càng nhỏ càng giống; dùng để dò. */
    function loss(rgba) {
      const o = toLab(rgba);
      let s = 0;
      quantiles(o).forEach((v, i) => { s += QW[i] * (v - ref.q[i]) ** 2; });
      neutrals(o, grey).forEach((v, k) => { s += 45 * castW(v, k) * castD(v, k); });
      for (const g of groups) {
        const m = mean(o, g.list);
        s += g.w * (25 * m.C * g.to.C * turn(m, g.to) ** 2 + (m.C > g.to.C ? 2.5 : 5) * (m.C - g.to.C) ** 2 + 0.35 * (m.L - g.to.L) ** 2);
      }
      return s;
    }

    /** % giống từng mục: 100 là trùng, 0 là lệch từ mức "khác hẳn" trở lên (số cuối của mỗi pct). */
    function score(rgba) {
      const o = toLab(rgba), q = quantiles(o), rows = [], pct = (d, far) => Math.round(100 * Math.max(0, 1 - Math.abs(d) / far));
      const add = (id, name, p, w) => rows.push({ id, name, pct: p, w });
      add('contrast', 'Tương phản', pct((q[5] - q[1]) - (ref.q[5] - ref.q[1]), 0.5), 1);
      add('black', 'Vùng tối', pct(q[0] - ref.q[0], 0.3), 1);
      add('white', 'Vùng sáng', pct(q[6] - ref.q[6], 0.3), 1);
      let cw = 0, cd = 0;
      neutrals(o, grey).forEach((v, k) => { const w = castW(v, k); cw += w; cd += w * Math.sqrt(castD(v, k)); });
      if (cw > 0.25) add('cast', 'Ám màu', pct(cd / cw, 0.05), 1.5 * Math.min(1, cw)); // quá ít vùng trung tính thì số đo không đáng tin
      if (ref.mono) { let c = 0; for (let i = 0; i < n; i++) c += chroma(o, i); add('mono', 'Đen trắng', pct(c / n, 0.06), 3); }
      const all = groups.reduce((s, g) => s + g.w, 0);
      for (const g of groups) {
        const m = mean(o, g.list), hue = 2 * Math.sqrt(m.C * g.to.C) * Math.sin(Math.abs(turn(m, g.to)) / 2);
        add(g.key, g.label, pct(Math.hypot(hue, m.C - g.to.C, 0.4 * (m.L - g.to.L)), 0.15), 3 * g.w / all);
      }
      const W = rows.reduce((s, r) => s + r.w, 0);
      return { total: Math.round(rows.reduce((s, r) => s + r.pct * r.w, 0) / W), rows };
    }
    return { mono: ref.mono, groups, missing, loss, score, castWeight: neutrals(O, grey).reduce((s, v, k) => s + castW(v, k), 0) };
  }

  const copy = (v) => JSON.parse(JSON.stringify(v));
  /** Phần Chỉnh chưa đụng gì. */
  const blank = () => { const o = {}; for (const k of FL.PARTS.adjust) o[k] = copy(FL.DEFAULT_RECIPE[k]); return o; };
  // giới hạn mức kéo để không vỡ ảnh khi hai ảnh quá khác nhau
  const LIMIT = { exposure: 30, contrast: 30, highlights: 40, shadows: 40, fade: 20, temp: 40, tint: 25, saturation: 20, vibrance: 20, splitShadowAmt: 25, splitHighAmt: 25 };

  /** Dò từng thanh trượt với bước nhỏ dần. shot(recipe) trả về RGBA của ảnh đích sau khi chỉnh. */
  async function solve(m, shot) {
    const r = { ...FL.normalizeRecipe({ v: 2 }), ...blank() }, P = [];
    for (const [k, v] of Object.entries(LIMIT)) {
      if (m.mono && ['saturation', 'vibrance', 'temp', 'tint', 'splitShadowAmt', 'splitHighAmt'].includes(k)) continue;
      P.push({ get: () => r[k], set: (x) => { r[k] = x; }, lo: FL.RANGES[k][0] < 0 ? -v : 0, hi: v, step: 1 });
    }
    if (m.mono) r.saturation = -100;
    else for (const k of ['splitShadowHue', 'splitHighHue']) P.push({ get: () => r[k], set: (x) => { r[k] = (x + 360) % 360; }, lo: -360, hi: 720, step: 3, free: true });
    for (const g of m.groups) for (let j = 0; j < 3; j++) P.push({ get: () => r.hsl[g.key][j], set: (x) => { r.hsl[g.key][j] = x; }, lo: j === 2 ? -12 : -45, hi: j === 2 ? 25 : 45, step: 1 });
    const cost = () => m.loss(shot(r)) + P.reduce((s, p) => s + (p.free ? 0 : 0.03 * (p.get() / 100) ** 2), 0); // chỉnh ít nhất có thể
    let best = cost(), rest = Date.now();
    for (const step of [24, 12, 12, 6, 6, 3, 2]) for (const p of P) {
      if (Date.now() - rest > 40) { await new Promise((ok) => setTimeout(ok, 0)); rest = Date.now(); } // nhường cho giao diện
      for (const dir of [1, -1]) {
        let moved = false;
        for (let k = 0; k < 3; k++) {
          const old = p.get(), next = Math.max(p.lo, Math.min(p.hi, old + dir * step * p.step));
          if (next === old) break;
          p.set(next);
          const c = cost();
          if (c >= best - 1e-7) { p.set(old); break; }
          best = c; moved = true;
        }
        if (moved) break;
      }
    }
    const out = {};
    for (const k of FL.PARTS.adjust) out[k] = r[k];
    return copy(out);
  }

  const HUES = ['splitShadowHue', 'splitHighHue'];
  const each = (a, f) => { // chạy trên mọi số của phần Chỉnh, kể cả từng màu
    const o = {};
    for (const k of FL.PARTS.adjust) {
      if (k === 'curve') { o.curve = copy(a.curve); continue; } // đường cong không dò được, giữ nguyên
      if (k !== 'hsl') { o[k] = f(a[k], (x) => x[k], FL.RANGES[k], HUES.includes(k)); continue; }
      o.hsl = {};
      for (const b of FL.HSL_BANDS) o.hsl[b.key] = a.hsl[b.key].map((v, j) => f(v, (x) => x.hsl[b.key][j], [-100, 100], false));
    }
    return o;
  };
  /** Phần Chỉnh ở mức giống amt (0..100). Góc màu tách tông giữ nguyên vì lượng đã giảm theo. */
  const at = (full, amt) => each(full, (v, _, __, hue) => (hue ? v : Math.round(v * amt / 100) || 0));
  /** Đổi nền từ from sang to, giữ phần user tự chỉnh thêm trong now. */
  const move = (now, from, to) => each(now, (v, pick, range, hue) => (hue ? (pick(from) === v ? pick(to) : v) : Math.max(range[0], Math.min(range[1], v - pick(from) + pick(to)))));

  FL.look = { read, matcher, solve, blank, at, move };
  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
