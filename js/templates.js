/* Film Lab — mẫu ghép dựng sẵn (nhật ký, 4 ảnh, nhiều ảnh). Bố cục tự vẽ.
   Toạ độ ô ảnh và chữ chuẩn hoá theo khung: x, w theo chiều rộng; y, h theo chiều cao; cỡ chữ theo chiều rộng. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});

  /* ---------- Ngày tháng (hàm thuần) ---------- */
  const WD = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  const WD_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']; // tuần bắt đầu từ thứ Hai
  const p2 = (n) => String(n).padStart(2, '0');

  /** 'YYYY-MM-DD' -> Date giờ địa phương; sai định dạng -> hôm nay. */
  FL.parseDay = function (s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date();
    return Number.isNaN(d.getTime()) ? new Date() : d;
  };
  FL.dayString = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

  /** Các ô của lịch tháng, bắt đầu từ thứ Hai; 0 là ô trống. */
  FL.monthGrid = function (year, month) {
    const lead = (new Date(year, month, 1).getDay() + 6) % 7;
    const days = new Date(year, month + 1, 0).getDate();
    const cells = Array(lead).fill(0);
    for (let i = 1; i <= days; i++) cells.push(i);
    while (cells.length % 7) cells.push(0);
    return cells;
  };

  /** 7 ngày (thứ Hai -> Chủ Nhật) của tuần chứa ngày d. */
  FL.weekOf = function (d) {
    const back = (d.getDay() + 6) % 7;
    return Array.from({ length: 7 }, (_, i) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - back + i));
  };

  /** Thay {d} {dd} {mm} {yyyy} {wd} {WD} {title} {note} {w0}..{w6} trong chuỗi mẫu. */
  FL.fillText = function (str, date, texts) {
    const t = texts || {};
    const week = FL.weekOf(date);
    const map = {
      d: String(date.getDate()), dd: p2(date.getDate()), m: String(date.getMonth() + 1), mm: p2(date.getMonth() + 1),
      yyyy: String(date.getFullYear()), wd: WD[date.getDay()], WD: WD[date.getDay()].toUpperCase(),
      title: t.title || '', note: t.note || '',
    };
    week.forEach((x, i) => { map['w' + i] = `${WD_SHORT[i]} ${x.getDate()}`; });
    return str.replace(/\{(\w+)\}/g, (all, k) => (k in map ? map[k] : all));
  };

  /* ---------- Danh sách mẫu ---------- */
  FL.TPL_CATS = [
    { id: 'daily', name: 'Nhật ký theo ngày' },
    { id: 'four', name: '4 ảnh' },
    { id: 'many', name: 'Nhiều ảnh' },
  ];
  /* Phông đóng gói kèm app (vendor/fonts) để máy nào cũng ra cùng một ảnh và đủ dấu tiếng Việt. */
  FL.FONT_LIST = [
    { id: 'sans', name: 'Be Vietnam', family: '"Be Vietnam Pro", system-ui, sans-serif', w: [400, 600, 700] },
    { id: 'mont', name: 'Montserrat', family: 'Montserrat, sans-serif', w: [700] },
    { id: 'comfortaa', name: 'Comfortaa', family: 'Comfortaa, sans-serif', w: [700] },
    { id: 'serif', name: 'Lora', family: 'Lora, "Times New Roman", serif', w: [400, 700] },
    { id: 'playfair', name: 'Playfair', family: '"Playfair Display", serif', w: [400, 700] },
    { id: 'hand', name: 'Patrick Hand', family: '"Patrick Hand", cursive', w: [400] },
    { id: 'mali', name: 'Mali', family: 'Mali, cursive', w: [600] },
    { id: 'itim', name: 'Itim', family: 'Itim, cursive', w: [400] },
    { id: 'sriracha', name: 'Sriracha', family: 'Sriracha, cursive', w: [400] },
    { id: 'dancing', name: 'Dancing Script', family: '"Dancing Script", cursive', w: [700] },
    { id: 'charm', name: 'Charm', family: 'Charm, cursive', w: [700] },
    { id: 'vibes', name: 'Great Vibes', family: '"Great Vibes", cursive', w: [400] },
    { id: 'pacifico', name: 'Pacifico', family: 'Pacifico, cursive', w: [400] },
    { id: 'lobster', name: 'Lobster', family: 'Lobster, cursive', w: [400] },
    { id: 'oswald', name: 'Oswald', family: 'Oswald, sans-serif', w: [600] },
    { id: 'anton', name: 'Anton', family: 'Anton, sans-serif', w: [400] },
    { id: 'bungee', name: 'Bungee', family: 'Bungee, sans-serif', w: [400] },
    { id: 'vt', name: 'VT323', family: 'VT323, monospace', w: [400] },
  ];
  FL.FONTS = Object.fromEntries(FL.FONT_LIST.map((f) => [f.id, f.family]));
  /** Chuỗi font cho canvas; độ đậm lấy mức gần nhất mà phông có. */
  FL.fontCss = function (id, weight, size) {
    const f = FL.FONT_LIST.find((x) => x.id === id) || FL.FONT_LIST[0];
    const w = f.w.reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a));
    return `${w} ${size}px ${f.family}`;
  };

  const cell = (x, y, w, h, o) => Object.assign({ x, y, w, h, rot: 0, frame: 'none' }, o);
  const text = (s, x, y, size, o) => Object.assign({ s, x, y, size, align: 'left', font: 'sans', weight: 400, color: 'ink', w: 0.9, lines: 1 }, o);
  const grid = (cols, rows, x, y, w, h, gx, gy, o) => {
    const out = [], cw = (w - gx * (cols - 1)) / cols, ch = (h - gy * (rows - 1)) / rows;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push(cell(x + c * (cw + gx), y + r * (ch + gy), cw, ch, o));
    return out;
  };

  /* cells: ô ảnh · under/over: hoạ tiết dưới/trên ảnh · texts: chữ · title/note: chữ mặc định, user sửa được */
  FL.TEMPLATES = [
    { id: 'journal', cat: 'daily', name: 'Trang nhật ký', aspect: '3:4', bg: '#f6f0e4', ink: '#3b332b', accent: '#d9826b', pattern: 'lines',
      title: 'Hôm nay của mình', note: 'Một ngày bình thường nhưng đáng nhớ.',
      cells: [cell(0.38, 0.06, 0.54, 0.34, { rot: 2, frame: 'print', tape: true }), cell(0.07, 0.37, 0.43, 0.28, { rot: -3, frame: 'print', tape: true }), cell(0.54, 0.45, 0.38, 0.25, { rot: 1.5, frame: 'print' })],
      texts: [text('{dd}', 0.07, 0.05, 0.2, { font: 'serif', weight: 700, color: 'accent', w: 0.3 }), text('{wd}', 0.075, 0.225, 0.043, { weight: 600, w: 0.3 }), text('Tháng {m}, {yyyy}', 0.075, 0.265, 0.031, { w: 0.3 }),
        text('{title}', 0.08, 0.74, 0.062, { font: 'hand', w: 0.84 }), text('{note}', 0.08, 0.82, 0.036, { font: 'hand', w: 0.84, lines: 3 })] },
    { id: 'bigday', cat: 'daily', name: 'Số ngày lớn', aspect: '4:5', bg: '#111111', ink: '#ffffff', accent: '#ffd27a',
      title: 'today', note: '',
      cells: [cell(0, 0, 1, 1)], over: [{ kind: 'shade' }],
      texts: [text('{dd}', 0.07, 0.56, 0.38, { font: 'serif', weight: 700, w: 0.6 }), text('{WD}', 0.08, 0.885, 0.04, { weight: 700, color: 'accent', w: 0.4 }), text('{mm}.{yyyy}', 0.93, 0.885, 0.04, { align: 'right', w: 0.4 }),
        text('{title}', 0.93, 0.8, 0.07, { align: 'right', font: 'hand', w: 0.42 })] },
    { id: 'calendar', cat: 'daily', name: 'Lịch tháng', aspect: '3:4', bg: '#ffffff', ink: '#2c2c2c', accent: '#e07a5f',
      title: 'Tháng {m}', note: '',
      cells: [cell(0.06, 0.045, 0.88, 0.46)], over: [{ kind: 'calendar', x: 0.08, y: 0.655, w: 0.84, h: 0.31 }],
      texts: [text('{title}', 0.08, 0.545, 0.095, { font: 'serif', weight: 700, w: 0.55 }), text('{yyyy}', 0.92, 0.565, 0.055, { align: 'right', color: 'accent', w: 0.3 })] },
    { id: 'week', cat: 'daily', name: 'Một tuần', aspect: '9:16', bg: '#eef1ea', ink: '#2f3b33', accent: '#6b8f71',
      title: 'Tuần này', note: 'Tháng {m}, {yyyy}',
      cells: grid(2, 4, 0.06, 0.05, 0.88, 0.9, 0.04, 0.045).slice(0, 7),
      texts: [...[0, 1, 2, 3, 4, 5, 6].map((i) => text(`{w${i}}`, 0.06 + (i % 2) * 0.46, 0.05 + Math.floor(i / 2) * 0.2362 + 0.1965, 0.034, { weight: 700, color: 'accent', w: 0.4 })),
        text('{title}', 0.73, 0.815, 0.08, { align: 'center', font: 'hand', w: 0.42 }), text('{note}', 0.73, 0.875, 0.034, { align: 'center', w: 0.42 })] },
    { id: 'timeline', cat: 'daily', name: 'Sáng trưa chiều tối', aspect: '9:16', bg: '#fbf3ee', ink: '#4a3a36', accent: '#d98f6c',
      title: 'Một ngày', note: '{wd}, {dd}.{mm}.{yyyy}',
      cells: [cell(0.07, 0.13, 0.55, 0.19, { r: 0.06 }), cell(0.38, 0.34, 0.55, 0.19, { r: 0.06 }), cell(0.07, 0.55, 0.55, 0.19, { r: 0.06 }), cell(0.38, 0.76, 0.55, 0.19, { r: 0.06 })],
      texts: [text('{title}', 0.5, 0.03, 0.085, { align: 'center', font: 'serif', weight: 700 }), text('{note}', 0.5, 0.09, 0.034, { align: 'center' }),
        text('Sáng', 0.67, 0.2, 0.065, { font: 'hand', color: 'accent', w: 0.28 }), text('Trưa', 0.33, 0.41, 0.065, { font: 'hand', color: 'accent', align: 'right', w: 0.28 }),
        text('Chiều', 0.67, 0.62, 0.065, { font: 'hand', color: 'accent', w: 0.28 }), text('Tối', 0.33, 0.83, 0.065, { font: 'hand', color: 'accent', align: 'right', w: 0.28 })] },

    { id: 'strip', cat: 'four', name: 'Dải photobooth', aspect: '1:3', bg: '#f4c9d0', ink: '#5a2f3a', accent: '#ffffff',
      title: 'our day', note: '',
      cells: grid(1, 4, 0.07, 0.024, 0.86, 0.85, 0, 0.014),
      texts: [text('{title}', 0.5, 0.893, 0.13, { align: 'center', font: 'hand', w: 0.86 }), text('{yyyy}.{mm}.{dd}', 0.5, 0.955, 0.065, { align: 'center', weight: 600, w: 0.86 })] },
    { id: 'booth4', cat: 'four', name: 'Photobooth 2 × 2', aspect: '3:4', bg: '#22252b', ink: '#f5f1e8', accent: '#f2b880',
      title: 'good times', note: '',
      cells: grid(2, 2, 0.05, 0.0375, 0.9, 0.79, 0.03, 0.0225),
      texts: [text('{title}', 0.05, 0.862, 0.078, { font: 'serif', weight: 700, w: 0.6 }), text('{dd}.{mm}.{yyyy}', 0.95, 0.885, 0.036, { align: 'right', color: 'accent', weight: 600, w: 0.3 })] },
    { id: 'polaroid4', cat: 'four', name: '4 ảnh lấy ngay', aspect: '3:4', bg: '#dfe6e3', ink: '#33403c', accent: '#c96f4a', pattern: 'dots',
      title: 'những ngày vui', note: '',
      cells: [cell(0.05, 0.05, 0.43, 0.38, { rot: -5, frame: 'polaroid' }), cell(0.52, 0.03, 0.43, 0.38, { rot: 4, frame: 'polaroid' }), cell(0.06, 0.45, 0.43, 0.38, { rot: 3, frame: 'polaroid', tape: true }), cell(0.51, 0.44, 0.43, 0.38, { rot: -4, frame: 'polaroid', tape: true })],
      texts: [text('{title}', 0.5, 0.86, 0.075, { align: 'center', font: 'hand' }), text('{dd}/{mm}/{yyyy}', 0.5, 0.94, 0.032, { align: 'center', color: 'accent', weight: 600 })] },
    { id: 'film4', cat: 'four', name: 'Cuộn film', aspect: '4:5', bg: '#e9e2d3', ink: '#2b2622', accent: '#d08a2e',
      title: 'roll no. {d}', note: '',
      under: [{ kind: 'film', x: -0.05, y: 0.06, w: 1.1, h: 0.36, rot: -3 }, { kind: 'film', x: -0.05, y: 0.46, w: 1.1, h: 0.36, rot: 2 }],
      cells: [cell(0.05, 0.12, 0.43, 0.24, { rot: -3, dy: 0.0095 }), cell(0.52, 0.12, 0.43, 0.24, { rot: -3, dy: -0.0101 }), cell(0.05, 0.52, 0.43, 0.24, { rot: 2, dy: -0.0066 }), cell(0.52, 0.52, 0.43, 0.24, { rot: 2, dy: 0.0066 })],
      texts: [text('{title}', 0.06, 0.875, 0.07, { font: 'serif', weight: 700, w: 0.55 }), text('{dd}.{mm}.{yyyy}', 0.94, 0.895, 0.036, { align: 'right', color: 'accent', weight: 700, w: 0.32 })] },
    { id: 'magazine', cat: 'four', name: 'Bìa tạp chí', aspect: '4:5', bg: '#ffffff', ink: '#141414', accent: '#c0392b',
      title: 'WEEKEND', note: 'Số đặc biệt · {dd}.{mm}.{yyyy}',
      cells: [cell(0.05, 0.2, 0.6, 0.74), cell(0.68, 0.2, 0.27, 0.23), cell(0.68, 0.455, 0.27, 0.23), cell(0.68, 0.71, 0.27, 0.23)],
      texts: [text('{title}', 0.05, 0.035, 0.155, { font: 'serif', weight: 700, w: 0.9 }), text('{note}', 0.05, 0.155, 0.028, { color: 'accent', weight: 600 })] },

    { id: 'scrap5', cat: 'many', name: 'Sổ dán 5 ảnh', aspect: '3:4', bg: '#d8b98f', ink: '#3d2b1c', accent: '#fff6e6', pattern: 'dots',
      title: 'chuyến đi nhỏ', note: '',
      cells: [cell(0.05, 0.05, 0.5, 0.33, { rot: -3, frame: 'print', tape: true }), cell(0.55, 0.08, 0.39, 0.26, { rot: 4, frame: 'print' }), cell(0.07, 0.42, 0.36, 0.36, { rot: 2, frame: 'polaroid' }), cell(0.46, 0.38, 0.47, 0.26, { rot: -2, frame: 'print', tape: true }), cell(0.5, 0.67, 0.42, 0.26, { rot: 3, frame: 'print' })],
      texts: [text('{title}', 0.07, 0.835, 0.055, { font: 'hand', w: 0.4 }), text('{dd}.{mm}.{yyyy}', 0.07, 0.9, 0.034, { color: 'accent', weight: 700, w: 0.4 })] },
    { id: 'mood6', cat: 'many', name: 'Bảng cảm hứng 6 ảnh', aspect: '4:5', bg: '#f3f1ee', ink: '#333333', accent: '#8a9a5b',
      title: 'mood', note: 'Tháng {m}, {yyyy}',
      cells: [cell(0.04, 0.04, 0.4, 0.42), cell(0.46, 0.04, 0.5, 0.24), cell(0.46, 0.296, 0.24, 0.3), cell(0.72, 0.296, 0.24, 0.3), cell(0.04, 0.476, 0.4, 0.26), cell(0.46, 0.612, 0.5, 0.35)],
      texts: [text('{title}', 0.04, 0.775, 0.13, { font: 'serif', weight: 700, w: 0.4 }), text('{note}', 0.045, 0.915, 0.034, { color: 'accent', weight: 600, w: 0.4 })] },
    { id: 'recap6', cat: 'many', name: 'Tổng kết tháng', aspect: '9:16', bg: '#2f3e55', ink: '#fdf6e9', accent: '#f4b942',
      title: 'Tháng {m}', note: 'Những điều mình muốn nhớ.',
      cells: grid(2, 3, 0.06, 0.2, 0.88, 0.66, 0.03, 0.017, { r: 0.05 }),
      texts: [text('{title}', 0.06, 0.05, 0.16, { font: 'serif', weight: 700, w: 0.88 }), text('{yyyy}', 0.065, 0.15, 0.05, { color: 'accent', weight: 700 }), text('{note}', 0.5, 0.89, 0.042, { align: 'center', font: 'hand', w: 0.86, lines: 2 })] },
    { id: 'grid9', cat: 'many', name: 'Lưới 9 ảnh', aspect: '4:5', bg: '#ffffff', ink: '#222222', accent: '#7b8fb2',
      title: 'nine little things', note: '',
      cells: grid(3, 3, 0.05, 0.04, 0.9, 0.76, 0.02, 0.016),
      texts: [text('{title}', 0.5, 0.84, 0.066, { align: 'center', font: 'serif', weight: 700 }), text('{dd} · {mm} · {yyyy}', 0.5, 0.925, 0.034, { align: 'center', color: 'accent', weight: 600 })] },
  ];

  /* ---------- Vẽ ---------- */
  const tpl = {};
  const colorOf = (k, o) => (k === 'accent' ? o.accent : k === 'ink' ? o.ink : k);

  /** Hình học ô ảnh theo điểm ảnh: khung ngoài, phần ảnh bên trong, góc xoay quanh tâm khung ngoài. */
  tpl.photoBox = function (c, W, H) {
    const o = { x: c.x * W, y: (c.y + (c.dy || 0)) * H, w: c.w * W, h: c.h * H };
    let i = { ...o };
    const m = Math.min(o.w, o.h);
    if (c.frame === 'polaroid') i = { x: o.x + m * 0.06, y: o.y + m * 0.06, w: o.w - m * 0.12, h: o.h - m * 0.26 };
    else if (c.frame === 'print') i = { x: o.x + m * 0.035, y: o.y + m * 0.035, w: o.w - m * 0.07, h: o.h - m * 0.07 };
    return { outer: o, inner: i, rot: c.rot * Math.PI / 180 };
  };

  /** Đặt hệ toạ độ xoay quanh tâm ô rồi gọi fn. */
  tpl.withBox = function (ctx, b, fn) {
    const cx = b.outer.x + b.outer.w / 2, cy = b.outer.y + b.outer.h / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(b.rot);
    ctx.translate(-cx, -cy);
    fn();
    ctx.restore();
  };

  function drawPattern(ctx, W, H, kind, o) {
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = ctx.strokeStyle = o.ink;
    if (kind === 'dots') {
      const s = W / 26;
      for (let y = s / 2; y < H; y += s) for (let x = s / 2; x < W; x += s) { ctx.beginPath(); ctx.arc(x, y, W * 0.0022, 0, 7); ctx.fill(); }
    } else if (kind === 'lines') {
      ctx.lineWidth = Math.max(1, W * 0.0012);
      for (let y = H * 0.06; y < H; y += H * 0.0365) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    }
    ctx.restore();
  }

  function drawFilm(ctx, W, H, d) {
    const x = d.x * W, y = d.y * H, w = d.w * W, h = d.h * H;
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(d.rot * Math.PI / 180);
    ctx.fillStyle = '#17130f';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = '#efe8da';
    const step = w / 26, hw = step * 0.5, hh = h * 0.07;
    for (let i = 0; i < 26; i++) for (const yy of [-h / 2 + h * 0.045, h / 2 - h * 0.045 - hh]) {
      ctx.beginPath();
      ctx.roundRect(-w / 2 + i * step + step * 0.25, yy, hw, hh, hh * 0.25);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawCalendar(ctx, W, H, d, o) {
    const cells = FL.monthGrid(o.date.getFullYear(), o.date.getMonth());
    const rows = cells.length / 7 + 1;
    const cw = d.w * W / 7, ch = d.h * H / rows;
    const size = Math.min(cw, ch) * 0.52;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = o.accent;
      ctx.font = `700 ${size * 0.8}px ${FL.FONTS.sans}`;
      ctx.fillText(WD_SHORT[i], d.x * W + (i + 0.5) * cw, d.y * H + ch / 2);
    }
    cells.forEach((n, i) => {
      if (!n) return;
      const cx = d.x * W + (i % 7 + 0.5) * cw, cy = d.y * H + (Math.floor(i / 7) + 1.5) * ch;
      const today = n === o.date.getDate();
      if (today) { ctx.fillStyle = o.accent; ctx.beginPath(); ctx.arc(cx, cy, size * 0.88, 0, 7); ctx.fill(); }
      ctx.fillStyle = today ? '#ffffff' : o.ink;
      ctx.font = `${today ? 700 : 400} ${size}px ${FL.FONTS.sans}`;
      ctx.fillText(String(n), cx, cy);
    });
    ctx.restore();
  }

  function drawDeco(ctx, W, H, list, o) {
    for (const d of list || []) {
      if (d.kind === 'film') drawFilm(ctx, W, H, d);
      else if (d.kind === 'calendar') drawCalendar(ctx, W, H, d, o);
      else if (d.kind === 'shade') {
        const g = ctx.createLinearGradient(0, H * 0.45, 0, H);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, 'rgba(0,0,0,.6)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }
    }
  }

  /** Nền + hoạ tiết nằm dưới ảnh. o = {bg, ink, accent, date, texts, font}. */
  tpl.backdrop = function (ctx, W, H, t, o) {
    ctx.fillStyle = o.bg;
    ctx.fillRect(0, 0, W, H);
    if (t.pattern) drawPattern(ctx, W, H, t.pattern, o);
    drawDeco(ctx, W, H, t.under, o);
  };

  /** Tấm giấy ảnh (viền trắng + bóng) phía sau ảnh. Gọi trong withBox. */
  tpl.card = function (ctx, c, b, W) {
    if (c.frame === 'none') return;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.28)';
    ctx.shadowBlur = W * 0.014;
    ctx.shadowOffsetY = W * 0.005;
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(b.outer.x, b.outer.y, b.outer.w, b.outer.h);
    ctx.restore();
  };

  /** Miếng băng dính giữa cạnh trên. Gọi trong withBox, sau khi vẽ ảnh. */
  tpl.tape = function (ctx, c, b, o) {
    if (!c.tape) return;
    const w = b.outer.w * 0.28, h = b.outer.w * 0.075;
    ctx.save();
    ctx.translate(b.outer.x + b.outer.w / 2, b.outer.y);
    ctx.rotate(-0.05);
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = o.accent;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.restore();
  };

  /** Ngắt dòng theo từ, tối đa `max` dòng; dòng cuối dồn phần còn lại. */
  tpl.wrap = function (measure, s, width, max) {
    const lines = [];
    let cur = '';
    for (const word of s.split(/\s+/).filter(Boolean)) {
      const next = cur ? cur + ' ' + word : word;
      if (cur && measure(next) > width && lines.length < max - 1) { lines.push(cur); cur = word; } else cur = next;
    }
    if (cur) lines.push(cur);
    return lines;
  };

  /** Chữ của mẫu thành các mục sửa được. Ngày tháng vẫn ở dạng {dd} để đổi theo ngày chọn. */
  tpl.textItems = (t) => t.texts.map((x) => ({ ...x, s: x.s.replace('{title}', t.title).replace('{note}', t.note), rot: 0, fx: 'none', fxColor: '#ffffff', tpl: true }))
    .filter((x) => x.s.trim());

  /** Hoạ tiết nằm trên ảnh. */
  tpl.overlay = (ctx, W, H, t, o) => drawDeco(ctx, W, H, t.over, o);
  tpl.pattern = drawPattern;
  tpl.colorOf = colorOf;

  /** Vẽ một mục chữ, trả về ô bao {cx, cy, w, h} theo điểm ảnh. o = {ink, accent, date}. */
  tpl.drawText = function (ctx, W, H, x, o) {
    const s = FL.fillText(x.s, o.date);
    let size = x.size * W;
    const width = x.w * W, paras = s.split('\n');
    ctx.save();
    ctx.font = FL.fontCss(x.font, x.weight, size);
    const lines = [];
    paras.forEach((p, i) => lines.push(...(p.trim() ? tpl.wrap((v) => ctx.measureText(v).width, p, width, Math.max(1, x.lines - lines.length - (paras.length - 1 - i))) : [''])));
    let widest = Math.max(1, ...lines.map((l) => ctx.measureText(l).width));
    if (widest > width) { size *= width / widest; widest = width; ctx.font = FL.fontCss(x.font, x.weight, size); } // chữ dài thì thu nhỏ cho vừa
    const h = lines.length * size * 1.45 - size * 0.25;
    const left = x.align === 'center' ? x.x * W - widest / 2 : x.align === 'right' ? x.x * W - widest : x.x * W;
    const box = { cx: left + widest / 2, cy: x.y * H + h / 2, w: widest, h };
    ctx.translate(box.cx, box.cy);
    ctx.rotate((x.rot || 0) * Math.PI / 180);
    ctx.translate(-box.cx, -box.cy);
    ctx.textAlign = x.align;
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    if (x.fx === 'label' && s.trim()) {
      ctx.fillStyle = x.fxColor;
      ctx.beginPath();
      ctx.roundRect(left - size * 0.35, x.y * H - size * 0.2, widest + size * 0.7, h + size * 0.35, size * 0.25);
      ctx.fill();
    }
    ctx.fillStyle = colorOf(x.color, o);
    if (x.fx === 'shadow') { ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = size * 0.16; ctx.shadowOffsetY = size * 0.04; }
    lines.forEach((l, i) => {
      const y = x.y * H + i * size * 1.45;
      if (x.fx === 'outline') { ctx.strokeStyle = x.fxColor; ctx.lineWidth = size * 0.18; ctx.strokeText(l, x.x * W, y); }
      ctx.fillText(l, x.x * W, y);
    });
    ctx.restore();
    return box;
  };

  FL.tpl = tpl;

  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
