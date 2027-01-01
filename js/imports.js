/* Nhập preset Lightroom (XMP) và LUT .cube. Phần đọc file là hàm thuần; kho LUT nằm trong IndexedDB. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});
  const baseName = (file) => String(file || '').replace(/\.[^.]+$/, '').trim() || 'Không tên';
  const clampN = (v, a, b) => Math.min(b, Math.max(a, v));

  /* ---------- XMP ---------- */
  const unescape = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|quot|apos|amp);/gi, (all, k) => {
    if (k[0] !== '#') return { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[k.toLowerCase()];
    const n = k[1].toLowerCase() === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return n <= 0x10FFFF ? String.fromCodePoint(n) : all;
  });
  const BANDS = { Red: 'red', Orange: 'orange', Yellow: 'yellow', Green: 'green', Aqua: 'aqua', Blue: 'blue', Purple: 'purple', Magenta: 'magenta' };
  /* Hệ số đổi sang thang của Film Lab. Phơi sáng: 1 stop là 2^(1/2,2) trên ảnh đã nén gamma, còn 100 ở đây là 2^1,5. */
  const MAP = {
    Exposure2012: ['exposure', 100 / 2.2 / 1.5], Contrast2012: ['contrast', 0.6], Highlights2012: ['highlights', 0.6], Shadows2012: ['shadows', 0.6],
    Whites2012: ['whites', 1], Blacks2012: ['blacks', 1], Clarity2012: ['clarity', 1], Dehaze: ['dehaze', 1], Sharpness: ['sharp', 0.5],
    Vibrance: ['vibrance', 0.8], Saturation: ['saturation', 1], IncrementalTemperature: ['temp', 0.6], IncrementalTint: ['tint', 0.6],
    SplitToningShadowHue: ['splitShadowHue', 1], SplitToningShadowSaturation: ['splitShadowAmt', 0.7], SplitToningHighlightHue: ['splitHighHue', 1], SplitToningHighlightSaturation: ['splitHighAmt', 0.7],
  };
  const GRAIN = { GrainAmount: ['grainAmt', 0.8], GrainSize: ['grainSize', 1], GrainFrequency: ['grainRough', 1] };
  const COMMON_PROFILE = /^(adobe (standard|color|portrait|landscape|neutral|vivid|monochrome)( b&w)?|embedded|camera standard|default.*)$/i;

  /** Đường cong theo vùng của Lightroom: mỗi thanh đẩy một phần tư thang sáng. */
  function regional(get) {
    const v = ['ParametricShadows', 'ParametricDarks', 'ParametricLights', 'ParametricHighlights'].map((k) => get(k) / 100);
    if (!v.some(Boolean)) return null;
    const s = [0, ...[['ParametricShadowSplit', 25], ['ParametricMidtoneSplit', 50], ['ParametricHighlightSplit', 75]].map(([k, d]) => (get(k) || d) / 100), 1];
    return (x) => {
      let y = x;
      for (let i = 0; i < 4; i++) {
        const mid = (s[i] + s[i + 1]) / 2, half = Math.max(0.15, s[i + 1] - s[i]), t = Math.abs(x - mid) / half;
        if (t < 1) y += v[i] * 0.09 * (1 + Math.cos(Math.PI * t)) / 2 * Math.min(1, 8 * x, 8 * (1 - x));
      }
      return clampN(y, 0, 1);
    };
  }

  /** Đọc preset. Trả về {name, recipe, only: các trường preset này quyết định, missing: phần Film Lab không có}. */
  function parseXmp(text, file) {
    const full = String(text || ''), missing = [];
    if (!/crs:[A-Z]/.test(full)) throw new Error('không phải preset Lightroom (XMP)');
    // Profile và vùng chọn mang bộ thông số riêng, trùng tên với thông số của cả ảnh
    const cut = (s, tag) => s.replace(new RegExp(`<crs:${tag}\\b[^>]*?(/>|>[\\s\\S]*?</crs:${tag}>)`, 'g'), '');
    const look = /<crs:Look\b[\s\S]*?\bcrs:Name(?:="([^"]*)"|>([^<]*)<)/.exec(full);
    const s = ['Look', 'MaskGroupBasedCorrections', 'GradientBasedCorrections', 'CircularGradientBasedCorrections', 'PaintBasedCorrections', 'RetouchAreas', 'RetouchInfo'].reduce(cut, full);
    const raw = (k) => { const m = new RegExp(`\\bcrs:${k}\\s*=\\s*(?:"([^"]*)"|'([^']*)')|<crs:${k}>\\s*([^<]*?)\\s*</crs:${k}>`).exec(s); return m ? unescape(m[1] || m[2] || m[3] || '') : ''; };
    const num = (k) => { const n = parseFloat(raw(k)); return Number.isFinite(n) ? n : 0; };
    const points = (k) => {
      const m = new RegExp(`<crs:${k}>([\\s\\S]*?)</crs:${k}>`).exec(s);
      return m ? [...m[1].matchAll(/<rdf:li[^>]*>\s*([\d.]+)\s*,\s*([\d.]+)\s*<\/rdf:li>/g)].map((x) => [+x[1], +x[2]]) : [];
    };
    const r = { v: 2, hsl: {}, curve: {} };
    for (const [k, [to, f]] of Object.entries(MAP)) r[to] = num(k) * f;
    const mono = /true/i.test(raw('ConvertToGrayscale')) || /black/i.test(raw('Treatment'));
    for (const [k, to] of Object.entries(BANDS)) r.hsl[to] = mono ? [0, 0, num('GrayMixer' + k)] : [num('HueAdjustment' + k), num('SaturationAdjustment' + k), num('LuminanceAdjustment' + k)];
    if (mono) r.saturation = -100;
    for (const [to, tail] of [['m', ''], ['r', 'Red'], ['g', 'Green'], ['b', 'Blue']]) r.curve[to] = points('ToneCurvePV2012' + tail);
    const zone = regional(num);
    if (zone) {
      const t = FL.curveTable(FL.normalizeRecipe({ v: 2, curve: { m: r.curve.m } }));
      r.curve.m = Array.from({ length: 17 }, (_, i) => { const x = Math.min(255, i * 16), y = Math.round(zone(x / 255) * 255); return [x, t ? t[y * 4 + 3] * 255 : y]; });
    }
    const only = [...FL.PARTS.filter, ...FL.PARTS.adjust];
    if (num('GrainAmount') > 0) for (const [k, [to, f]] of Object.entries(GRAIN)) { if (raw(k)) r[to] = num(k) * f; only.push(to); }
    if (num('PostCropVignetteAmount') < 0) { r.vignette = -num('PostCropVignetteAmount'); only.push('vignette'); }

    const any = (...keys) => keys.some((k) => num(k) !== 0), lack = (on, label) => { if (on) missing.push(label); };
    lack(raw('Temperature') || any('Tint'), 'nhiệt độ màu theo Kelvin');
    lack(any('Exposure', 'Contrast', 'HighlightRecovery', 'FillLight', 'Clarity') && !/2012=|2012>/.test(s), 'thông số của Lightroom đời cũ');
    lack(any('Texture'), 'kết cấu (Texture)');
    lack(any('ShadowTint', 'RedHue', 'RedSaturation', 'GreenHue', 'GreenSaturation', 'BlueHue', 'BlueSaturation'), 'hiệu chuẩn màu (Calibration)');
    lack(any('ColorGradeMidtoneSat', 'ColorGradeGlobalSat', 'ColorGradeMidtoneLum', 'ColorGradeGlobalLum', 'ColorGradeShadowLum', 'ColorGradeHighlightLum'), 'phân màu vùng giữa và độ sáng (Color Grading)');
    lack(any('PostCropVignetteAmount') && num('PostCropVignetteAmount') > 0, 'viền sáng');
    lack(any('LuminanceSmoothing'), 'khử nhiễu');
    lack(/MaskGroupBasedCorrections|GradientBasedCorrections|PaintBasedCorrections/.test(full) && !/<crs:\w*Corrections\s*\/>/.test(full), 'chỉnh theo vùng chọn');
    const profile = look ? unescape(look[1] || look[2] || '') : raw('CameraProfile');
    lack(profile && !COMMON_PROFILE.test(profile), `profile màu "${profile}"`);

    const named = /<crs:Name>\s*<rdf:Alt>\s*<rdf:li[^>]*>([^<]*)<\/rdf:li>/.exec(s);
    const name = (named ? unescape(named[1]).trim() : '') || baseName(file);
    return { name: name.slice(0, 40), recipe: FL.normalizeRecipe(r), only, missing };
  }

  /* ---------- LUT ---------- */
  /** Đọc .cube. Trả về {name, size, data}: bộ ba đỏ, lục, lam; đỏ chạy nhanh nhất. LUT 1D được trải ra 3D. */
  function parseCube(text, file) {
    let name = '', size = 0, dim = 0, n = 0, data = null;
    for (const line of String(text || '').split(/\r\n|\n|\r/)) {
      const t = line.trim();
      if (!t || t[0] === '#') continue;
      if (/^[A-Za-z]/.test(t)) {
        const [key, ...rest] = t.split(/\s+/), nums = rest.map(Number);
        if (key === 'TITLE') name = t.slice(5).trim().replace(/^"|"$/g, '');
        else if (key === 'LUT_3D_SIZE' || key === 'LUT_1D_SIZE') {
          if (data) throw new Error('file chứa nhiều LUT, chưa hỗ trợ');
          dim = key === 'LUT_3D_SIZE' ? 3 : 1; size = nums[0];
          if (!Number.isInteger(size) || size < 2 || size > (dim === 3 ? 65 : 65536)) throw new Error('cỡ LUT không hỗ trợ');
          data = new Float32Array(3 * (dim === 3 ? size ** 3 : size));
        } else if ((key === 'DOMAIN_MIN' && nums.some((v) => v !== 0)) || (key === 'DOMAIN_MAX' && nums.some((v) => v !== 1)) || (/^LUT_\dD_INPUT_RANGE$/.test(key) && (nums[0] !== 0 || nums[1] !== 1))) throw new Error('LUT dành cho ảnh log hoặc HDR, chưa hỗ trợ');
        continue;
      }
      if (!data) throw new Error('không phải file .cube');
      const v = t.split(/\s+/).map(Number);
      if (v.length < 3 || !v.slice(0, 3).every(Number.isFinite)) throw new Error('có dòng không đọc được');
      if (n + 3 > data.length) throw new Error('số dòng không khớp cỡ LUT');
      for (let j = 0; j < 3; j++) data[n++] = clampN(v[j], 0, 1);
    }
    if (!data) throw new Error('không phải file .cube');
    if (n !== data.length) throw new Error('số dòng không khớp cỡ LUT');
    if (dim === 1) {
      const N = 33, out = new Float32Array(3 * N ** 3), read = (x, j) => { const p = x * (size - 1), i = Math.min(size - 2, Math.floor(p)); return data[i * 3 + j] + (data[i * 3 + 3 + j] - data[i * 3 + j]) * (p - i); };
      let k = 0;
      for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) { out[k++] = read(r / (N - 1), 0); out[k++] = read(g / (N - 1), 1); out[k++] = read(b / (N - 1), 2); }
      data = out; size = N;
    }
    return { name: (name || baseName(file)).slice(0, 40), size, data };
  }

  /* LUT đang có trên máy: mã -> {id, name, size, data}. Bộ vẽ đọc từ đây. */
  FL.luts = new Map();
  let ready = null;
  const open = () => ready || (ready = new Promise((ok, no) => {
    const q = root.indexedDB.open('filmlab-lut', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('lut', { keyPath: 'id' });
    q.onsuccess = () => { q.result.onclose = () => { ready = null; }; ok(q.result); };
    q.onerror = () => { ready = null; no(q.error); };
  }));
  const run = async (mode, f) => {
    const db = await open();
    return new Promise((ok, no) => {
      const t = db.transaction('lut', mode), q = f(t.objectStore('lut'));
      t.oncomplete = () => ok(q.result);
      t.onerror = t.onabort = () => no(t.error || new Error('không ghi được'));
    });
  };
  const shelf = {
    async load() { for (const x of await run('readonly', (s) => s.getAll())) FL.luts.set(x.id, x); },
    put: (x) => { FL.luts.set(x.id, x); return run('readwrite', (s) => s.put(x)); },
    /** Chỉ xoá khỏi kho; bản trong bộ nhớ giữ tới khi đóng trang vì ảnh đang mở có thể còn dùng. */
    del: (id) => run('readwrite', (s) => s.delete(id)),
  };

  FL.imports = { parseXmp, parseCube, shelf };
  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
