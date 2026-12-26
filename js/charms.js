/* Film Lab — thư viện charm (hình dán) vẽ bằng vector, chia theo chủ đề. Tự vẽ, không dùng ảnh ngoài.
   Mỗi charm nằm trong ô 100 x 100, gồm các lớp [màu, path, nét?]:
   màu: c = màu chính (user đổi được), d = đậm hơn, l = nhạt hơn, w = trắng, k = nâu đen, hoặc mã #hex.
   Có số thứ ba = vẽ nét với độ dày đó thay vì tô. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});

  const n1 = (v) => +v.toFixed(2);
  const E = (x, y, a, b) => `M${n1(x - a)} ${y}a${a} ${b} 0 1 0 ${2 * a} 0a${a} ${b} 0 1 0 ${-2 * a} 0Z`;
  const O = (x, y, r) => E(x, y, r, r);
  const R = (x, y, w, h, r) => `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
  const star = (cx, cy, n, a, b) => {
    let s = '';
    for (let i = 0; i < n * 2; i++) {
      const r = i % 2 ? b : a, t = -Math.PI / 2 + i * Math.PI / n;
      s += `${i ? 'L' : 'M'}${n1(cx + r * Math.cos(t))} ${n1(cy + r * Math.sin(t))}`;
    }
    return s + 'Z';
  };
  const ring = (cx, cy, n, d, r) => Array.from({ length: n }, (_, i) => {
    const t = -Math.PI / 2 + i * 2 * Math.PI / n;
    return O(n1(cx + d * Math.cos(t)), n1(cy + d * Math.sin(t)), r);
  }).join('');
  const heart = (x, y, k) => { // tâm (x, y), nửa rộng ~ 40k
    const p = (a, b) => `${n1(x + a * k)} ${n1(y + b * k)}`;
    return `M${p(0, 36)}C${p(-60, 0)} ${p(-42, -38)} ${p(-20, -36)}C${p(-8, -35)} ${p(0, -26)} ${p(0, -18)}C${p(0, -26)} ${p(8, -35)} ${p(20, -36)}C${p(42, -38)} ${p(60, 0)} ${p(0, 36)}Z`;
  };
  const sparkle = (x, y, r) => `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`;

  FL.CHARM_THEMES = [
    { id: 'face', name: 'Cảm xúc' }, { id: 'animal', name: 'Động vật' },
    { id: 'love', name: 'Tình yêu' }, { id: 'nature', name: 'Thiên nhiên' }, { id: 'food', name: 'Ăn uống' },
    { id: 'travel', name: 'Du lịch' }, { id: 'party', name: 'Lễ hội' }, { id: 'journal', name: 'Sổ tay' },
  ];

  FL.CHARMS = [
    // Tình yêu
    { id: 'heart', theme: 'love', name: 'Trái tim', color: '#ef6f7f', layers: [['c', heart(50, 50, 1.05)], ['l', E(32, 33, 7, 5)]] },
    { id: 'hearts', theme: 'love', name: 'Hai trái tim', color: '#f08fa3', layers: [['c', heart(38, 42, 0.72)], ['d', heart(68, 64, 0.56)], ['l', E(26, 30, 5, 3.5)]] },
    { id: 'letter', theme: 'love', name: 'Lá thư', color: '#f5c6cb', layers: [['c', R(10, 24, 80, 54, 5)], ['d', 'M12 27L50 56L88 27', 3], ['#e2556a', heart(50, 56, 0.3)]] },
    { id: 'arrowheart', theme: 'love', name: 'Tim trúng tên', color: '#e8566b', layers: [['k', 'M8 74L92 26', 4], ['c', heart(50, 50, 0.85)], ['k', 'M92 26L78 27M92 26L85 38M8 74L18 60M14 78L26 71', 4]] },
    { id: 'lips', theme: 'love', name: 'Đôi môi', color: '#d9364f', layers: [['c', 'M6 48Q28 22 42 32Q50 37 58 32Q72 22 94 48Q72 80 50 80Q28 80 6 48Z'], ['d', 'M14 48Q34 44 50 49Q66 44 86 48Q66 58 50 57Q34 58 14 48Z']] },
    // Thiên nhiên
    { id: 'daisy', theme: 'nature', name: 'Hoa cúc', color: '#ffffff', layers: [['c', ring(50, 50, 8, 27, 14)], ['#f6b93b', O(50, 50, 15)]] },
    { id: 'blossom', theme: 'nature', name: 'Hoa anh đào', color: '#f7b7c8', layers: [['c', ring(50, 50, 5, 23, 19)], ['d', ring(50, 50, 5, 11, 3)], ['#f6d365', O(50, 50, 6)]] },
    { id: 'tulip', theme: 'nature', name: 'Tulip', color: '#ee7d6c', layers: [['#5f9360', 'M50 52V94', 5], ['#74a874', 'M50 90Q22 84 20 56Q44 62 50 90ZM50 90Q78 84 80 56Q56 62 50 90Z'], ['c', 'M26 14Q40 20 50 8Q60 20 74 14Q80 54 50 56Q20 54 26 14Z'], ['d', 'M50 10Q36 34 50 56Q64 34 50 10Z']] },
    { id: 'leaf', theme: 'nature', name: 'Nhành lá', color: '#7fa87a', layers: [['d', 'M50 94Q46 50 54 8', 3.5], ['c', 'M50 74Q20 74 14 52Q42 48 50 74ZM50 62Q80 62 88 40Q58 36 50 62ZM50 48Q24 46 20 26Q46 24 50 48ZM52 36Q74 34 78 14Q56 14 52 36Z']] },
    { id: 'sun', theme: 'nature', name: 'Mặt trời', color: '#f9b934', layers: [['c', star(50, 50, 12, 46, 30)], ['l', O(50, 50, 24)], ['k', O(42, 47, 2.5) + O(58, 47, 2.5)], ['k', 'M42 56Q50 63 58 56', 2.5]] },
    { id: 'cloud', theme: 'nature', name: 'Đám mây', color: '#cfe3f3', layers: [['c', O(30, 58, 18) + O(50, 44, 23) + O(71, 57, 18)], ['c', R(18, 54, 66, 22, 10)]] },
    { id: 'moon', theme: 'nature', name: 'Trăng và sao', color: '#f5d77f', layers: [['c', 'M62 10A42 42 0 1 0 90 66A34 34 0 1 1 62 10Z'], ['d', star(76, 34, 5, 11, 4.8)]] },
    { id: 'butterfly', theme: 'nature', name: 'Bươm bướm', color: '#8fb4e3', layers: [['c', 'M50 48Q26 4 8 22Q2 50 48 54ZM50 48Q74 4 92 22Q98 50 52 54Z'], ['d', 'M48 54Q16 56 22 80Q38 94 50 58ZM52 54Q84 56 78 80Q62 94 50 58Z'], ['k', E(50, 54, 3, 19)], ['k', 'M50 36Q44 24 38 22M50 36Q56 24 62 22', 2]] },
    // Ăn uống
    { id: 'coffee', theme: 'food', name: 'Tách cà phê', color: '#f0e2cf', layers: [['c', 'M74 46H80A13 13 0 0 1 80 72H70', 6], ['c', 'M16 40H76V62Q76 84 54 84H38Q16 84 16 62Z'], ['#7a4b2e', E(46, 41, 28, 6)], ['d', 'M34 28Q28 20 34 12M50 28Q44 20 50 12', 3.5]] },
    { id: 'boba', theme: 'food', name: 'Trà sữa', color: '#d9a877', layers: [['#e2556a', 'M56 6L50 34', 6], ['c', 'M22 30H78L70 92H30Z'], ['l', 'M22 30H78L76 44H24Z'], ['w', R(16, 24, 68, 9, 4)], ['k', O(38, 82, 5) + O(50, 84, 5) + O(62, 82, 5) + O(44, 72, 5) + O(57, 72, 5)]] },
    { id: 'cake', theme: 'food', name: 'Bánh kem', color: '#f6b8c4', layers: [['#f3dcb4', 'M12 50H88V82Q88 86 84 86H16Q12 86 12 82Z'], ['c', 'M12 50Q12 36 26 36H74Q88 36 88 50V58Q82 68 75 58Q69 68 62 58Q56 70 50 58Q44 68 37 58Q31 70 25 58Q18 68 12 58Z'], ['#d9364f', O(50, 28, 9)], ['#5f9360', 'M50 20Q54 10 62 10', 3]] },
    { id: 'cherry', theme: 'food', name: 'Quả cherry', color: '#d9364f', layers: [['#5f9360', 'M30 62Q36 30 62 12M70 66Q70 34 62 12', 3.5], ['#74a874', 'M62 12Q80 4 92 18Q76 28 62 12Z'], ['c', O(29, 73, 18) + O(70, 76, 18)], ['l', E(22, 67, 4, 5.5) + E(63, 70, 4, 5.5)]] },
    { id: 'strawberry', theme: 'food', name: 'Dâu tây', color: '#e8505b', layers: [['c', 'M50 26Q84 14 86 42Q84 74 50 94Q16 74 14 42Q16 14 50 26Z'], ['#f9d57a', E(34, 46, 2, 3) + E(50, 42, 2, 3) + E(66, 46, 2, 3) + E(42, 60, 2, 3) + E(58, 60, 2, 3) + E(50, 76, 2, 3)], ['#74a874', 'M50 30Q36 36 24 24Q38 20 46 20L46 8H54V20Q62 20 76 24Q64 36 50 30Z']] },
    // Du lịch
    { id: 'plane', theme: 'travel', name: 'Máy bay giấy', color: '#ffffff', layers: [['c', 'M6 46L94 10L66 88L44 60Z'], ['#c8d3de', 'M94 10L44 60L42 84L54 72Z'], ['#9fb0c1', 'M94 10L44 60', 2]] },
    { id: 'camera', theme: 'travel', name: 'Máy ảnh', color: '#8c7b6b', layers: [['k', R(32, 18, 36, 16, 4)], ['c', R(8, 28, 84, 54, 8)], ['l', R(8, 28, 84, 14, 6)], ['k', O(50, 58, 20)], ['#9cc4dd', O(50, 58, 13)], ['w', O(45, 53, 4)], ['#f9b934', O(80, 36, 4)]] },
    { id: 'pin', theme: 'travel', name: 'Ghim bản đồ', color: '#e8505b', layers: [['c', 'M50 94Q18 58 18 38A32 32 0 0 1 82 38Q82 58 50 94Z'], ['w', O(50, 38, 13)]] },
    { id: 'suitcase', theme: 'travel', name: 'Va li', color: '#5b9aa0', layers: [['k', 'M38 26V14H62V26', 5], ['c', R(14, 26, 72, 60, 8)], ['d', 'M32 26V86M68 26V86', 5], ['#f9d57a', star(50, 56, 5, 12, 5.2)]] },
    { id: 'mountain', theme: 'travel', name: 'Núi', color: '#7c97ab', layers: [['#f9b934', O(76, 28, 11)], ['d', 'M40 84L68 36L96 84Z'], ['c', 'M4 84L38 20L72 84Z'], ['w', 'M38 20L50 43L43 39L37 47L31 39L26 43Z']] },
    { id: 'ticket', theme: 'travel', name: 'Vé', color: '#f4c37d', layers: [['c', 'M6 30H94V44A7 7 0 0 0 94 58V72H6V58A7 7 0 0 0 6 44Z'], ['d', 'M68 33V39M68 45V51M68 57V63M68 68V71', 2.5], ['d', 'M18 43H56M18 52H48M18 61H52', 3.5]] },
    // Lễ hội
    { id: 'balloon', theme: 'party', name: 'Bong bóng', color: '#6fa8dc', layers: [['k', 'M50 72Q42 82 50 96', 2], ['c', E(50, 38, 27, 32)], ['c', 'M50 68L44 76H56Z'], ['l', E(40, 26, 5, 8)]] },
    { id: 'gift', theme: 'party', name: 'Hộp quà', color: '#7bb274', layers: [['c', R(16, 46, 68, 44, 4)], ['l', R(10, 32, 80, 17, 4)], ['#e8505b', R(43, 32, 14, 58, 0.5)], ['#e8505b', 'M50 32Q24 30 28 14Q42 8 50 32ZM50 32Q76 30 72 14Q58 8 50 32Z']] },
    { id: 'hat', theme: 'party', name: 'Mũ sinh nhật', color: '#a58bd4', layers: [['c', 'M50 16L82 86Q50 98 18 86Z'], ['#f9d57a', 'M40 38L62 42L66 51L36 47ZM30 60L72 66L77 75L25 70Z'], ['#f08fa3', O(50, 14, 9)]] },
    { id: 'tree', theme: 'party', name: 'Cây thông', color: '#4f8a5b', layers: [['#8a5a3b', R(43, 80, 14, 14, 1)], ['c', 'M50 12L72 40H62L80 62H68L88 84H12L32 62H20L38 40H28Z'], ['#e8505b', O(42, 50, 4) + O(60, 70, 4) + O(30, 76, 4)], ['#f9d57a', O(56, 34, 3.5) + O(44, 68, 3.5) + star(50, 12, 5, 11, 5)]] },
    { id: 'snow', theme: 'party', name: 'Bông tuyết', color: '#9cc9e8', layers: [['c', [0, 60, 120].map((a) => {
      const t = a * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
      const p = (x, y) => `${n1(50 + x * c - y * s)} ${n1(50 + x * s + y * c)}`;
      return `M${p(0, -42)}L${p(0, 42)}M${p(-11, -36)}L${p(0, -24)}L${p(11, -36)}M${p(-11, 36)}L${p(0, 24)}L${p(11, 36)}`;
    }).join(''), 5]] },
    { id: 'confetti', theme: 'party', name: 'Pháo giấy', color: '#f4a340', layers: [['c', 'M8 92L30 36L64 70Z'], ['d', 'M20 62L38 80L26 85L14 77Z'], ['#e8505b', O(56, 22, 4.5) + R(78, 52, 9, 9, 1)], ['#5b9aa0', O(84, 32, 4.5) + R(40, 12, 8, 8, 1)], ['#a58bd4', star(72, 14, 5, 8, 3.5) + star(88, 74, 5, 7, 3)], ['#6fa8dc', 'M48 50Q58 40 54 30M56 58Q70 56 78 42', 3]] },
    // Sổ tay
    { id: 'bow', theme: 'journal', name: 'Nơ', color: '#ef9fb0', layers: [['c', 'M46 54L30 90L42 84L50 60L58 84L70 90L54 54Z'], ['c', 'M50 46Q20 12 8 28Q2 50 12 64Q28 70 50 50Q72 70 88 64Q98 50 92 28Q80 12 50 46Z'], ['d', 'M46 48Q28 34 18 38M54 48Q72 34 82 38', 3], ['d', R(42, 39, 16, 18, 6)]] },
    { id: 'sparkle', theme: 'journal', name: 'Lấp lánh', color: '#f6c945', layers: [['c', sparkle(42, 54, 38) + sparkle(80, 22, 17) + sparkle(82, 80, 12)]] },
    { id: 'star', theme: 'journal', name: 'Ngôi sao', color: '#f9c74f', layers: [['c', star(50, 53, 5, 46, 21)], ['l', star(50, 53, 5, 22, 10)]] },
    { id: 'tape', theme: 'journal', name: 'Băng dính', color: '#a9c7b8', plain: true, layers: [['c', 'M2 38L5 41L2 44L5 47L2 50L5 53L2 56L5 59L2 62H98L95 59L98 56L95 53L98 50L95 47L98 44L95 41L98 38Z'], ['l', 'M16 38H24L14 62H6ZM36 38H44L34 62H26ZM56 38H64L54 62H46ZM76 38H84L74 62H66ZM94 38H98L88 62H86Z']] },
    { id: 'clip', theme: 'journal', name: 'Kẹp giấy', color: '#8896a5', plain: true, layers: [['c', 'M62 30V70A13 13 0 0 1 36 70V26A18 18 0 0 1 72 26V72A23 23 0 0 1 26 72V34', 5]] },
    { id: 'bubble', theme: 'journal', name: 'Bong bóng thoại', color: '#ffffff', layers: [['c', 'M22 16H78Q92 16 92 32V52Q92 68 78 68H46L26 88L30 68H22Q8 68 8 52V32Q8 16 22 16Z'], ['#ef6f7f', heart(50, 43, 0.38)]] },
    { id: 'note', theme: 'journal', name: 'Giấy ghi chú', color: '#fbe58c', layers: [['c', 'M12 12H88V66L66 88H12Z'], ['d', 'M88 66H66V88Z'], ['d', 'M24 32H76M24 46H76M24 60H54', 3]] },
    { id: 'scribble', theme: 'journal', name: 'Khoanh tay vẽ', color: '#e8505b', plain: true, layers: [['c', 'M80 26Q50 8 22 26Q0 44 14 66Q34 88 68 80Q98 68 92 42Q84 20 48 20', 4.5]] },
  ];

  /* Sticker 3D (Fluent Emoji, MIT) nằm ở vendor/stickers/<chủ đề>.js, mỗi file tự gọi FL.addStickers khi nạp. */
  FL.STICKERS = {};
  FL.addStickers = (theme, rows) => { FL.STICKERS[theme] = rows; };

  /** Ảnh có viền trắng quanh hình, như sticker cắt rời. Giữ lại để không dựng nhiều lần. */
  const cutouts = new WeakMap();
  function cutout(image) {
    if (cutouts.has(image)) return cutouts.get(image);
    const w = image.width, h = image.height, m = Math.round(Math.max(w, h) * 0.045);
    const mk = () => { const c = document.createElement('canvas'); c.width = w + 2 * m; c.height = h + 2 * m; return c; };
    const white = mk(), wx = white.getContext('2d');
    wx.drawImage(image, m, m);
    wx.globalCompositeOperation = 'source-in';
    wx.fillStyle = '#ffffff';
    wx.fillRect(0, 0, white.width, white.height);
    const out = mk(), x = out.getContext('2d');
    for (let i = 0; i < 28; i++) x.drawImage(white, m * 0.92 * Math.cos(i * Math.PI / 14), m * 0.92 * Math.sin(i * Math.PI / 14));
    x.drawImage(white, 0, 0);
    x.drawImage(image, m, m);
    cutouts.set(image, out);
    return out;
  }

  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const mix = (c, to, k) => '#' + hex(c).map((v, i) => Math.round(v + (to[i] - v) * k).toString(16).padStart(2, '0')).join('');
  FL.charmColor = function (key, main) {
    if (key === 'c') return main;
    if (key === 'd') return mix(main, [40, 20, 30], 0.28);
    if (key === 'l') return mix(main, [255, 255, 255], 0.5);
    if (key === 'w') return '#ffffff';
    if (key === 'k') return '#3a2f2f';
    return key;
  };

  /** Vẽ một charm. it = {x, y: tâm theo điểm ảnh, size, rot (độ), color, flip, outline}; image: sticker hoặc ảnh riêng của user (thay cho def). */
  FL.drawCharm = function (ctx, def, it, image) {
    ctx.save();
    ctx.translate(it.x, it.y);
    ctx.rotate((it.rot || 0) * Math.PI / 180);
    if (it.flip) ctx.scale(-1, 1);
    if (image) {
      const k = it.size / Math.max(image.width, image.height), pic = it.outline ? cutout(image) : image;
      ctx.imageSmoothingQuality = 'high';
      if (it.outline) { ctx.shadowColor = 'rgba(0,0,0,.25)'; ctx.shadowBlur = it.size * 0.03; ctx.shadowOffsetY = it.size * 0.01; }
      ctx.drawImage(pic, -pic.width * k / 2, -pic.height * k / 2, pic.width * k, pic.height * k);
      ctx.restore();
      return;
    }
    ctx.scale(it.size / 100, it.size / 100);
    ctx.translate(-50, -50);
    ctx.lineCap = ctx.lineJoin = 'round';
    const paths = def.layers.map(([key, d, lw]) => ({ key, lw, p: new Path2D(d) }));
    if (it.outline && !def.plain) {
      ctx.strokeStyle = ctx.fillStyle = '#ffffff';
      ctx.shadowColor = 'rgba(0,0,0,.25)';
      ctx.shadowBlur = it.size * 0.02;
      for (const l of paths) { ctx.lineWidth = (l.lw || 0) + 9; ctx.stroke(l.p); }
      ctx.shadowColor = 'transparent';
      for (const l of paths) { ctx.lineWidth = (l.lw || 0) + 9; ctx.stroke(l.p); }
    }
    for (const l of paths) {
      const color = FL.charmColor(l.key, it.color || def.color);
      if (l.lw) { ctx.strokeStyle = color; ctx.lineWidth = l.lw; ctx.stroke(l.p); } else { ctx.fillStyle = color; ctx.fill(l.p); }
    }
    ctx.restore();
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
