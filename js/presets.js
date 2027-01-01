/* Film Lab — công thức (recipe), preset và các hàm thuần. Không đụng DOM. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});

  FL.HSL_BANDS = [
    { key: 'red', label: 'Đỏ', hue: 0 },
    { key: 'orange', label: 'Cam', hue: 30 },
    { key: 'yellow', label: 'Vàng', hue: 60 },
    { key: 'green', label: 'Lục', hue: 120 },
    { key: 'aqua', label: 'Lam nhạt', hue: 180 },
    { key: 'blue', label: 'Lam', hue: 225 },
    { key: 'purple', label: 'Tím', hue: 275 },
    { key: 'magenta', label: 'Hồng tím', hue: 320 },
  ];

  const hslDefault = () => {
    const o = {};
    for (const b of FL.HSL_BANDS) o[b.key] = [0, 0, 0];
    return o;
  };

  FL.DEFAULT_RECIPE = {
    v: 2, // 2: filter và phần chỉnh tay tách riêng
    preset: 'none', strength: 100, lut: '', // lut: mã của LUT đã nhập, chỉ dùng khi preset là none
    exposure: 0, contrast: 0, highlights: 0, shadows: 0, fade: 0,
    temp: 0, tint: 0, saturation: 0, vibrance: 0, density: 0, burn: 0,
    whites: 0, blacks: 0, clarity: 0, dehaze: 0, sharp: 0,
    curve: { m: [], r: [], g: [], b: [] }, // điểm [x, y] 0..255 của đường chung và từng kênh; rỗng là đường thẳng
    hsl: hslDefault(),
    splitShadowHue: 220, splitShadowAmt: 0, splitHighHue: 40, splitHighAmt: 0,
    grainAmt: 0, grainSize: 30, grainRough: 50,
    texType: 'none', texAmt: 50, texScale: 50, texBlend: 'overlay',
    halAmt: 0, halThreshold: 70, halSpread: 50,
    vignette: 0, dust: 0,
    soft: 0, aberr: 0, flash: 0, leak: 0, lofi: 0, seed: 0, // ống kính, đèn, lọt sáng; seed: vị trí hạt, bụi, vệt sáng
    blurType: 'none', blurAmt: 40, blurAngle: 20, blurTrail: 40, blurKeep: 0, blurX: 50, blurY: 45, // nét mờ khi chụp
    lightType: 'none', lightAmt: 60, lightWarm: 0, lightHue: 330, lightHue2: 205, lightSat: 60, lightSize: 50, lightSoft: 80, lightDark: 0, // đánh đèn
    lightX: 30, lightY: 30, lightX2: 80, lightY2: 40, // vị trí đèn theo % ảnh, gốc trên trái; đèn 2 chỉ dùng cho kiểu hai đèn
    cam: 'none',
    frameAspect: 'none', frameFill: 'blur', frameColor: '#ffffff', framePad: 0,
    frameStyle: 'none', frameFit: 'cover', frameShift: 0, frameText: '', frameExif: 'on',
    stampFmt: 'none', stampColor: 'orange', stampPos: 'br', stampDate: '', // stampDate rỗng: ngày chụp của từng ảnh
  };

  const S = [-100, 100], U = [0, 100], H = [0, 360];
  FL.RANGES = {
    strength: U,
    exposure: S, contrast: S, highlights: S, shadows: S, fade: U,
    temp: S, tint: S, saturation: S, vibrance: S, density: U, burn: U,
    whites: S, blacks: S, clarity: S, dehaze: S, sharp: U,
    splitShadowHue: H, splitShadowAmt: U, splitHighHue: H, splitHighAmt: U,
    grainAmt: U, grainSize: U, grainRough: U,
    texAmt: U, texScale: U,
    halAmt: U, halThreshold: U, halSpread: U,
    vignette: U, dust: U, soft: U, aberr: U, flash: U, leak: U, lofi: U, seed: [0, 999],
    blurAmt: U, blurAngle: [0, 360], blurTrail: U, blurKeep: U, blurX: U, blurY: U,
    lightAmt: U, lightWarm: S, lightHue: H, lightHue2: H, lightSat: U, lightSize: U, lightSoft: U, lightDark: U, lightX: U, lightY: U, lightX2: U, lightY2: U,
    framePad: [0, 30], frameShift: S,
  };

  FL.ENUMS = {
    lightType: ['none', 'candle', 'tungsten', 'golden', 'softbox', 'moon', 'pink', 'blue', 'duo'],
    blurType: ['none', 'shake', 'ghost', 'zoom', 'spin', 'soft', 'dream'],
    texType: ['none', 'linen', 'canvas', 'paper'],
    texBlend: ['overlay', 'softlight', 'multiply'],
    frameAspect: ['none', '1:1', '3:4', '4:3', '4:5', '9:16', '16:9', '9:19'],
    frameFill: ['color', 'blur', 'gradient'],
    frameStyle: ['none', 'white', 'caption', 'mini', 'square', 'wide', 'classic', 'film', 'film120', 'slide'],
    frameFit: ['cover', 'contain'],
    frameExif: ['on', 'off'],
    stampFmt: ['none', 'dmy', 'ymd', 'time'],
    stampColor: ['orange', 'red', 'green', 'white'],
    stampPos: ['br', 'bl', 'tr', 'tl'],
  };

  FL.COLORS = ['frameColor'];

  /* Khung, nền và dấu ngày là một phần riêng, không thuộc về màu film: đổi preset không đụng tới. */
  FL.FRAME_KEYS = ['frameAspect', 'frameFill', 'frameColor', 'framePad', 'frameStyle', 'frameFit', 'frameShift', 'frameText', 'frameExif',
    'stampFmt', 'stampColor', 'stampPos', 'stampDate'];

  /* Các lớp độc lập của một công thức. Filter chỉ mang màu; đổi filter không đụng hai lớp kia. */
  FL.PARTS = {
    filter: ['preset', 'strength', 'lut'],
    adjust: ['exposure', 'contrast', 'highlights', 'shadows', 'fade', 'temp', 'tint', 'saturation', 'vibrance', 'density', 'burn', 'hsl', 'whites', 'blacks', 'clarity', 'dehaze', 'sharp', 'curve',
      'splitShadowHue', 'splitShadowAmt', 'splitHighHue', 'splitHighAmt'],
    texture: ['grainAmt', 'grainSize', 'grainRough', 'texType', 'texAmt', 'texScale', 'texBlend',
      'halAmt', 'halThreshold', 'halSpread', 'vignette', 'dust', 'soft', 'aberr', 'flash', 'leak', 'lofi', 'seed'],
    blur: ['blurType', 'blurAmt', 'blurAngle', 'blurTrail', 'blurKeep', 'blurX', 'blurY'],
    light: ['lightType', 'lightAmt', 'lightWarm', 'lightHue', 'lightHue2', 'lightSat', 'lightSize', 'lightSoft', 'lightDark', 'lightX', 'lightY', 'lightX2', 'lightY2'],
    camera: ['cam'],
  };
  const copy = (v) => JSON.parse(JSON.stringify(v));
  FL.keysChanged = (r, keys) => keys.some((k) => JSON.stringify(r[k]) !== JSON.stringify(FL.DEFAULT_RECIPE[k]));
  FL.resetKeys = (r, keys) => { for (const k of keys) r[k] = copy(FL.DEFAULT_RECIPE[k]); };

  /* Đánh đèn. hue: đèn màu, chọn bằng Màu đèn thay cho Ấm / lạnh. set: phần khác mặc định. */
  FL.LIGHTS = {
    candle: { name: 'Nến', note: 'Quầng nhỏ, cam đậm, xung quanh tối', set: { lightWarm: 100, lightAmt: 60, lightSat: 75, lightSize: 35, lightSoft: 95, lightDark: 35, lightX: 35, lightY: 60 } },
    tungsten: { name: 'Đèn vàng', note: 'Đèn bàn, đèn quán: vàng ấm từ trên xuống', set: { lightWarm: 60, lightSat: 65, lightSize: 55, lightDark: 15, lightX: 50, lightY: 20 } },
    golden: { name: 'Nắng chiều', note: 'Nắng xiên, rộng và ấm từ một bên', set: { lightWarm: 45, lightAmt: 55, lightSat: 70, lightSize: 85, lightSoft: 100, lightX: 5, lightY: 25 } },
    softbox: { name: 'Softbox', note: 'Đèn studio trắng, dịu, màu trung thực', set: { lightSize: 60, lightSoft: 100, lightX: 35, lightY: 30 } },
    moon: { name: 'Ánh trăng', note: 'Lạnh và nhẹ, xung quanh chìm xuống', set: { lightWarm: -80, lightAmt: 40, lightSat: 65, lightSize: 75, lightSoft: 100, lightDark: 40, lightX: 70, lightY: 10 } },
    pink: { name: 'Neon hồng', note: 'Biển đèn hồng hắt từ một bên', hue: true, set: { lightHue: 330, lightSat: 85, lightX: 15, lightY: 40, lightSize: 60, lightDark: 25 } },
    blue: { name: 'Neon xanh', note: 'Biển đèn xanh hắt từ một bên', hue: true, set: { lightHue: 205, lightSat: 85, lightX: 85, lightY: 40, lightSize: 60, lightDark: 25 } },
    duo: { name: 'Hồng + xanh', note: 'Hai đèn màu từ hai bên', hue: true, two: true, set: { lightHue: 330, lightHue2: 205, lightSat: 90, lightX: 10, lightY: 40, lightX2: 90, lightY2: 40, lightSize: 55, lightDark: 25 } },
  };
  /** Chọn loại đèn: lấy trọn bộ thông số của loại đó. 'none' là tắt đèn. */
  FL.setLight = function (r, id) {
    FL.resetKeys(r, FL.PARTS.light);
    if (FL.LIGHTS[id]) Object.assign(r, { lightType: id }, FL.LIGHTS[id].set);
  };
  const hueRgb = (h) => [5, 3, 1].map((n) => { const k = (n + h / 60) % 6; return 1 - 0.9 * Math.max(0, Math.min(k, 4 - k, 1)); });
  const warmRgb = (w) => (w < 0 ? [0.42, 0.66, 1] : [1, 0.56, 0.2]).map((v) => 1 + (v - 1) * Math.abs(w) / 100);
  /** Các đèn đang bật: màu 0..1 và vị trí 0..1 (gốc trên trái). */
  FL.lamps = function (r) {
    const L = FL.LIGHTS[r.lightType];
    if (!L) return [];
    const out = [{ rgb: L.hue ? hueRgb(r.lightHue) : warmRgb(r.lightWarm), x: r.lightX / 100, y: r.lightY / 100 }];
    if (L.two) out.push({ rgb: hueRgb(r.lightHue2), x: r.lightX2 / 100, y: r.lightY2 / 100 });
    return out;
  };
  FL.presetById = (id) => FL.PRESETS.find((p) => p.id === id) || null;
  /** Hạt, quầng, chất liệu đi kèm một filter; chỉ áp khi user bấm. */
  FL.presetTexture = function (p) {
    const full = FL.normalizeRecipe(p.recipe), out = {};
    for (const k of FL.PARTS.texture) if (k !== 'seed') out[k] = full[k];
    return out;
  };

  const ADD_KEYS = ['exposure', 'contrast', 'highlights', 'shadows', 'fade', 'temp', 'tint', 'vibrance', 'density', 'burn'];
  /** Gộp filter (theo cường độ) với phần chỉnh tay thành thông số để vẽ. */
  FL.effective = function (r) {
    const p = FL.presetById(r.preset), f = p ? p.recipe : {}, k = r.strength / 100;
    const out = { ...r, hsl: {} };
    for (const key of ADD_KEYS) out[key] = r[key] + (f[key] || 0) * k;
    out.lut = p ? '' : r.lut;
    out.fade = Math.min(100, out.fade);
    out.density = Math.min(100, out.density);
    out.burn = Math.min(100, out.burn);
    out.mix = p && p.mix ? p.mix.map((v, i) => (i % 4 ? 0 : 1) * (1 - k) + v * k) : null; // ma trận đảo màu, chỉ vài filter có
    // nhân thay vì cộng: filter đen trắng vẫn đen trắng dù kéo bão hòa
    out.saturation = ((1 + (f.saturation || 0) / 100 * k) * (1 + r.saturation / 100) - 1) * 100;
    for (const b of FL.HSL_BANDS) out.hsl[b.key] = r.hsl[b.key].map((v, i) => v + ((f.hsl && f.hsl[b.key]) || [0, 0, 0])[i] * k);
    const d = FL.DEFAULT_RECIPE, hue = (key) => (f[key] === undefined ? d[key] : f[key]);
    out.splitShadow = [[r.splitShadowHue, r.splitShadowAmt], [hue('splitShadowHue'), (f.splitShadowAmt || 0) * k]];
    out.splitHigh = [[r.splitHighHue, r.splitHighAmt], [hue('splitHighHue'), (f.splitHighAmt || 0) * k]];
    return out;
  };

  /** Công thức lưu từ bản cũ gộp sẵn filter vào thanh trượt: trừ phần filter ra để ảnh không bị áp hai lần. */
  function migrate(src) {
    if (src.v === 2 || typeof src.preset !== 'string') return src;
    const p = FL.presetById(src.preset), f = p ? p.recipe : {}, d = FL.DEFAULT_RECIPE;
    const k = p ? 1 : (Number.isFinite(src.strength) ? src.strength / 100 : 1);
    const num = (v) => (Number.isFinite(v) ? v : 0);
    const out = { ...src, hsl: {} };
    for (const key of [...ADD_KEYS, 'splitShadowAmt', 'splitHighAmt']) out[key] = (num(src[key]) - (f[key] || 0)) * k;
    const fs = (f.saturation || 0) / 100;
    out.saturation = fs <= -1 ? 0 : ((1 + num(src.saturation) / 100) / (1 + fs) - 1) * 100 * k;
    for (const b of FL.HSL_BANDS) {
      const a = (src.hsl && src.hsl[b.key]) || [], g = (f.hsl && f.hsl[b.key]) || [0, 0, 0];
      out.hsl[b.key] = g.map((v, i) => (num(a[i]) - v) * k);
    }
    if (!p) { out.preset = d.preset; out.strength = d.strength; }
    return out;
  }

  const clampNum = (v, range, fallback) => {
    const n = typeof v === 'number' ? v : parseFloat(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(range[1], Math.max(range[0], Math.round(n)));
  };

  const CURVE_MAX = 32;
  /** Điểm hợp lệ, xếp theo x, mỗi x một điểm. Đường thẳng thì trả về rỗng. */
  FL.curvePoints = function (list) {
    const seen = new Set(), out = [];
    for (const p of Array.isArray(list) ? list : []) {
      if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
      const [x, y] = p.slice(0, 2).map((v) => Math.min(255, Math.max(0, Math.round(v))));
      if (!seen.has(x) && out.length < CURVE_MAX) { seen.add(x); out.push([x, y]); }
    }
    out.sort((a, b) => a[0] - b[0]);
    return out.length < 2 || out.every(([x, y]) => x === y) ? [] : out;
  };
  /** Hàm nội suy trơn qua các điểm, không dội quá hai đầu mỗi đoạn (Fritsch-Carlson). */
  FL.curveFn = function (pts) {
    const n = pts.length;
    if (n < 2) return (x) => x;
    const d = [], m = [];
    for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
    for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]));
    return (x) => {
      if (x <= pts[0][0]) return pts[0][1];
      if (x >= pts[n - 1][0]) return pts[n - 1][1];
      let i = 0;
      while (x > pts[i + 1][0]) i++;
      const h = pts[i + 1][0] - pts[i][0], t = (x - pts[i][0]) / h, t2 = t * t, t3 = t2 * t;
      return pts[i][1] * (2 * t3 - 3 * t2 + 1) + m[i] * h * (t3 - 2 * t2 + t) + pts[i + 1][1] * (3 * t2 - 2 * t3) + m[i + 1] * h * (t3 - t2);
    };
  };
  /** Bảng 256 mức gộp Trắng, Đen, đường chung và từng kênh: [đỏ, lục, lam, chung] 0..1. null khi không chỉnh gì. */
  FL.curveTable = function (r) {
    const c = r.curve, on = [c.m, c.r, c.g, c.b].some((p) => p.length);
    if (!on && !r.whites && !r.blacks) return null;
    const [fm, ...ch] = [c.m, c.r, c.g, c.b].map(FL.curveFn), out = new Float32Array(1024), w = r.whites / 100, b = r.blacks / 100;
    for (let i = 0; i < 256; i++) {
      const x = i / 255, t = Math.min(1, Math.max(0, (x - 0.3) / 0.7)), s = t * t * (3 - 2 * t);
      const y = Math.min(1, Math.max(0, x * (1 + 0.25 * w * s) + 0.12 * b * (1 - x) ** 4)), v = Math.min(255, Math.max(0, fm(y * 255)));
      ch.forEach((f, j) => { out[i * 4 + j] = Math.min(1, Math.max(0, f(v) / 255)); });
      out[i * 4 + 3] = v / 255;
    }
    return out;
  };

  /** Trả về recipe đầy đủ và hợp lệ từ bất kỳ input nào. */
  FL.normalizeRecipe = function (input) {
    const src = migrate((input && typeof input === 'object' && !Array.isArray(input)) ? input : {});
    const d = FL.DEFAULT_RECIPE;
    const out = { v: 2 };
    out.preset = typeof src.preset === 'string' ? src.preset : d.preset;
    for (const k of Object.keys(FL.RANGES)) out[k] = clampNum(src[k], FL.RANGES[k], d[k]);
    for (const k of Object.keys(FL.ENUMS)) out[k] = FL.ENUMS[k].includes(src[k]) ? src[k] : d[k];
    for (const k of FL.COLORS) out[k] = (typeof src[k] === 'string' && /^#[0-9a-f]{6}$/i.test(src[k])) ? src[k].toLowerCase() : d[k];
    out.frameText = typeof src.frameText === 'string' ? src.frameText.replace(/\s+/g, ' ').slice(0, 60) : d.frameText;
    out.stampDate = typeof src.stampDate === 'string' && /^\d{4}-\d\d-\d\d( \d\d:\d\d)?$/.test(src.stampDate) ? src.stampDate : d.stampDate;
    out.cam = typeof src.cam === 'string' ? src.cam : d.cam;
    out.lut = typeof src.lut === 'string' && /^[0-9a-f]{32}$/.test(src.lut) ? src.lut : d.lut;
    const cv = (src.curve && typeof src.curve === 'object') ? src.curve : {};
    out.curve = {};
    for (const k of ['m', 'r', 'g', 'b']) out.curve[k] = FL.curvePoints(cv[k]);
    out.hsl = hslDefault();
    const h = (src.hsl && typeof src.hsl === 'object') ? src.hsl : {};
    for (const b of FL.HSL_BANDS) {
      const a = Array.isArray(h[b.key]) ? h[b.key] : [];
      out.hsl[b.key] = [0, 1, 2].map((i) => clampNum(a[i], S, 0));
    }
    // giữ đúng thứ tự khoá của DEFAULT_RECIPE để so sánh và xuất JSON ổn định
    const ordered = {};
    for (const k of Object.keys(d)) ordered[k] = out[k];
    return ordered;
  };

  /** "IMG 01.JPG" + "webp" -> "IMG 01_film.webp". Hậu tố _film bảo đảm không đè ảnh gốc. */
  FL.outName = function (fileName, ext) {
    const i = fileName.lastIndexOf('.');
    const base = i > 0 ? fileName.slice(0, i) : fileName;
    return `${base}_film.${ext}`;
  };

  /** Đánh số tên trùng (không phân biệt hoa thường, vì Windows coi là một file). */
  FL.uniqueNames = function (names) {
    const seen = new Map();
    return names.map((n) => {
      const key = n.toLowerCase();
      const count = (seen.get(key) || 0) + 1;
      seen.set(key, count);
      if (count === 1) return n;
      const i = n.lastIndexOf('.');
      return i > 0 ? `${n.slice(0, i)}_${count}${n.slice(i)}` : `${n}_${count}`;
    });
  };

  /* also: filter ở nhóm khác nhưng cũng hợp tình huống này. */
  FL.PRESET_CATS = [
    { id: 'skin', name: 'Nịnh da', also: ['portra', 'portra160', 'korea', 'reala', 'instant', 'ccdwarm', 'cine400d'] },
    { id: 'out', name: 'Ngoài trời', also: ['gold', 'ektar', 'fuji400h', 'velvia', 'kodachrome'] },
    { id: 'food', name: 'Đồ ăn', also: ['ultramax', 'nostalgic'] },
    { id: 'burn', name: 'Cháy sáng', also: ['japan'] },
    { id: 'dark', name: 'Thiếu sáng', also: ['cinestill', 'portra800', 'vision500t', 'y2kflash', 'ccdnight', 'delta3200'] },
    { id: 'retro', name: 'Retro', also: ['vintage', 'hongkong', 'kodachrome', 'polaroid', 'colorplus'] },
    { id: 'neg', name: 'Film âm bản màu' },
    { id: 'slide', name: 'Film dương bản' },
    { id: 'cine', name: 'Điện ảnh' },
    { id: 'digi', name: 'Lấy liền, digicam' },
    { id: 'bw', name: 'Đen trắng' },
    { id: 'style', name: 'Phong cách' },
  ];

  /* Preset mô phỏng theo cảm quan từng loại film, không phải bản đo từ film thật.
     recipe chỉ khai phần khác mặc định. */
  FL.PRESETS = [
    // ---- Film âm bản màu ----
    { id: 'portra', cat: 'neg', name: 'Portra 400', recipe: {
      exposure: 6, contrast: -8, highlights: -15, shadows: 12, fade: 10, temp: 8, tint: 3,
      saturation: -6, vibrance: 10,
      hsl: { orange: [-4, 6, 6], green: [10, -22, -4], blue: [-8, -12, 0] },
      splitShadowHue: 190, splitShadowAmt: 8, splitHighHue: 38, splitHighAmt: 12,
      grainAmt: 18, grainSize: 30, halAmt: 12 } },
    { id: 'portra160', cat: 'neg', name: 'Portra 160', recipe: {
      exposure: 8, contrast: -12, highlights: -18, shadows: 14, fade: 8, temp: 5, tint: 2,
      saturation: -10, vibrance: 8,
      hsl: { orange: [-3, 4, 8], green: [8, -20, 0], blue: [-6, -14, 4] },
      splitShadowHue: 195, splitShadowAmt: 6, splitHighHue: 40, splitHighAmt: 10,
      grainAmt: 10, grainSize: 22, halAmt: 8 } },
    { id: 'portra800', cat: 'neg', name: 'Portra 800', recipe: {
      exposure: 5, contrast: 4, highlights: -12, shadows: 10, fade: 12, temp: 12, tint: 4,
      saturation: 0, vibrance: 12,
      hsl: { orange: [-4, 10, 4], red: [0, 8, 0], green: [10, -18, -6], blue: [-8, -8, -4] },
      splitShadowHue: 200, splitShadowAmt: 10, splitHighHue: 36, splitHighAmt: 14,
      grainAmt: 30, grainSize: 42, halAmt: 18 } },
    { id: 'gold', cat: 'neg', name: 'Kodak Gold 200', recipe: {
      exposure: 4, contrast: 10, highlights: -8, shadows: 4, fade: 6, temp: 22, tint: 4,
      saturation: 8, vibrance: 8,
      hsl: { yellow: [-6, 14, 4], orange: [0, 10, 2], green: [12, -10, -6], blue: [-6, -8, -4] },
      splitShadowHue: 30, splitShadowAmt: 6, splitHighHue: 45, splitHighAmt: 16,
      grainAmt: 22, grainSize: 35, halAmt: 15 } },
    { id: 'colorplus', cat: 'neg', name: 'ColorPlus 200', recipe: {
      exposure: 3, contrast: 6, highlights: -10, shadows: 8, fade: 14, temp: 16, tint: 8,
      saturation: 4, vibrance: 6,
      hsl: { red: [4, 12, 0], yellow: [-8, 8, 2], green: [14, -14, -8], blue: [-4, -10, -2] },
      splitShadowHue: 20, splitShadowAmt: 10, splitHighHue: 44, splitHighAmt: 12,
      grainAmt: 26, grainSize: 38, halAmt: 14 } },
    { id: 'ultramax', cat: 'neg', name: 'Ultramax 400', recipe: {
      exposure: 2, contrast: 14, highlights: -6, shadows: 2, fade: 5, temp: 12, tint: 2,
      saturation: 14, vibrance: 10,
      hsl: { red: [0, 12, -2], yellow: [-4, 10, 0], blue: [-4, 10, -6], green: [8, 4, -6] },
      splitShadowHue: 215, splitShadowAmt: 6, splitHighHue: 42, splitHighAmt: 10,
      grainAmt: 28, grainSize: 40, halAmt: 12 } },
    { id: 'ektar', cat: 'neg', name: 'Ektar 100', recipe: {
      contrast: 20, highlights: -6, shadows: -6, temp: 4, saturation: 18, vibrance: 14,
      hsl: { red: [0, 12, -4], blue: [-4, 18, -8], green: [4, 8, -4] },
      grainAmt: 8, grainSize: 20 } },
    { id: 'fuji400h', cat: 'neg', name: 'Fuji 400H', recipe: {
      exposure: 8, contrast: -10, highlights: -18, shadows: 14, fade: 12, temp: -6, tint: -8,
      saturation: -8, vibrance: 6,
      hsl: { green: [18, -12, 6], aqua: [-8, 10, 4], orange: [2, -4, 6], blue: [6, -6, 4] },
      splitShadowHue: 165, splitShadowAmt: 12, splitHighHue: 55, splitHighAmt: 6,
      grainAmt: 16, grainSize: 30, halAmt: 8 } },
    { id: 'superia', cat: 'neg', name: 'Fuji Superia 400', recipe: {
      contrast: 12, highlights: -10, shadows: 6, fade: 5, temp: -4, tint: -12,
      saturation: 6, vibrance: 10,
      hsl: { green: [8, 14, -6], red: [4, 10, -2], blue: [-10, 6, -6], magenta: [0, -10, 0] },
      splitShadowHue: 150, splitShadowAmt: 10, splitHighHue: 40, splitHighAmt: 6,
      grainAmt: 26, grainSize: 40, halAmt: 10 } },
    { id: 'c200', cat: 'neg', name: 'Fuji C200', recipe: {
      exposure: 4, contrast: 4, highlights: -12, shadows: 10, fade: 10, temp: -2, tint: -6,
      saturation: 2, vibrance: 8,
      hsl: { green: [12, 6, 0], aqua: [-6, 12, 0], orange: [0, 4, 4], blue: [-6, 4, 0] },
      splitShadowHue: 160, splitShadowAmt: 8, splitHighHue: 50, splitHighAmt: 8,
      grainAmt: 20, grainSize: 34, halAmt: 10 } },
    { id: 'agfa', cat: 'neg', name: 'Agfa Vista 200', recipe: {
      exposure: 2, contrast: 12, highlights: -6, shadows: 4, fade: 6, temp: 8, tint: 6,
      saturation: 12, vibrance: 8,
      hsl: { red: [2, 18, -2], orange: [2, 8, 0], blue: [-10, 8, -4], green: [6, -6, -6] },
      splitShadowHue: 235, splitShadowAmt: 8, splitHighHue: 35, splitHighAmt: 10,
      grainAmt: 22, grainSize: 36, halAmt: 10 } },
    { id: 'classicneg', cat: 'neg', name: 'Classic Neg', recipe: {
      exposure: 4, contrast: 16, highlights: -12, fade: 5, temp: 2, saturation: -4, vibrance: 8,
      hsl: { red: [-4, 8, -4], orange: [-4, 2, 2], yellow: [-6, -6, 0], green: [16, -14, -10], aqua: [-6, 4, -4], blue: [-12, -4, -8] },
      splitShadowHue: 170, splitShadowAmt: 18, splitHighHue: 330, splitHighAmt: 8,
      grainAmt: 26, grainSize: 42, halAmt: 10 } },
    { id: 'nostalgic', cat: 'neg', name: 'Nostalgic Neg', recipe: {
      exposure: 4, contrast: 8, highlights: -18, shadows: -6, fade: 10, temp: 5, tint: 2, saturation: 2, vibrance: 6,
      hsl: { red: [4, 8, -2], orange: [2, 6, 0], yellow: [-10, 6, 2], green: [-8, -14, -6], blue: [-8, -18, -4] },
      splitShadowHue: 32, splitShadowAmt: 14, splitHighHue: 42, splitHighAmt: 20,
      grainAmt: 16, grainSize: 30, halAmt: 12 } },
    { id: 'reala', cat: 'neg', name: 'Reala Ace', recipe: {
      exposure: 2, contrast: 10, highlights: 2, shadows: 4, fade: 2, tint: -1, saturation: -8, vibrance: 14, density: 12,
      hsl: { orange: [0, 0, 4], yellow: [2, -4, 0], green: [4, -6, 0], blue: [-2, -4, -2], purple: [0, -4, 0] },
      splitShadowHue: 200, splitShadowAmt: 3,
      grainAmt: 10, grainSize: 24 } },
    { id: 'phoenix', cat: 'neg', name: 'Phoenix 200', recipe: {
      exposure: 2, contrast: 24, highlights: -4, shadows: -14, temp: 8, tint: -8, saturation: 14, vibrance: 4,
      hsl: { red: [-4, 14, -4], orange: [-6, 4, 0], yellow: [-8, 10, 0], green: [14, 18, -10], blue: [-14, 16, -10] },
      splitShadowHue: 165, splitShadowAmt: 14, splitHighHue: 40, splitHighAmt: 10,
      grainAmt: 44, grainSize: 50, grainRough: 65, halAmt: 42, halThreshold: 68, halSpread: 50 } },

    // ---- Film dương bản ----
    { id: 'classicchrome', cat: 'slide', name: 'Classic Chrome', recipe: {
      contrast: 14, highlights: -8, shadows: -8, fade: 3, tint: -4, saturation: -18, vibrance: 4,
      hsl: { red: [2, -6, -4], orange: [2, -4, 0], green: [10, -20, -8], aqua: [-8, -10, -4], blue: [-10, -14, -10], purple: [0, -20, 0], magenta: [0, -30, 0] },
      splitShadowHue: 215, splitShadowAmt: 10, splitHighHue: 45, splitHighAmt: 4,
      grainAmt: 10, grainSize: 24 } },
    { id: 'velvia', cat: 'slide', name: 'Velvia 50', recipe: {
      contrast: 28, highlights: -4, shadows: -12, temp: 2, tint: 4, saturation: 28, vibrance: 16,
      hsl: { green: [6, 20, -8], blue: [-6, 22, -10], red: [0, 14, -4], magenta: [0, 10, 0] },
      grainAmt: 6, grainSize: 18, vignette: 8 } },
    { id: 'provia', cat: 'slide', name: 'Provia 100F', recipe: {
      contrast: 16, highlights: -6, shadows: -4, temp: -4, saturation: 10, vibrance: 10,
      hsl: { blue: [-4, 12, -4], green: [4, 6, -2] },
      splitShadowHue: 220, splitShadowAmt: 5,
      grainAmt: 6, grainSize: 18 } },
    { id: 'kodachrome', cat: 'slide', name: 'Kodachrome 64', recipe: {
      contrast: 24, highlights: -8, shadows: -10, fade: 3, temp: 10, tint: 2,
      saturation: 12, vibrance: 6,
      hsl: { red: [-2, 22, -6], yellow: [-6, 10, 2], blue: [-8, 14, -14], green: [10, -8, -10] },
      splitShadowHue: 225, splitShadowAmt: 8, splitHighHue: 42, splitHighAmt: 8,
      grainAmt: 12, grainSize: 24, vignette: 12 } },
    { id: 'ektachrome', cat: 'slide', name: 'Ektachrome E100', recipe: {
      contrast: 14, highlights: -4, shadows: -2, temp: -10, tint: -2, saturation: 8, vibrance: 10,
      hsl: { blue: [0, 14, -4], aqua: [-4, 10, 0], orange: [0, -4, 2] },
      splitShadowHue: 215, splitShadowAmt: 10, splitHighHue: 200, splitHighAmt: 4,
      grainAmt: 8, grainSize: 20 } },

    // ---- Điện ảnh ----
    { id: 'cinestill', cat: 'cine', name: 'CineStill 800T', recipe: {
      exposure: 4, contrast: 8, highlights: -12, shadows: 10, fade: 8, temp: -28, tint: 6,
      saturation: 4, vibrance: 8,
      hsl: { orange: [-6, 14, 0], red: [0, 16, 0], aqua: [-6, 10, -4], blue: [0, 6, -8] },
      splitShadowHue: 200, splitShadowAmt: 16, splitHighHue: 20, splitHighAmt: 8,
      grainAmt: 32, grainSize: 45, halAmt: 60, halThreshold: 62, halSpread: 60 } },
    { id: 'cine50d', cat: 'cine', name: 'CineStill 50D', recipe: {
      exposure: 4, contrast: 6, highlights: -14, shadows: 8, fade: 6, temp: 6, tint: 2,
      saturation: 4, vibrance: 10,
      hsl: { orange: [-4, 8, 2], blue: [-6, 8, -4], green: [8, -8, -2] },
      splitShadowHue: 205, splitShadowAmt: 8, splitHighHue: 38, splitHighAmt: 10,
      grainAmt: 10, grainSize: 22, halAmt: 35, halThreshold: 70, halSpread: 50 } },
    { id: 'vision500t', cat: 'cine', name: 'Vision3 500T', recipe: {
      exposure: 2, contrast: -6, highlights: -20, shadows: 16, fade: 14, temp: -14, tint: 2,
      saturation: -6, vibrance: 10,
      hsl: { orange: [-4, 12, 0], aqua: [-8, 6, -4], blue: [4, -6, -6], green: [10, -18, -6] },
      splitShadowHue: 195, splitShadowAmt: 18, splitHighHue: 32, splitHighAmt: 10,
      grainAmt: 24, grainSize: 40, halAmt: 22, vignette: 10 } },
    { id: 'vision250d', cat: 'cine', name: 'Vision3 250D', recipe: {
      exposure: 4, contrast: -4, highlights: -18, shadows: 14, fade: 10, temp: 8, tint: 0,
      saturation: -4, vibrance: 12,
      hsl: { orange: [-4, 10, 2], green: [10, -16, -4], blue: [-10, -4, -6] },
      splitShadowHue: 190, splitShadowAmt: 12, splitHighHue: 40, splitHighAmt: 12,
      grainAmt: 16, grainSize: 32, halAmt: 16, vignette: 8 } },
    { id: 'tealorange', cat: 'cine', name: 'Teal & Orange', recipe: {
      contrast: 14, highlights: -12, shadows: 6, fade: 6, temp: 4, saturation: 2, vibrance: 14,
      hsl: { orange: [-4, 18, 2], yellow: [-12, -6, 0], green: [30, -30, -8], aqua: [-6, 14, -6], blue: [-22, 6, -8] },
      splitShadowHue: 185, splitShadowAmt: 24, splitHighHue: 34, splitHighAmt: 16,
      grainAmt: 12, grainSize: 30, vignette: 14 } },
    { id: 'eterna', cat: 'cine', name: 'Eterna', recipe: {
      contrast: -18, highlights: -18, shadows: 10, fade: 8, tint: -2, saturation: -20, vibrance: 4, density: 10,
      hsl: { green: [8, -12, -4], blue: [-6, -8, -2] },
      splitShadowHue: 195, splitShadowAmt: 8, grainAmt: 10, grainSize: 28 } },
    { id: 'bleach', cat: 'cine', name: 'Bleach Bypass', recipe: {
      exposure: 2, contrast: 36, highlights: -6, shadows: -14, temp: -6, saturation: -52, density: 0,
      hsl: { orange: [0, 8, 0] },
      splitShadowHue: 210, splitShadowAmt: 8, grainAmt: 30, grainSize: 40 } },

    // ---- Lấy liền, digicam ----
    { id: 'instant', cat: 'digi', name: 'Lấy liền trong', recipe: {
      exposure: 8, contrast: 16, highlights: 2, shadows: -4, fade: 12, temp: -6, tint: 2, saturation: 6, vibrance: 4,
      hsl: { green: [8, 10, 0], aqua: [0, 12, 2], blue: [-4, 12, -6], orange: [0, -4, 8] },
      splitShadowHue: 205, splitShadowAmt: 12, splitHighHue: 200, splitHighAmt: 4,
      grainAmt: 4, grainSize: 20, halAmt: 8 } },
    { id: 'y2kflash', cat: 'digi', name: 'Flash Y2K', recipe: {
      exposure: 4, contrast: 16, shadows: -14, temp: 8, tint: 4, saturation: 4, vibrance: 4, density: 6,
      hsl: { orange: [-2, 4, 4], red: [0, 6, 0], green: [6, -10, -6] },
      splitShadowHue: 230, splitShadowAmt: 8,
      grainAmt: 16, grainSize: 12, grainRough: 80, halAmt: 22, halThreshold: 80, halSpread: 40, flash: 60 } },

    // ---- Đen trắng ----
    { id: 'trix', cat: 'bw', name: 'Tri-X 400', recipe: {
      contrast: 26, highlights: -8, shadows: -8, saturation: -100,
      grainAmt: 44, grainSize: 45, grainRough: 60, vignette: 14 } },
    { id: 'hp5', cat: 'bw', name: 'Ilford HP5', recipe: {
      contrast: 10, highlights: -12, shadows: 8, fade: 6, saturation: -100,
      grainAmt: 34, grainSize: 40, vignette: 8 } },
    { id: 'delta3200', cat: 'bw', name: 'Delta 3200', recipe: {
      exposure: 4, contrast: 18, highlights: -6, shadows: 4, fade: 10, saturation: -100,
      grainAmt: 70, grainSize: 65, grainRough: 75, halAmt: 14, vignette: 18 } },
    { id: 'bwsoft', cat: 'bw', name: 'Đen trắng dịu', recipe: {
      contrast: -6, highlights: -14, shadows: 14, fade: 20, saturation: -100,
      splitShadowHue: 220, splitShadowAmt: 6, splitHighHue: 42, splitHighAmt: 8,
      grainAmt: 24, grainSize: 35, halAmt: 10 } },
    { id: 'sepia', cat: 'bw', name: 'Sepia vải cũ', recipe: {
      contrast: -4, highlights: -12, shadows: 10, fade: 26, saturation: -100,
      splitShadowHue: 30, splitShadowAmt: 30, splitHighHue: 42, splitHighAmt: 34,
      grainAmt: 30, grainSize: 45, texType: 'linen', texAmt: 45, texScale: 50, texBlend: 'softlight',
      vignette: 30, dust: 30 } },

    // ---- Phong cách ----
    { id: 'ccd', cat: 'digi', name: 'CCD', recipe: {
      exposure: 10, contrast: 18, highlights: 12, shadows: -6, temp: -10, tint: 6,
      saturation: 14, vibrance: 6,
      hsl: { blue: [0, 14, -4], red: [0, 8, 0] },
      splitShadowHue: 235, splitShadowAmt: 10,
      grainAmt: 12, grainSize: 15, grainRough: 80, halAmt: 18, halThreshold: 78, halSpread: 30 } },
    { id: 'japan', cat: 'style', name: 'Nhật trong trẻo', recipe: {
      exposure: 16, contrast: -18, highlights: -10, shadows: 22, fade: 14, temp: -8, tint: -4,
      saturation: -12, vibrance: 10,
      hsl: { green: [14, -14, 10], blue: [-6, -8, 10], orange: [0, -4, 8] },
      splitShadowHue: 200, splitShadowAmt: 8, splitHighHue: 190, splitHighAmt: 5,
      grainAmt: 10, grainSize: 24, halAmt: 10 } },
    { id: 'korea', cat: 'style', name: 'Hàn kem sữa', recipe: {
      exposure: 12, contrast: -14, highlights: -16, shadows: 18, fade: 16, temp: 10, tint: 6,
      saturation: -14, vibrance: 8,
      hsl: { orange: [-2, 4, 10], yellow: [-6, -14, 6], green: [10, -26, 4] },
      splitShadowHue: 30, splitShadowAmt: 8, splitHighHue: 44, splitHighAmt: 14,
      grainAmt: 8, grainSize: 22, halAmt: 12 } },
    { id: 'hongkong', cat: 'style', name: 'Hồng Kông 90s', recipe: {
      exposure: -4, contrast: 16, highlights: -10, shadows: 4, fade: 12, temp: -6, tint: -18,
      saturation: 6, vibrance: 10,
      hsl: { red: [-4, 24, -4], orange: [-8, 12, 0], green: [10, 10, -10], yellow: [14, -6, -4] },
      splitShadowHue: 150, splitShadowAmt: 22, splitHighHue: 48, splitHighAmt: 12,
      grainAmt: 34, grainSize: 46, halAmt: 34, halThreshold: 64, vignette: 20 } },
    { id: 'vintage', cat: 'style', name: 'Hoài cổ', recipe: {
      exposure: 2, contrast: -14, highlights: -20, shadows: 16, fade: 32, temp: 18, tint: 6,
      saturation: -22, vibrance: -4,
      hsl: { green: [14, -24, -4], blue: [-10, -26, 0] },
      splitShadowHue: 35, splitShadowAmt: 14, splitHighHue: 48, splitHighAmt: 18,
      grainAmt: 34, grainSize: 45, halAmt: 14, vignette: 26, dust: 18 } },
    { id: 'matte', cat: 'style', name: 'Xanh mờ (Matte)', recipe: {
      contrast: -6, highlights: -14, shadows: 8, fade: 24, temp: -8, saturation: -16, vibrance: 6,
      hsl: { green: [16, -18, -8], yellow: [10, -20, 0], orange: [0, 4, 4] },
      splitShadowHue: 185, splitShadowAmt: 18, splitHighHue: 40, splitHighAmt: 8,
      grainAmt: 14, grainSize: 30 } },
    { id: 'lomo', cat: 'style', name: 'Lomo', recipe: {
      contrast: 30, highlights: 6, shadows: -14, temp: 6, tint: -6, saturation: 26, vibrance: 10,
      hsl: { blue: [-10, 16, -10], green: [6, 14, -8], red: [0, 14, 0] },
      splitShadowHue: 210, splitShadowAmt: 14, splitHighHue: 52, splitHighAmt: 12,
      grainAmt: 30, grainSize: 42, halAmt: 16, vignette: 55 } },
    { id: 'polaroid', cat: 'digi', name: 'Polaroid', recipe: {
      exposure: 6, contrast: -16, highlights: -22, shadows: 20, fade: 30, temp: 6, tint: -8,
      saturation: -14, vibrance: 4,
      hsl: { blue: [10, -14, 4], red: [4, -6, 0], green: [6, -16, 0] },
      splitShadowHue: 175, splitShadowAmt: 16, splitHighHue: 50, splitHighAmt: 16,
      grainAmt: 16, grainSize: 30, halAmt: 14, vignette: 16,
      texType: 'paper', texAmt: 25, texScale: 55, texBlend: 'softlight' } },
    { id: 'crossp', cat: 'style', name: 'Tráng chéo', recipe: {
      contrast: 26, highlights: 4, shadows: -8, temp: -4, tint: -22, saturation: 20, vibrance: 8,
      hsl: { yellow: [16, 16, 4], blue: [-18, 10, -8], red: [-6, 10, 0] },
      splitShadowHue: 235, splitShadowAmt: 22, splitHighHue: 68, splitHighAmt: 26,
      grainAmt: 26, grainSize: 40, vignette: 18 } },
    { id: 'purple', cat: 'style', name: 'Đảo màu tím',
      mix: [0.65, 0.35, 0, 0.2, 0.1, 0.7, 0.05, 0.65, 0.3], // cây xanh thành tím, trời xanh thành lục
      recipe: {
      contrast: 12, highlights: -6, saturation: 14, density: 0,
      grainAmt: 28, grainSize: 40, halAmt: 10 } },
    { id: 'sunset', cat: 'style', name: 'Hoàng hôn', recipe: {
      exposure: 2, contrast: 10, highlights: -18, shadows: 10, fade: 8, temp: 26, tint: 12,
      saturation: 10, vibrance: 14,
      hsl: { orange: [-8, 20, 0], red: [0, 14, 0], yellow: [-14, 10, 0], blue: [14, 6, -10], purple: [0, 14, 0] },
      splitShadowHue: 265, splitShadowAmt: 16, splitHighHue: 30, splitHighAmt: 20,
      grainAmt: 14, grainSize: 30, halAmt: 26, halThreshold: 66, vignette: 12 } },

    // ---- Nịnh da ----
    { id: 'peach', cat: 'skin', name: 'Đào sữa', recipe: {
      exposure: 9, contrast: -8, highlights: -12, shadows: 12, fade: 8, temp: 6, tint: 6, saturation: -6, vibrance: 6, burn: 12,
      hsl: { orange: [-6, 2, 10], red: [-2, -8, 4], yellow: [-10, -16, 6], green: [8, -20, 0] },
      splitShadowHue: 20, splitShadowAmt: 6, splitHighHue: 28, splitHighAmt: 12,
      grainAmt: 8, grainSize: 22, halAmt: 8 } },
    { id: 'porcelain', cat: 'skin', name: 'Sứ trong', recipe: {
      exposure: 12, contrast: -6, highlights: -8, shadows: 10, fade: 6, temp: -4, tint: 4, saturation: -10, vibrance: 6, burn: 14,
      hsl: { orange: [-2, -10, 14], red: [0, -8, 6], yellow: [-8, -24, 8], green: [10, -16, 4] },
      splitShadowHue: 215, splitShadowAmt: 5, splitHighHue: 330, splitHighAmt: 5,
      grainAmt: 6, grainSize: 20, halAmt: 8 } },
    { id: 'honeyskin', cat: 'skin', name: 'Mật ong', recipe: {
      exposure: 4, contrast: 6, highlights: -10, shadows: 6, fade: 4, temp: 12, tint: 2, saturation: 2, vibrance: 8, burn: 6,
      hsl: { orange: [-2, 6, 4], red: [2, 2, 0], yellow: [-10, -6, 0], blue: [-6, -14, -4] },
      splitShadowHue: 25, splitShadowAmt: 8, splitHighHue: 42, splitHighAmt: 12,
      grainAmt: 14, grainSize: 30, halAmt: 10, vignette: 6 } },
    { id: 'rosy', cat: 'skin', name: 'Hồng hào', recipe: {
      exposure: 7, contrast: -4, highlights: -12, shadows: 10, fade: 6, temp: 2, tint: 10, saturation: -4, vibrance: 8, burn: 8,
      hsl: { orange: [-8, 0, 8], red: [-4, 4, 4], yellow: [-12, -14, 4], green: [10, -22, -2] },
      splitShadowHue: 330, splitShadowAmt: 5, splitHighHue: 345, splitHighAmt: 10,
      grainAmt: 10, grainSize: 24, halAmt: 10 } },
    { id: 'pro160', cat: 'skin', name: 'Studio 160NC', recipe: {
      exposure: 5, contrast: -6, highlights: -8, shadows: 8, fade: 4, temp: 2, tint: 2, saturation: -10, vibrance: 10,
      hsl: { orange: [-2, -2, 6], red: [0, -6, 2], green: [6, -16, 0], blue: [-4, -10, 0] },
      splitShadowHue: 205, splitShadowAmt: 4, splitHighHue: 38, splitHighAmt: 6,
      grainAmt: 8, grainSize: 20, halAmt: 4 } },
    { id: 'tanfilm', cat: 'skin', name: 'Da nâu ấm', recipe: {
      exposure: 2, contrast: 12, highlights: -10, shadows: 6, fade: 3, temp: 8, vibrance: 8, burn: 4,
      hsl: { orange: [-2, 4, 6], red: [2, 4, -2], yellow: [-6, -8, 0], green: [8, -14, -6], blue: [-8, -6, -6] },
      splitShadowHue: 200, splitShadowAmt: 8, splitHighHue: 34, splitHighAmt: 10,
      grainAmt: 18, grainSize: 34, halAmt: 10, vignette: 8 } },
    { id: 'softneutral', cat: 'skin', name: 'Kem nhạt', recipe: {
      exposure: 8, contrast: -14, highlights: -14, shadows: 14, fade: 12, temp: 4, tint: 2, saturation: -16, vibrance: 6, burn: 8,
      hsl: { orange: [-2, -4, 10], yellow: [-4, -18, 6], green: [8, -26, 0], blue: [-4, -20, 4] },
      splitShadowHue: 30, splitShadowAmt: 5, splitHighHue: 44, splitHighAmt: 8,
      grainAmt: 10, grainSize: 26, halAmt: 8 } },

    // ---- Ngoài trời ----
    { id: 'summer', cat: 'out', name: 'Mùa hè xanh', recipe: {
      exposure: 6, contrast: 10, highlights: -10, shadows: 8, fade: 2, temp: 2, tint: -2, saturation: 8, vibrance: 12, burn: 6,
      hsl: { blue: [-10, 14, 0], aqua: [-8, 14, 4], green: [6, 8, 0], orange: [0, 2, 4] },
      splitShadowHue: 205, splitShadowAmt: 6, splitHighHue: 46, splitHighAmt: 8,
      grainAmt: 12, grainSize: 26, halAmt: 8 } },
    { id: 'seaside', cat: 'out', name: 'Biển trong', recipe: {
      exposure: 8, contrast: 4, highlights: -12, shadows: 10, fade: 4, temp: -6, tint: -6, saturation: 4, vibrance: 12, burn: 8,
      hsl: { aqua: [-10, 18, 6], blue: [-14, 10, 4], yellow: [-4, -4, 4], orange: [0, 0, 6] },
      splitShadowHue: 190, splitShadowAmt: 8, splitHighHue: 50, splitHighAmt: 6,
      grainAmt: 10, grainSize: 24, halAmt: 8 } },
    { id: 'forest', cat: 'out', name: 'Rừng film', recipe: {
      exposure: 2, contrast: 8, highlights: -14, shadows: 10, fade: 8, temp: -2, tint: -8, saturation: -2, vibrance: 8,
      hsl: { green: [14, -10, -8], yellow: [12, -12, -4], aqua: [-4, 4, -2], orange: [0, 4, 2] },
      splitShadowHue: 160, splitShadowAmt: 14, splitHighHue: 46, splitHighAmt: 8,
      grainAmt: 20, grainSize: 34, halAmt: 8, vignette: 8 } },
    { id: 'goldenhour', cat: 'out', name: 'Giờ vàng', recipe: {
      exposure: 4, contrast: 6, highlights: -14, shadows: 10, fade: 5, temp: 20, tint: 4, saturation: 6, vibrance: 10, burn: 14,
      hsl: { orange: [-4, 12, 2], yellow: [-10, 10, 2], red: [0, 8, 0], blue: [8, -10, -4] },
      splitShadowHue: 250, splitShadowAmt: 6, splitHighHue: 38, splitHighAmt: 18,
      grainAmt: 16, grainSize: 32, halAmt: 20, vignette: 8 } },
    { id: 'travel', cat: 'out', name: 'Du lịch 200', recipe: {
      exposure: 4, contrast: 14, highlights: -8, shadows: 6, fade: 3, temp: 10, saturation: 10, vibrance: 10, burn: 4,
      hsl: { blue: [-8, 12, -6], green: [6, 2, -4], red: [0, 10, -2], yellow: [-4, 8, 0] },
      splitShadowHue: 210, splitShadowAmt: 7, splitHighHue: 42, splitHighAmt: 10,
      grainAmt: 20, grainSize: 34, halAmt: 10, vignette: 6 } },
    { id: 'autumn', cat: 'out', name: 'Lá thu', recipe: {
      exposure: 2, contrast: 10, highlights: -12, shadows: 8, fade: 6, temp: 14, tint: 4, saturation: 2, vibrance: 8,
      hsl: { green: [-40, -8, -4], yellow: [-20, 14, 0], orange: [-6, 14, 0], blue: [-4, -14, -4] },
      splitShadowHue: 28, splitShadowAmt: 8, splitHighHue: 40, splitHighAmt: 14,
      grainAmt: 18, grainSize: 34, halAmt: 10, vignette: 8 } },
    { id: 'overcast', cat: 'out', name: 'Trời âm u', recipe: {
      exposure: 8, contrast: 16, highlights: -6, shadows: 6, fade: 2, temp: 10, tint: 2, saturation: 10, vibrance: 14, burn: 6,
      hsl: { blue: [-6, 6, 0], green: [4, 6, 0], orange: [0, 6, 4] },
      splitShadowHue: 215, splitShadowAmt: 5, splitHighHue: 40, splitHighAmt: 10,
      grainAmt: 14, grainSize: 28, halAmt: 8 } },

    // ---- Đồ ăn ----
    { id: 'tasty', cat: 'food', name: 'Ngon miệng', recipe: {
      exposure: 6, contrast: 10, highlights: -10, shadows: 8, temp: 10, tint: 2, saturation: 10, vibrance: 10, burn: 4,
      hsl: { orange: [-2, 14, 4], red: [2, 14, 0], yellow: [-4, 12, 6], green: [0, 6, 0], blue: [0, -20, 0] },
      splitShadowHue: 25, splitShadowAmt: 5, splitHighHue: 42, splitHighAmt: 6,
      grainAmt: 6, grainSize: 20, halAmt: 4 } },
    { id: 'cafe', cat: 'food', name: 'Cà phê nâu', recipe: {
      exposure: 2, contrast: 8, highlights: -14, shadows: 8, fade: 10, temp: 10, tint: 2, saturation: -10, vibrance: 6, burn: 4,
      hsl: { orange: [-2, 8, 0], yellow: [-10, -8, 0], green: [14, -30, -8], blue: [-6, -30, -6], red: [4, 4, -4] },
      splitShadowHue: 28, splitShadowAmt: 14, splitHighHue: 40, splitHighAmt: 12,
      grainAmt: 16, grainSize: 30, halAmt: 8, vignette: 10 } },
    { id: 'fresh', cat: 'food', name: 'Tươi mát', recipe: {
      exposure: 10, contrast: 8, highlights: -8, shadows: 10, temp: -2, tint: -2, saturation: 8, vibrance: 12, burn: 8,
      hsl: { green: [2, 14, 6], yellow: [0, 10, 8], red: [0, 12, 2], orange: [0, 6, 6] },
      splitShadowHue: 200, splitShadowAmt: 3, splitHighHue: 55, splitHighAmt: 4,
      grainAmt: 4, grainSize: 18, halAmt: 2 } },
    { id: 'bakery', cat: 'food', name: 'Bánh nướng', recipe: {
      exposure: 8, contrast: 2, highlights: -12, shadows: 12, fade: 6, temp: 14, tint: 4, saturation: 2, vibrance: 8, burn: 10,
      hsl: { orange: [0, 12, 6], yellow: [-8, 6, 8], red: [4, 6, 2], green: [6, -18, 0], blue: [0, -24, 0] },
      splitShadowHue: 30, splitShadowAmt: 8, splitHighHue: 44, splitHighAmt: 14,
      grainAmt: 10, grainSize: 24, halAmt: 8, vignette: 4 } },
    { id: 'diner', cat: 'food', name: 'Quán đêm', recipe: {
      exposure: 10, contrast: 14, highlights: -14, shadows: 14, fade: 4, temp: -8, tint: 2, saturation: 8, vibrance: 10,
      hsl: { orange: [-2, 12, 6], red: [0, 14, 2], yellow: [-6, 4, 4], green: [8, -14, -6] },
      splitShadowHue: 200, splitShadowAmt: 8, splitHighHue: 32, splitHighAmt: 10,
      grainAmt: 20, grainSize: 34, halAmt: 14, vignette: 10 } },
    { id: 'matcha', cat: 'food', name: 'Matcha', recipe: {
      exposure: 8, contrast: -4, highlights: -10, shadows: 10, fade: 8, temp: 2, tint: -4, saturation: -6, vibrance: 8, burn: 8,
      hsl: { green: [8, -4, 8], yellow: [10, -8, 8], orange: [0, 0, 6], red: [0, -4, 2] },
      splitShadowHue: 120, splitShadowAmt: 5, splitHighHue: 52, splitHighAmt: 8,
      grainAmt: 8, grainSize: 22, halAmt: 6 } },

    // ---- Cháy sáng ----
    { id: 'burnport', cat: 'burn', name: 'Portra dư sáng', recipe: {
      exposure: 26, contrast: -10, highlights: 6, shadows: 18, fade: 8, temp: 6, tint: 2, saturation: -6, vibrance: 8, burn: 42,
      hsl: { orange: [-4, 2, 8], green: [10, -20, 6], blue: [-6, -16, 10] },
      splitShadowHue: 195, splitShadowAmt: 6, splitHighHue: 38, splitHighAmt: 12,
      grainAmt: 12, grainSize: 26, halAmt: 16 } },
    { id: 'burn400h', cat: 'burn', name: '400H dư sáng', recipe: {
      exposure: 28, contrast: -14, highlights: 8, shadows: 20, fade: 10, temp: -6, tint: -6, saturation: -8, vibrance: 8, burn: 44,
      hsl: { green: [18, -14, 12], aqua: [-8, 6, 10], orange: [2, -6, 10], blue: [4, -10, 12] },
      splitShadowHue: 165, splitShadowAmt: 9, splitHighHue: 55, splitHighAmt: 6,
      grainAmt: 12, grainSize: 28, halAmt: 12 } },
    { id: 'burngold', cat: 'burn', name: 'Gold nắng cháy', recipe: {
      exposure: 22, contrast: 10, highlights: 12, shadows: 8, fade: 4, temp: 18, tint: 4, saturation: 8, vibrance: 8, burn: 52,
      hsl: { yellow: [-6, 8, 6], orange: [0, 8, 4], blue: [-6, -12, 6], green: [10, -10, 2] },
      splitShadowHue: 30, splitShadowAmt: 6, splitHighHue: 44, splitHighAmt: 16,
      grainAmt: 20, grainSize: 34, halAmt: 22 } },
    { id: 'whiteout', cat: 'burn', name: 'Trắng xoá', recipe: {
      exposure: 28, contrast: 4, highlights: 20, shadows: 16, fade: 4, temp: -4, tint: 2, saturation: -12, vibrance: 6, burn: 56,
      hsl: { orange: [0, -8, 10], blue: [0, -12, 12], green: [8, -16, 10] },
      splitShadowHue: 215, splitShadowAmt: 4, splitHighHue: 200, splitHighAmt: 3,
      grainAmt: 8, grainSize: 20, halAmt: 20 } },
    { id: 'halo', cat: 'burn', name: 'Quầng nắng', recipe: {
      exposure: 18, contrast: -4, highlights: 10, shadows: 12, fade: 12, temp: 14, tint: 6, saturation: -2, vibrance: 8, burn: 72,
      hsl: { orange: [-4, 6, 4], yellow: [-8, 2, 6], blue: [4, -16, 6] },
      splitShadowHue: 18, splitShadowAmt: 10, splitHighHue: 34, splitHighAmt: 16,
      grainAmt: 14, grainSize: 30, halAmt: 40 } },
    { id: 'hardflash', cat: 'burn', name: 'Flash cháy', recipe: {
      exposure: 20, contrast: 26, highlights: 22, shadows: -14, temp: 2, tint: 2, saturation: 2, vibrance: 4, burn: 46,
      hsl: { orange: [-2, -4, 6], red: [0, 8, 0], green: [6, -12, -4] },
      splitShadowHue: 225, splitShadowAmt: 8, splitHighHue: 50, splitHighAmt: 4,
      grainAmt: 18, grainSize: 18, halAmt: 18, vignette: 14 } },
    { id: 'burnslide', cat: 'burn', name: 'Slide quá sáng', recipe: {
      exposure: 24, contrast: 26, highlights: 14, shadows: -8, temp: 2, tint: 4, saturation: 16, vibrance: 8, burn: 40,
      hsl: { blue: [-6, 12, 4], red: [0, 12, 0], green: [4, 8, 2] },
      splitShadowHue: 220, splitShadowAmt: 6, splitHighHue: 45, splitHighAmt: 6,
      grainAmt: 10, grainSize: 22, halAmt: 14 } },
    { id: 'pinkburn', cat: 'burn', name: 'Hồng cháy', recipe: {
      exposure: 22, highlights: 10, shadows: 14, fade: 8, temp: 4, tint: 16, saturation: -2, vibrance: 8, burn: 54,
      hsl: { orange: [-10, 4, 6], red: [-6, 6, 4], blue: [14, -8, 8], green: [10, -24, 4] },
      splitShadowHue: 330, splitShadowAmt: 8, splitHighHue: 340, splitHighAmt: 14,
      grainAmt: 14, grainSize: 28, halAmt: 24 } },
    { id: 'burnbw', cat: 'burn', name: 'Đen trắng cháy', recipe: {
      exposure: 22, contrast: 28, highlights: 22, shadows: -10, saturation: -100, burn: 58,
      grainAmt: 30, grainSize: 38, halAmt: 14 } },

    // ---- Thiếu sáng ----
    { id: 'nightclear', cat: 'dark', name: 'Đêm trong', recipe: {
      exposure: 22, contrast: 4, highlights: -24, shadows: 26, temp: -8, tint: -2, saturation: 2, vibrance: 10,
      hsl: { orange: [-4, -6, 4], yellow: [-8, -14, 0], blue: [0, 4, 0] },
      splitShadowHue: 215, splitShadowAmt: 6, splitHighHue: 36, splitHighAmt: 4,
      grainAmt: 14, grainSize: 28, halAmt: 8 } },
    { id: 'streetlamp', cat: 'dark', name: 'Đèn vàng dịu', recipe: {
      exposure: 16, contrast: 2, highlights: -26, shadows: 22, fade: 4, temp: -22, tint: 2, saturation: -4, vibrance: 6,
      hsl: { orange: [-4, -16, 6], yellow: [-14, -24, 4], red: [0, -4, 2] },
      splitShadowHue: 205, splitShadowAmt: 8, splitHighHue: 32, splitHighAmt: 6,
      grainAmt: 18, grainSize: 32, halAmt: 14 } },
    { id: 'neon', cat: 'dark', name: 'Neon', recipe: {
      exposure: 12, contrast: 14, highlights: -18, shadows: 14, fade: 4, temp: -10, tint: 10, saturation: 12, vibrance: 14, burn: 8,
      hsl: { magenta: [0, 20, 4], purple: [0, 16, 2], blue: [4, 16, 0], aqua: [-6, 16, 2], orange: [-6, 8, 0] },
      splitShadowHue: 265, splitShadowAmt: 12, splitHighHue: 325, splitHighAmt: 8,
      grainAmt: 24, grainSize: 38, halAmt: 34, vignette: 6 } },
    { id: 'greennight', cat: 'dark', name: 'Đêm lục', recipe: {
      exposure: 14, contrast: 8, highlights: -20, shadows: 18, fade: 8, temp: -8, tint: -10, saturation: -2, vibrance: 8,
      hsl: { orange: [-6, 6, 2], green: [14, -6, -4], yellow: [8, -14, 0] },
      splitShadowHue: 160, splitShadowAmt: 18, splitHighHue: 45, splitHighAmt: 8,
      grainAmt: 28, grainSize: 42, halAmt: 20, vignette: 8 } },
    { id: 'indoor', cat: 'dark', name: 'Trong nhà', recipe: {
      exposure: 18, contrast: 2, highlights: -16, shadows: 22, fade: 4, temp: -12, tint: 2, saturation: -2, vibrance: 8,
      hsl: { orange: [-2, -8, 6], yellow: [-10, -18, 4] },
      splitShadowHue: 210, splitShadowAmt: 5, splitHighHue: 40, splitHighAmt: 6,
      grainAmt: 14, grainSize: 28, halAmt: 6 } },
    { id: 'push1600', cat: 'dark', name: 'Đẩy 1600', recipe: {
      exposure: 14, contrast: 24, highlights: -12, shadows: 8, fade: 6, temp: 6, tint: -2, saturation: -4, vibrance: 6, burn: 4,
      hsl: { orange: [-2, 6, 2], green: [10, -14, -6], blue: [-6, -4, -6] },
      splitShadowHue: 190, splitShadowAmt: 10, splitHighHue: 40, splitHighAmt: 8,
      grainAmt: 52, grainSize: 56, halAmt: 16, vignette: 10 } },
    { id: 'moonblue', cat: 'dark', name: 'Trăng xanh', recipe: {
      exposure: 10, contrast: 6, highlights: -20, shadows: 16, fade: 8, temp: -26, tint: 2, saturation: -10, vibrance: 8,
      hsl: { blue: [-4, 8, 0], aqua: [4, 6, 0], orange: [0, -4, 6] },
      splitShadowHue: 225, splitShadowAmt: 14, splitHighHue: 200, splitHighAmt: 6,
      grainAmt: 22, grainSize: 36, halAmt: 14, vignette: 10 } },

    // ---- Retro ----
    { id: 'r70s', cat: 'retro', name: 'Mùa hè 70s', recipe: {
      exposure: 6, contrast: 4, highlights: -16, shadows: 8, fade: 16, temp: 20, tint: 4, saturation: -4, vibrance: 6, burn: 12,
      hsl: { orange: [-2, 12, 2], yellow: [-10, 6, 0], green: [14, -26, -6], blue: [-10, -26, 0] },
      splitShadowHue: 28, splitShadowAmt: 14, splitHighHue: 44, splitHighAmt: 20,
      grainAmt: 26, grainSize: 40, halAmt: 16, vignette: 14 } },
    { id: 'r60s', cat: 'retro', name: 'Bưu thiếp 60s', recipe: {
      exposure: 4, contrast: 14, highlights: -12, shadows: 4, fade: 10, temp: 6, tint: 2, saturation: 10, vibrance: 4, burn: 6,
      hsl: { red: [4, 16, 0], aqua: [-8, 14, 4], blue: [-14, 6, 4], yellow: [-6, 8, 4], green: [10, -8, 0] },
      splitShadowHue: 205, splitShadowAmt: 10, splitHighHue: 48, splitHighAmt: 14,
      grainAmt: 22, grainSize: 36, halAmt: 10, vignette: 12 } },
    { id: 'r80s', cat: 'retro', name: 'Album 80s', recipe: {
      exposure: 4, contrast: 8, highlights: -14, shadows: 8, fade: 18, temp: 10, tint: 10, saturation: -2, vibrance: 4, burn: 8,
      hsl: { red: [-4, 12, 0], orange: [-6, 6, 2], green: [16, -20, -4], blue: [6, -14, 0] },
      splitShadowHue: 330, splitShadowAmt: 10, splitHighHue: 46, splitHighAmt: 16,
      grainAmt: 28, grainSize: 40, halAmt: 12, vignette: 12 } },
    { id: 'r90s', cat: 'retro', name: 'Lab ảnh 90s', recipe: {
      exposure: 6, contrast: 16, highlights: -8, shadows: 6, fade: 6, temp: 8, tint: -4, saturation: 8, vibrance: 8, burn: 10,
      hsl: { red: [2, 14, -2], blue: [-8, 8, -2], green: [8, 4, -4], orange: [-2, 6, 4] },
      splitShadowHue: 185, splitShadowAmt: 9, splitHighHue: 44, splitHighAmt: 10,
      grainAmt: 24, grainSize: 36, halAmt: 12, vignette: 6 } },
    { id: 'y2kretro', cat: 'retro', name: 'Y2K 2003', recipe: {
      exposure: 8, contrast: 18, highlights: 8, shadows: -4, fade: 4, temp: -6, tint: 8, saturation: 10, vibrance: 6, burn: 18,
      hsl: { blue: [4, 14, 2], red: [-4, 10, 0], orange: [-4, 2, 6] },
      splitShadowHue: 245, splitShadowAmt: 10, splitHighHue: 320, splitHighAmt: 5,
      grainAmt: 16, grainSize: 16, halAmt: 14, vignette: 6 } },
    { id: 'expired', cat: 'retro', name: 'Film hết hạn', recipe: {
      exposure: 4, contrast: -6, highlights: -14, shadows: 12, fade: 24, temp: 4, tint: -12, saturation: -14, vibrance: 4, burn: 8,
      hsl: { green: [16, -10, 0], blue: [-16, -10, 4], red: [8, 6, 0], yellow: [10, -6, 0] },
      splitShadowHue: 275, splitShadowAmt: 14, splitHighHue: 62, splitHighAmt: 18,
      grainAmt: 44, grainSize: 52, halAmt: 14, vignette: 18 } },
    { id: 'magentafade', cat: 'retro', name: 'Ảnh ngả hồng', recipe: {
      exposure: 6, contrast: -8, highlights: -16, shadows: 12, fade: 24, temp: 8, tint: 20, saturation: -16, vibrance: 2, burn: 8,
      hsl: { blue: [20, -24, 4], green: [20, -34, 4], red: [-6, 4, 2] },
      splitShadowHue: 340, splitShadowAmt: 16, splitHighHue: 28, splitHighAmt: 16,
      grainAmt: 26, grainSize: 40, halAmt: 10, vignette: 14 } },
    { id: 'cyanfade', cat: 'retro', name: 'Áp phích phai', recipe: {
      exposure: 6, contrast: -4, highlights: -14, shadows: 10, fade: 22, temp: -8, tint: -10, saturation: -20, vibrance: 2, burn: 8,
      hsl: { red: [6, -20, 6], orange: [6, -14, 6], blue: [-14, 4, 2] },
      splitShadowHue: 185, splitShadowAmt: 18, splitHighHue: 60, splitHighAmt: 14,
      grainAmt: 24, grainSize: 38, halAmt: 8, vignette: 12 } },
    { id: 'kodacolor', cat: 'retro', name: 'Kodacolor 1950', recipe: {
      exposure: 2, contrast: 6, highlights: -18, shadows: 8, fade: 18, temp: 14, tint: -2, saturation: -18, vibrance: 2, burn: 4,
      hsl: { red: [6, 10, -4], yellow: [-6, 4, 0], blue: [-12, -20, -4], green: [12, -26, -8] },
      splitShadowHue: 40, splitShadowAmt: 16, splitHighHue: 46, splitHighAmt: 22,
      grainAmt: 30, grainSize: 44, halAmt: 10, vignette: 20 } },
    { id: 'technicolor', cat: 'retro', name: 'Technicolor', recipe: {
      exposure: 2, contrast: 26, highlights: -10, shadows: -6, fade: 2, temp: 8, tint: 2, saturation: 22, vibrance: 6, burn: 4,
      hsl: { red: [-2, 24, -4], green: [-4, 12, -6], blue: [-8, 16, -6], yellow: [-4, 14, 2], aqua: [-6, 14, 0] },
      splitShadowHue: 225, splitShadowAmt: 8, splitHighHue: 42, splitHighAmt: 10,
      grainAmt: 14, grainSize: 30, halAmt: 12, vignette: 14 } },
    { id: 'super8', cat: 'retro', name: 'Super 8', recipe: {
      exposure: 4, contrast: 12, highlights: -14, shadows: 4, fade: 14, temp: 18, tint: 2, saturation: 4, vibrance: 4, burn: 16,
      hsl: { orange: [-4, 14, 0], yellow: [-10, 8, 0], blue: [-10, -14, -2], green: [12, -16, -8] },
      splitShadowHue: 24, splitShadowAmt: 14, splitHighHue: 42, splitHighAmt: 18,
      grainAmt: 46, grainSize: 54, halAmt: 26, vignette: 34 } },
    { id: 'vhs', cat: 'retro', name: 'Băng VHS', recipe: {
      exposure: 4, contrast: -10, highlights: -10, shadows: 12, fade: 20, temp: -6, tint: 8, saturation: -6, vibrance: 4, burn: 14,
      hsl: { red: [-4, 16, 0], blue: [6, 10, 4], green: [6, -14, 2] },
      splitShadowHue: 255, splitShadowAmt: 14, splitHighHue: 185, splitHighAmt: 6,
      grainAmt: 30, grainSize: 20, halAmt: 20, vignette: 12 } },
    { id: 'dustyrose', cat: 'retro', name: 'Hồng bụi', recipe: {
      exposure: 4, contrast: -8, highlights: -16, shadows: 12, fade: 18, temp: 8, tint: 10, saturation: -22, vibrance: 4, burn: 6,
      hsl: { red: [-4, -4, 4], orange: [-4, -2, 6], yellow: [-10, -20, 4], green: [16, -34, 0], blue: [8, -24, 2] },
      splitShadowHue: 345, splitShadowAmt: 10, splitHighHue: 30, splitHighAmt: 14,
      grainAmt: 22, grainSize: 36, halAmt: 10, vignette: 12 } },
    { id: 'tobacco', cat: 'retro', name: 'Nâu thuốc lá', recipe: {
      contrast: 12, highlights: -18, shadows: 4, fade: 14, temp: 18, tint: 2, saturation: -26, vibrance: 2, burn: 4,
      hsl: { orange: [-2, 4, -2], yellow: [-8, -10, -2], green: [14, -40, -10], blue: [-10, -40, -8] },
      splitShadowHue: 30, splitShadowAmt: 20, splitHighHue: 42, splitHighAmt: 22,
      grainAmt: 30, grainSize: 44, halAmt: 10, vignette: 24 } },
    { id: 'oldgreen', cat: 'retro', name: 'Lục cũ', recipe: {
      exposure: 2, contrast: 6, highlights: -16, shadows: 8, fade: 16, temp: 2, tint: -14, saturation: -14, vibrance: 4, burn: 4,
      hsl: { yellow: [10, -6, 0], red: [4, 4, -2], orange: [2, 0, 2], blue: [-18, -14, -4] },
      splitShadowHue: 150, splitShadowAmt: 18, splitHighHue: 56, splitHighAmt: 16,
      grainAmt: 30, grainSize: 44, halAmt: 10, vignette: 18 } },

    /* ----- Đợt 13 (01/2027): film và digicam được nhắc nhiều năm 2026. Thông số ước lượng theo mô tả của người dùng film. ----- */
    { id: 'pacific', cat: 'out', name: 'Pacific Blues', recipe: { // biển nắng: lam sâu, sáng ấm
      exposure: 8, contrast: 14, highlights: -18, shadows: -8, temp: 5, saturation: 6, vibrance: 6,
      hsl: { blue: [-10, 18, -10], aqua: [-6, 14, -2], green: [14, -12, -6], orange: [-2, 2, 4] },
      splitShadowHue: 205, splitShadowAmt: 14, splitHighHue: 45, splitHighAmt: 8,
      grainAmt: 32, grainSize: 50, soft: 8 } },
    { id: 'arizona', cat: 'out', name: 'Arizona', recipe: { // sa mạc pastel: vàng cam, trời ngọc nhạt
      exposure: 10, contrast: 0, highlights: -24, shadows: 12, fade: 4, temp: 24, saturation: 4, vibrance: 6,
      hsl: { yellow: [-8, 8, 4], green: [-20, -16, 0], blue: [-30, -8, 12], aqua: [-10, 4, 6], orange: [0, 6, 6] },
      splitShadowHue: 185, splitShadowAmt: 14, splitHighHue: 40, splitHighAmt: 14,
      grainAmt: 8, grainSize: 24 } },
    /* Theo cảnh: biển trời trong, biển ngày xám, phố nắng. Tự pha. */
    { id: 'bluesky', cat: 'out', name: 'Trời xanh 100', recipe: { // trời trong: lam sạch, trắng trung tính, mịn hạt
      exposure: 6, contrast: 16, highlights: -14, shadows: 6, temp: -5, tint: -2, saturation: 4, vibrance: 12,
      hsl: { blue: [-4, 16, -12], aqua: [-8, 10, -4], green: [6, -6, 2], orange: [0, -4, 8] },
      splitHighHue: 48, splitHighAmt: 6, grainAmt: 6, grainSize: 20 } },
    { id: 'greysea', cat: 'out', name: 'Biển xám 800', recipe: { // ngày âm u bên biển: lục lam trầm, da vẫn ấm, hạt thô
      exposure: 6, contrast: -8, highlights: -12, shadows: 14, fade: 10, temp: -4, saturation: -14, vibrance: 4,
      hsl: { blue: [-16, -18, 4], aqua: [-6, -6, 4], green: [14, -26, 0], orange: [-2, 10, 6], red: [0, 8, 0] },
      splitShadowHue: 188, splitShadowAmt: 16, splitHighHue: 36, splitHighAmt: 8, grainAmt: 28, grainSize: 42 } },
    { id: 'stucco', cat: 'out', name: 'Phố nắng 400', recipe: { // tường vôi dưới nắng gắt: kem ấm, bóng râm lam nhẹ
      exposure: 10, contrast: 12, highlights: -24, shadows: 12, temp: 12, tint: 2, saturation: 2, vibrance: 6,
      hsl: { yellow: [-10, 4, 8], orange: [2, 8, 6], red: [6, 6, 0], blue: [-12, 8, -6], green: [-8, -14, 0] },
      splitShadowHue: 218, splitShadowAmt: 10, splitHighHue: 42, splitHighAmt: 16, grainAmt: 16, grainSize: 30, halAmt: 10 } },
    { id: 'cine400d', cat: 'cine', name: 'CineStill 400D', recipe: {
      exposure: 5, contrast: 2, highlights: -16, shadows: 10, fade: 7, temp: 9, tint: 2, vibrance: 8,
      hsl: { orange: [-4, 8, 6], green: [8, -14, 0], blue: [-8, -6, 0], red: [2, 6, 0] },
      splitShadowHue: 175, splitShadowAmt: 10, splitHighHue: 32, splitHighAmt: 12,
      grainAmt: 18, grainSize: 30, halAmt: 42, halThreshold: 70, halSpread: 52 } },
    { id: 'natura', cat: 'dark', name: 'Natura 1600', recipe: { // đêm không đèn flash: tối ngả lục nhẹ, da tự nhiên
      exposure: 10, contrast: 6, highlights: -10, shadows: 12, fade: 8, temp: -4, tint: -4, saturation: 2, vibrance: 4,
      hsl: { green: [12, 6, 0], aqua: [-4, 10, 4], blue: [-6, 4, 0], orange: [-3, 2, 6] },
      splitShadowHue: 160, splitShadowAmt: 14, splitHighHue: 48, splitHighAmt: 5,
      grainAmt: 34, grainSize: 34, grainRough: 60, halAmt: 14 } },
    { id: 'lomo800', cat: 'dark', name: 'Lomo 800', recipe: {
      exposure: 4, contrast: 12, highlights: -10, shadows: 4, fade: 7, temp: 12, tint: 7, saturation: 6, vibrance: 6,
      hsl: { red: [0, 10, 0], green: [6, -6, -4], blue: [-6, 4, -6], orange: [-2, 4, 2] },
      splitShadowHue: 315, splitShadowAmt: 10, splitHighHue: 44, splitHighAmt: 12,
      grainAmt: 36, grainSize: 44, halAmt: 14 } },
    { id: 'color92', cat: 'retro', name: "Color '92", recipe: { // da ngả đỏ, vùng tối lệch màu
      exposure: 5, contrast: 10, highlights: -8, shadows: 6, fade: 12, temp: 16, tint: 6, saturation: 6, vibrance: 4,
      hsl: { red: [4, 14, 0], yellow: [-4, 12, 4], green: [-12, -6, -4], blue: [8, -14, 0] },
      splitShadowHue: 345, splitShadowAmt: 14, splitHighHue: 50, splitHighAmt: 16,
      grainAmt: 40, grainSize: 46, soft: 10, halAmt: 16 } },
    { id: 'phoenix2', cat: 'neg', name: 'Phoenix II', recipe: {
      exposure: 2, contrast: 14, highlights: -8, shadows: -4, temp: 6, tint: -5, saturation: 8, vibrance: 4,
      hsl: { red: [-2, 10, -2], green: [12, 10, -6], blue: [-12, 10, -6], yellow: [-4, 8, 0] },
      splitShadowHue: 170, splitShadowAmt: 10, splitHighHue: 48, splitHighAmt: 12,
      grainAmt: 36, grainSize: 44, halAmt: 34, halThreshold: 70, halSpread: 50 } },
    { id: 'aero', cat: 'neg', name: 'Aerocolor 100', recipe: { // film không ảnh: đỏ gắt, sạch, không quầng
      contrast: 20, highlights: -8, shadows: -8, temp: 6, tint: 2, saturation: 6, vibrance: 4,
      hsl: { red: [-4, 20, -4], orange: [-4, 6, 0], green: [10, -6, -8], blue: [-6, 6, -6] },
      splitHighHue: 34, splitHighAmt: 8, grainAmt: 10, grainSize: 20 } },
    { id: 'metropolis', cat: 'style', name: 'Metropolis', recipe: { // phố xám, màu tắt, tương phản mạnh
      contrast: 26, highlights: -10, shadows: -12, fade: 8, tint: -4, saturation: -38,
      hsl: { yellow: [0, -30, 0], green: [10, -26, -12], blue: [-10, -20, -10], red: [0, -4, -4] },
      splitShadowHue: 170, splitShadowAmt: 14, splitHighHue: 44, splitHighAmt: 14,
      grainAmt: 30, grainSize: 44, grainRough: 65 } },
    { id: 'turquoise', cat: 'style', name: 'Đảo màu ngọc',
      mix: [0.3, -0.3, 1.0, 0.05, 0.6, 0.35, 0.5, 0.35, 0.15], // trời thành cam, da và cam thành lam, lá thành lục biển
      recipe: { contrast: 14, highlights: -8, saturation: 8, density: 0, grainAmt: 28, grainSize: 40, halAmt: 8 } },
    { id: 'redscale', cat: 'style', name: 'Redscale',
      mix: [0.75, 0.25, 0, 0.1, 0.42, 0, 0, 0.08, 0.06], // film lắp ngược: từ nâu đỏ tới vàng cam
      recipe: { exposure: 14, contrast: 14, shadows: -6, density: 0,
      splitShadowHue: 8, splitShadowAmt: 16, splitHighHue: 44, splitHighAmt: 14,
      grainAmt: 34, grainSize: 44, halAmt: 24 } },
    { id: 'ortho', cat: 'bw', name: 'Ortho cổ', // film mù màu đỏ: môi, da sẫm; trời sáng
      mix: [0.02, 0.48, 0.5, 0.02, 0.48, 0.5, 0.02, 0.48, 0.5],
      recipe: { exposure: 6, contrast: 22, highlights: -6, saturation: -100, grainAmt: 14, grainSize: 26, vignette: 12 } },
    { id: 'positive', cat: 'digi', name: 'Snap dương bản', recipe: { // compact đường phố: rực, gắt, tối góc
      contrast: 26, highlights: -10, shadows: -14, temp: 2, saturation: 14, vibrance: 6, density: 16,
      hsl: { red: [-2, 8, -4], blue: [-4, 12, -12], green: [6, -4, -8], orange: [-2, 2, 2] },
      grainAmt: 14, grainSize: 18, grainRough: 75, vignette: 24 } },
    { id: 'ccdnight', cat: 'digi', name: 'CCD đêm lạnh', recipe: { // da trắng sứ, bóng xanh đen
      exposure: 4, contrast: 22, highlights: 6, shadows: -12, temp: -14, tint: 5, saturation: -4, vibrance: 4,
      hsl: { orange: [4, -14, 14], red: [2, 4, 4], yellow: [0, -16, 6], blue: [4, 8, -8] },
      splitShadowHue: 228, splitShadowAmt: 18, splitHighHue: 210, splitHighAmt: 5,
      grainAmt: 12, grainSize: 12, grainRough: 80, halAmt: 18, halThreshold: 80, halSpread: 34, flash: 55 } },
    { id: 'ccdwarm', cat: 'digi', name: 'CCD ấm', recipe: { // da ấm hồng, vùng sáng cháy sớm
      exposure: 7, contrast: 14, highlights: 8, shadows: 2, temp: 9, tint: 5, saturation: 8, vibrance: 6,
      hsl: { orange: [-4, 4, 8], red: [0, 8, 2], green: [8, -8, 0], blue: [-6, 8, 0] },
      splitHighHue: 38, splitHighAmt: 6,
      grainAmt: 10, grainSize: 13, grainRough: 80, halAmt: 14, halThreshold: 80, halSpread: 32, soft: 6 } },
    { id: 'keychain', cat: 'digi', name: 'Digicam móc khóa', recipe: { // cảm biến bé xíu: ít nét, màu bệt
      exposure: 4, contrast: 16, highlights: 12, shadows: -4, fade: 5, temp: 3, tint: -3, saturation: 8,
      hsl: { blue: [-6, 8, 0], green: [6, 4, 0] },
      grainAmt: 18, grainSize: 20, grainRough: 90, lofi: 55, vignette: 12 } },
  ];

  /* Màu film đậm lên thì sẫm lại, khác với tăng bão hòa của ảnh số. Mức nền theo nhóm, filter nào khai riêng thì giữ. */
  const DENSITY = { neg: 18, slide: 26, cine: 20, skin: 6, out: 20, food: 12, burn: 6, dark: 10, retro: 16 };
  for (const p of FL.PRESETS) if (p.recipe.density === undefined && DENSITY[p.cat]) p.recipe.density = DENSITY[p.cat];
  /** Film đáng thử trước, xếp theo độ phổ biến của kiểu màu tương ứng (research 27/12/2026, bổ sung 01/01/2027). */
  FL.HOT = ['portra', 'gold', 'kodachrome', 'arizona', 'pacific', 'classicneg', 'ccdnight', 'cine400d', 'burnport', 'superia', 'cinestill', 'r70s', 'y2kflash', 'classicchrome'];

  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
