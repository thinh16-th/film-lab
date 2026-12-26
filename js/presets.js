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
    preset: 'none', strength: 100,
    exposure: 0, contrast: 0, highlights: 0, shadows: 0, fade: 0,
    temp: 0, tint: 0, saturation: 0, vibrance: 0, density: 0,
    hsl: hslDefault(),
    splitShadowHue: 220, splitShadowAmt: 0, splitHighHue: 40, splitHighAmt: 0,
    grainAmt: 0, grainSize: 30, grainRough: 50,
    texType: 'none', texAmt: 50, texScale: 50, texBlend: 'overlay',
    halAmt: 0, halThreshold: 70, halSpread: 50,
    vignette: 0, dust: 0,
    soft: 0, aberr: 0, flash: 0, leak: 0, seed: 0, // ống kính, đèn, lọt sáng; seed: vị trí hạt, bụi, vệt sáng
    cam: 'none',
    frameAspect: 'none', frameFill: 'blur', frameColor: '#ffffff', framePad: 0,
    frameStyle: 'none', frameFit: 'cover', frameShift: 0, frameText: '', frameExif: 'on',
    stampFmt: 'none', stampColor: 'orange', stampPos: 'br', stampDate: '', // stampDate rỗng: ngày chụp của từng ảnh
  };

  const S = [-100, 100], U = [0, 100], H = [0, 360];
  FL.RANGES = {
    strength: U,
    exposure: S, contrast: S, highlights: S, shadows: S, fade: U,
    temp: S, tint: S, saturation: S, vibrance: S, density: U,
    splitShadowHue: H, splitShadowAmt: U, splitHighHue: H, splitHighAmt: U,
    grainAmt: U, grainSize: U, grainRough: U,
    texAmt: U, texScale: U,
    halAmt: U, halThreshold: U, halSpread: U,
    vignette: U, dust: U, soft: U, aberr: U, flash: U, leak: U, seed: [0, 999],
    framePad: [0, 30], frameShift: S,
  };

  FL.ENUMS = {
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
    filter: ['preset', 'strength'],
    adjust: ['exposure', 'contrast', 'highlights', 'shadows', 'fade', 'temp', 'tint', 'saturation', 'vibrance', 'density', 'hsl',
      'splitShadowHue', 'splitShadowAmt', 'splitHighHue', 'splitHighAmt'],
    texture: ['grainAmt', 'grainSize', 'grainRough', 'texType', 'texAmt', 'texScale', 'texBlend',
      'halAmt', 'halThreshold', 'halSpread', 'vignette', 'dust', 'soft', 'aberr', 'flash', 'leak', 'seed'],
    camera: ['cam'],
  };
  const copy = (v) => JSON.parse(JSON.stringify(v));
  FL.keysChanged = (r, keys) => keys.some((k) => JSON.stringify(r[k]) !== JSON.stringify(FL.DEFAULT_RECIPE[k]));
  FL.resetKeys = (r, keys) => { for (const k of keys) r[k] = copy(FL.DEFAULT_RECIPE[k]); };
  FL.presetById = (id) => FL.PRESETS.find((p) => p.id === id) || null;
  /** Hạt, quầng, chất liệu đi kèm một filter; chỉ áp khi user bấm. */
  FL.presetTexture = function (p) {
    const full = FL.normalizeRecipe(p.recipe), out = {};
    for (const k of FL.PARTS.texture) if (k !== 'seed') out[k] = full[k];
    return out;
  };

  const ADD_KEYS = ['exposure', 'contrast', 'highlights', 'shadows', 'fade', 'temp', 'tint', 'vibrance', 'density'];
  /** Gộp filter (theo cường độ) với phần chỉnh tay thành thông số để vẽ. */
  FL.effective = function (r) {
    const p = FL.presetById(r.preset), f = p ? p.recipe : {}, k = r.strength / 100;
    const out = { ...r, hsl: {} };
    for (const key of ADD_KEYS) out[key] = r[key] + (f[key] || 0) * k;
    out.fade = Math.min(100, out.fade);
    out.density = Math.min(100, out.density);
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

  FL.PRESET_CATS = [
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
  ];

  /* Màu film đậm lên thì sẫm lại, khác với tăng bão hòa của ảnh số. Mức nền theo nhóm, filter nào khai riêng thì giữ. */
  const DENSITY = { neg: 18, slide: 26, cine: 20 };
  for (const p of FL.PRESETS) if (p.recipe.density === undefined && DENSITY[p.cat]) p.recipe.density = DENSITY[p.cat];
  /** Film đáng thử trước, xếp theo độ phổ biến của kiểu màu tương ứng (research 27/12/2026). */
  FL.HOT = ['portra', 'gold', 'kodachrome', 'classicneg', 'superia', 'cinestill', 'y2kflash', 'classicchrome'];

  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
