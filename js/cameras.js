/* Film Lab — các máy ảnh dựng sẵn. Một máy = màu film + chất liệu + khung + dấu ngày. Tên và hình vẽ là của app, không theo máy thật.
   Chọn máy không cắt ảnh và không đụng phần Chỉnh. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});

  FL.CAM_CATS = [{ id: 'film', name: 'Phim cuộn' }, { id: 'inst', name: 'Lấy liền' }, { id: 'digi', name: 'Kỹ thuật số, giải trí' }];
  /* body: hình thân máy {c: màu thân, t: màu nắp, k: kiểu}. look: màu film; tex: chất liệu; frame: khung; date: dấu ngày. */
  FL.CAMERAS = [
    { id: 'compact', cat: 'film', name: 'Compact 35', line: 'Du lịch, nắng ấm', body: { c: '#2f3236', t: '#b9bdc1', k: 'compact' },
      look: { preset: 'gold' }, tex: { grainAmt: 26, grainSize: 34, halAmt: 14, vignette: 14, soft: 8, aberr: 10 }, frame: { frameStyle: 'white', framePad: 5 }, date: { stampFmt: 'dmy' } },
    { id: 'single', cat: 'film', name: 'Dùng một lần', line: 'Tiệc đêm, flash gắt', body: { c: '#e3b32c', t: '#2b6b4f', k: 'single' },
      look: { preset: 'superia' }, tex: { grainAmt: 42, grainSize: 46, halAmt: 14, vignette: 24, soft: 26, aberr: 30, flash: 55, leak: 28 }, frame: {}, date: { stampFmt: 'dmy' } },
    { id: 'pro', cat: 'film', name: 'Chân dung 120', line: 'Da mềm, màu dịu', body: { c: '#3b3633', t: '#c8b79a', k: 'waist' },
      look: { preset: 'portra' }, tex: { grainAmt: 10, grainSize: 22, halAmt: 8, soft: 6 }, frame: { frameStyle: 'film120', framePad: 5 }, date: {} },
    { id: 'strip', cat: 'film', name: 'Cuộn 35mm', line: 'Lộ lỗ phim trên nền trắng', body: { c: '#6e2f25', t: '#d7d3cb', k: 'range' },
      look: { preset: 'classicneg' }, tex: { grainAmt: 26, grainSize: 40, halAmt: 12, vignette: 8 }, frame: { frameStyle: 'film', framePad: 5 }, date: {} },
    { id: 'night', cat: 'film', name: 'Cine đêm', line: 'Đèn đường, quầng đỏ', body: { c: '#25303d', t: '#7f8c99', k: 'cine' },
      look: { preset: 'cinestill' }, tex: { grainAmt: 30, grainSize: 44, halAmt: 60, halThreshold: 62, halSpread: 60, soft: 10 }, frame: {}, date: {} },
    { id: 'natura', cat: 'film', name: 'Đêm không đèn', line: 'Quán, phố tối, giữ ánh đèn thật', body: { c: '#8e9a8c', t: '#dfe3da', k: 'compact' },
      look: { preset: 'natura' }, tex: { grainAmt: 34, grainSize: 34, grainRough: 60, halAmt: 14, soft: 6 }, frame: {}, date: {} },
    { id: 'gold400', cat: 'film', name: 'Chiều vàng', line: 'Nắng xiên, da ấm, quầng đèn', body: { c: '#7a4a2a', t: '#d9b98c', k: 'slr' },
      look: { preset: 'cine400d' }, tex: { grainAmt: 18, grainSize: 30, halAmt: 42, halThreshold: 70, halSpread: 52, soft: 5 }, frame: {}, date: {} },
    { id: 'street', cat: 'film', name: 'Đường phố', line: 'Đen trắng, tương phản', body: { c: '#1f2022', t: '#8d9093', k: 'range' },
      look: { preset: 'trix' }, tex: { grainAmt: 44, grainSize: 45, grainRough: 60, vignette: 14 }, frame: { frameStyle: 'white', framePad: 6 }, date: {} },
    { id: 'slidecam', cat: 'film', name: 'Slide', line: 'Phong cảnh, màu đậm', body: { c: '#4a4d52', t: '#d9d9d6', k: 'slr' },
      look: { preset: 'kodachrome' }, tex: { grainAmt: 10, grainSize: 22, vignette: 12 }, frame: { frameStyle: 'slide', frameColor: '#f4f1ea' }, date: {} },
    { id: 'mini', cat: 'inst', name: 'Mini', line: 'Tấm nhỏ, viết được lên viền', body: { c: '#a9d3dc', t: '#f3f1ea', k: 'instant' },
      look: { preset: 'instant' }, tex: { grainAmt: 6, grainSize: 20, halAmt: 8, vignette: 14, soft: 16, flash: 22 }, frame: { frameStyle: 'mini' }, date: {} },
    { id: 'square', cat: 'inst', name: 'Vuông', line: 'Đồ ăn, bạn bè', body: { c: '#e9a7a2', t: '#f3f1ea', k: 'instant' },
      look: { preset: 'instant' }, tex: { grainAmt: 6, grainSize: 20, halAmt: 8, vignette: 12, soft: 14 }, frame: { frameStyle: 'square' }, date: {} },
    { id: 'widecam', cat: 'inst', name: 'Rộng', line: 'Nhóm đông, cảnh rộng', body: { c: '#35383d', t: '#c4c6c8', k: 'instant' },
      look: { preset: 'instant' }, tex: { grainAmt: 6, grainSize: 20, halAmt: 8, vignette: 12, soft: 12 }, frame: { frameStyle: 'wide' }, date: {} },
    { id: 'peel', cat: 'inst', name: 'Cổ điển', line: 'Phai ấm, đáy viền dày', body: { c: '#efe6d2', t: '#3a3633', k: 'fold' },
      look: { preset: 'polaroid' }, tex: { grainAmt: 16, grainSize: 30, halAmt: 14, vignette: 18, soft: 22 }, frame: { frameStyle: 'classic', frameColor: '#fbf8f0' }, date: {} },
    { id: 'ccd', cat: 'digi', name: 'CCD', line: 'Y2K, hơi lạnh', body: { c: '#c9ccd2', t: '#9aa0a8', k: 'digi' },
      look: { preset: 'ccd' }, tex: { grainAmt: 14, grainSize: 14, grainRough: 80, halAmt: 18, halThreshold: 78, halSpread: 30, aberr: 14 }, frame: {}, date: { stampFmt: 'ymd' } },
    { id: 'ccdwarm', cat: 'digi', name: 'CCD ấm', line: 'Da hồng, sáng trong', body: { c: '#d9c7b8', t: '#a98f7c', k: 'digi' },
      look: { preset: 'ccdwarm' }, tex: { grainAmt: 12, grainSize: 13, grainRough: 80, halAmt: 14, halThreshold: 80, halSpread: 32, soft: 6, aberr: 16, flash: 18 }, frame: {}, date: { stampFmt: 'ymd' } },
    { id: 'ccdnight', cat: 'digi', name: 'CCD đêm', line: 'Da trắng sứ, bóng xanh đen', body: { c: '#39455c', t: '#aab4c6', k: 'digi' },
      look: { preset: 'ccdnight' }, tex: { grainAmt: 14, grainSize: 12, grainRough: 80, halAmt: 18, halThreshold: 80, halSpread: 34, flash: 55, aberr: 8 }, frame: {}, date: { stampFmt: 'ymd' } },
    { id: 'keychain', cat: 'digi', name: 'Móc khóa', line: 'Ảnh bé, vỡ nhẹ, vui mắt', body: { c: '#f0c83c', t: '#d8432e', k: 'key' },
      look: { preset: 'keychain' }, tex: { grainAmt: 18, grainSize: 20, grainRough: 90, lofi: 55, vignette: 12, flash: 14 }, frame: {}, date: {} },
    { id: 'snap', cat: 'digi', name: 'Snap', line: 'Phố, màu rực, tương phản gắt', body: { c: '#26282b', t: '#3a3d41', k: 'compact' },
      look: { preset: 'positive' }, tex: { grainAmt: 14, grainSize: 18, grainRough: 75, vignette: 24 }, frame: {}, date: {} },
    { id: 'flash', cat: 'digi', name: 'Flash Y2K', line: 'Chủ thể sáng, nền tối', body: { c: '#e7a9c4', t: '#cfd2d8', k: 'digi' },
      look: { preset: 'y2kflash' }, tex: { grainAmt: 16, grainSize: 12, grainRough: 80, halAmt: 22, halThreshold: 80, halSpread: 40, flash: 70, aberr: 10 }, frame: {}, date: { stampFmt: 'time', stampColor: 'white' } },
    { id: 'toy', cat: 'digi', name: 'Đồ chơi', line: 'Lóa sáng, tối góc, bất ngờ', body: { c: '#2d6f8f', t: '#e2683c', k: 'toy' },
      look: { preset: 'lomo' }, tex: { grainAmt: 30, grainSize: 42, halAmt: 16, vignette: 55, soft: 40, aberr: 60, leak: 55 }, frame: { frameStyle: 'white', framePad: 6 }, date: {} },
  ];
  FL.cameraById = (id) => FL.CAMERAS.find((c) => c.id === id) || null;

  /* Bốn phần của một máy; mỗi phần bật tắt riêng được. */
  FL.CAM_PARTS = {
    look: { name: 'Màu film', keys: FL.PARTS.filter },
    tex: { name: 'Chất liệu', keys: FL.PARTS.texture.filter((k) => k !== 'seed') },
    frame: { name: 'Khung', keys: ['frameStyle', 'framePad', 'frameColor'] },
    date: { name: 'Dấu ngày', keys: ['stampFmt', 'stampColor', 'stampPos'] },
  };
  /** Ghi một phần của máy vào công thức; on = false thì đưa phần đó về gốc. */
  FL.setCamPart = function (r, cam, part, on) {
    const framed = part === 'frame' && on && !!cam.frame.frameStyle;
    if (part === 'frame' && r.frameAspect !== 'none') { // đang dùng nền theo tỉ lệ: chỉ thay khi máy có khung riêng
      if (!framed) return;
      FL.resetKeys(r, ['frameAspect', 'frameFill']);
    }
    FL.resetKeys(r, FL.CAM_PARTS[part].keys);
    if (on) Object.assign(r, cam[part]);
  };
  FL.camHasPart = (cam, part) => Object.keys(cam[part]).length > 0;
  /** Phần đó của công thức có đang khác gốc không. */
  FL.camPartOn = (r, part) => (part === 'frame' ? r.frameStyle !== 'none' : FL.keysChanged(r, FL.CAM_PARTS[part].keys));
  /** Công thức có còn đúng như máy đã chọn không. */
  FL.camExact = (r, cam) => Object.keys(FL.CAM_PARTS).every((p) => {
    const t = {};
    FL.resetKeys(t, FL.CAM_PARTS[p].keys);
    Object.assign(t, cam[p]);
    return FL.CAM_PARTS[p].keys.every((k) => r[k] === t[k]);
  });
  FL.applyCamera = function (r, cam) {
    for (const p of Object.keys(FL.CAM_PARTS)) FL.setCamPart(r, cam, p, true);
    r.cam = cam.id;
  };

  /** Gợi ý máy theo cảnh. s: kết quả FL.analyze của khung ngắm; front: đang dùng camera trước. Trả về {why, ids}. */
  FL.suggestCams = function (s, front) {
    if (s.meanL < 0.16) return { why: 'cảnh rất tối', ids: front ? ['ccdnight', 'flash', 'natura'] : ['natura', 'night', 'ccdnight', 'flash'] };
    if (s.meanL < 0.3) return { why: 'cảnh thiếu sáng', ids: front ? ['ccdnight', 'natura', 'ccdwarm'] : ['night', 'natura', 'single', 'ccdnight'] };
    if (front) return { why: 'chụp chân dung', ids: ['ccdwarm', 'ccd', 'mini', 'pro'] };
    if (s.blue > 0.22) return { why: 'nhiều trời xanh', ids: ['slidecam', 'compact', 'snap', 'ccd'] };
    if (s.green > 0.22) return { why: 'nhiều cây xanh', ids: ['pro', 'strip', 'compact', 'peel'] };
    if (s.skin > 0.18) return { why: 'có nhiều màu da', ids: ['pro', 'ccdwarm', 'mini', 'gold400'] };
    if (s.warm > 0.1) return { why: 'ánh sáng ấm', ids: ['gold400', 'compact', 'square', 'peel'] };
    if (s.meanSat < 0.12) return { why: 'cảnh ít màu', ids: ['street', 'snap', 'strip', 'peel'] };
    return { why: 'cảnh sáng', ids: ['compact', 'ccd', 'strip', 'snap'] };
  };

  /** Hình thân máy, viewBox 0 0 96 72. */
  FL.cameraSvg = function (cam) {
    const { c, t, k } = cam.body, ink = '#17181a';
    const box = (x, y, w, h, r, f) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}"/>`;
    const lens = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${ink}"/><circle cx="${x}" cy="${y}" r="${r * 0.66}" fill="#2f4a5c"/><circle cx="${x}" cy="${y}" r="${r * 0.36}" fill="#0c1218"/><circle cx="${x - r * 0.25}" cy="${y - r * 0.28}" r="${r * 0.14}" fill="#e9f2f5"/>`;
    const flash = (x, y, w, h) => box(x, y, w, h, 1.5, '#f7f3df') + box(x + 1.5, y + 1.5, w - 3, h - 3, 1, '#dcd9c8');
    const eye = (x, y) => box(x, y, 9, 7, 1.5, ink);
    const art = {
      compact: () => box(8, 18, 80, 42, 8, c) + box(8, 18, 80, 11, 6, t) + flash(66, 20, 15, 8) + eye(42, 20) + box(16, 12, 12, 6, 2, '#c5472a') + lens(46, 43, 15),
      single: () => box(10, 14, 76, 46, 4, c) + box(10, 34, 76, 14, 0, t) + flash(66, 18, 15, 11) + eye(42, 18) + lens(46, 42, 11) + `<circle cx="20" cy="22" r="4" fill="${ink}"/>`,
      waist: () => box(24, 8, 48, 12, 3, t) + box(20, 18, 56, 46, 4, c) + box(76, 34, 7, 12, 2, t) + lens(48, 42, 17),
      range: () => box(6, 22, 84, 40, 7, c) + box(6, 22, 84, 13, 6, t) + box(16, 15, 14, 7, 2, t) + box(70, 17, 9, 5, 1.5, '#c5472a') + eye(20, 25) + box(62, 25, 14, 7, 1.5, ink) + lens(47, 45, 14),
      slr: () => `<path d="M34 24 41 10h16l7 14z" fill="${t}"/>` + box(6, 22, 84, 40, 6, c) + box(6, 22, 84, 11, 5, t) + box(12, 16, 13, 7, 2, ink) + lens(49, 43, 17),
      cine: () => `<circle cx="34" cy="16" r="12" fill="${t}"/><circle cx="60" cy="16" r="12" fill="${t}"/><circle cx="34" cy="16" r="4" fill="${ink}"/><circle cx="60" cy="16" r="4" fill="${ink}"/>` + box(18, 26, 58, 36, 5, c) + `<path d="M76 38l14-8v26l-14-8z" fill="${ink}"/>` + lens(44, 44, 11),
      instant: () => box(12, 8, 72, 56, 13, c) + box(24, 55, 48, 5, 2, ink) + flash(60, 13, 16, 10) + eye(20, 14) + `<circle cx="47" cy="35" r="19" fill="${t}"/>` + lens(47, 35, 13),
      fold: () => `<path d="M20 12h56l8 30H12z" fill="${c}"/>` + box(8, 40, 80, 24, 4, c) + box(8, 40, 80, 4, 0, t) + box(20, 54, 56, 4, 2, ink) + eye(62, 18) + flash(22, 17, 16, 10) + lens(48, 28, 10),
      digi: () => box(8, 18, 80, 44, 9, c) + box(8, 18, 80, 9, 6, t) + box(18, 13, 14, 5, 2, t) + flash(24, 23, 13, 7) + `<circle cx="58" cy="41" r="17" fill="${t}"/>` + lens(58, 41, 13),
      key: () => `<circle cx="14" cy="18" r="8" fill="none" stroke="${ink}" stroke-width="3"/>` + box(16, 20, 68, 42, 7, c) + box(16, 50, 68, 12, 5, t) + flash(24, 25, 12, 7) + eye(68, 25) + lens(52, 40, 11),
      toy: () => box(12, 16, 72, 46, 8, c) + box(34, 8, 28, 10, 3, t) + eye(43, 10) + box(16, 21, 11, 11, 5, t) + `<circle cx="48" cy="41" r="18" fill="${t}"/>` + lens(48, 41, 12),
    };
    return `<svg class="camBody" viewBox="0 0 96 72" aria-hidden="true">${art[k]()}</svg>`;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
