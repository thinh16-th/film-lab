/* Film Lab — đọc sắc độ ảnh và gợi ý chỉnh + preset. Hàm thuần, không đụng DOM. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});

  /** Thống kê từ dữ liệu RGBA (ảnh thu nhỏ ~100px là đủ). Mọi giá trị trong 0..1 trừ warm/tintG (-1..1). */
  FL.analyze = function (data) {
    const n = Math.floor(data.length / 4);
    const hist = new Uint32Array(256);
    let sumL = 0, sumL2 = 0, sumSat = 0, sumWarm = 0, sumTint = 0;
    let green = 0, blue = 0, skin = 0, bright = 0, dark = 0;
    for (let i = 0; i < n; i++) {
      const r = data[i * 4] / 255, g = data[i * 4 + 1] / 255, b = data[i * 4 + 2] / 255;
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
      const sat = mx > 0 ? d / mx : 0;
      let h = 0;
      if (d > 1e-4) {
        if (mx === r) h = ((g - b) / d + 6) % 6;
        else if (mx === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h *= 60;
      }
      hist[Math.min(255, Math.round(l * 255))]++;
      sumL += l; sumL2 += l * l; sumSat += sat;
      sumWarm += r - b; sumTint += g - (r + b) / 2;
      if (sat > 0.2 && h >= 70 && h < 170) green++;
      if (sat > 0.2 && h >= 190 && h < 260) blue++;
      if (sat > 0.15 && sat < 0.7 && h >= 8 && h < 45 && l > 0.25 && l < 0.85) skin++;
      if (l > 0.92) bright++;
      if (l < 0.12) dark++;
    }
    const pct = (p) => {
      let acc = 0;
      const target = n * p;
      for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= target) return i / 255; }
      return 1;
    };
    const k = n || 1;
    const meanL = sumL / k;
    return {
      meanL, stdL: Math.sqrt(Math.max(0, sumL2 / k - meanL * meanL)),
      p5: pct(0.05), p95: pct(0.95),
      meanSat: sumSat / k, warm: sumWarm / k, tintG: sumTint / k,
      green: green / k, blue: blue / k, skin: skin / k, bright: bright / k, dark: dark / k,
    };
  };

  const clamp = (v, a, b) => Math.min(b, Math.max(a, Math.round(v)));

  /* Luật gợi ý preset: điều kiện trên thống kê -> danh sách [id preset, điểm]. */
  const RULES = [
    { when: (s) => s.meanL < 0.3 && s.bright > 0.004, why: 'Ảnh đêm có điểm sáng: hợp quầng đỏ quanh đèn',
      picks: [['cinestill', 4], ['hongkong', 3], ['vision500t', 3]] },
    { when: (s) => s.meanL < 0.3 && s.bright <= 0.004, why: 'Ảnh tối: giữ chi tiết vùng tối, tông điện ảnh',
      picks: [['vision500t', 3], ['portra800', 3], ['hp5', 1]] },
    { when: (s) => s.green > 0.22, why: 'Nhiều cây xanh: làm dịu màu lục',
      picks: [['fuji400h', 4], ['c200', 3], ['matte', 2], ['japan', 2]] },
    { when: (s) => s.skin > 0.18, why: 'Nhiều tông da: giữ da hồng hào, mềm',
      picks: [['portra', 4], ['portra160', 3], ['korea', 2]] },
    { when: (s) => s.blue > 0.22, why: 'Nhiều trời hoặc biển: màu lam trong và đậm',
      picks: [['ektar', 3], ['provia', 3], ['velvia', 2], ['ektachrome', 2]] },
    { when: (s) => s.warm > 0.1, why: 'Ảnh tông ấm: tôn nắng vàng',
      picks: [['gold', 4], ['colorplus', 3], ['sunset', 2], ['kodachrome', 2]] },
    { when: (s) => s.warm < -0.05, why: 'Ảnh tông lạnh: giữ không khí mát',
      picks: [['ektachrome', 3], ['fuji400h', 2], ['tealorange', 2]] },
    { when: (s) => s.meanSat < 0.12, why: 'Ảnh ít màu: hợp đen trắng',
      picks: [['trix', 3], ['hp5', 3], ['bwsoft', 2]] },
    { when: (s) => s.stdL < 0.15, why: 'Ảnh phẳng: cần thêm tương phản và độ đậm màu',
      picks: [['ektar', 3], ['ultramax', 2], ['velvia', 2]] },
    { when: (s) => s.stdL > 0.28, why: 'Tương phản mạnh: hợp film gắt',
      picks: [['kodachrome', 2], ['trix', 2], ['lomo', 1]] },
    { when: (s) => s.meanL > 0.62, why: 'Ảnh sáng: hợp tông trong trẻo',
      picks: [['japan', 4], ['korea', 3], ['portra160', 2]] },
  ];
  const FALLBACK = [['portra', 'Cân bằng, hợp đa số ảnh'], ['gold', 'Ấm và tươi'], ['fuji400h', 'Dịu, ngả lam lục'], ['vintage', 'Phai kiểu ảnh cũ']];

  /** Từ thống kê -> {desc, auto, picks}. auto là phần recipe chỉnh ánh sáng và màu; picks là [{id, why}]. */
  FL.suggest = function (s) {
    const notes = [];
    const auto = { exposure: 0, contrast: 0, highlights: 0, shadows: 0, temp: 0, saturation: 0, vibrance: 0 };

    // Phơi sáng: kéo độ sáng trung bình về ~0.48, chỉ sửa một phần để không quá tay
    if (s.meanL > 0.01) {
      const e = Math.log2(0.48 / s.meanL) / 1.5 * 100 * 0.6;
      if (Math.abs(e) >= 4) auto.exposure = clamp(e, -40, 45);
    }
    if (s.meanL < 0.36) notes.push('hơi tối'); else if (s.meanL > 0.64) notes.push('hơi sáng');

    const range = s.p95 - s.p5;
    if (range < 0.6) { auto.contrast = clamp((0.72 - range) * 60, 0, 30); notes.push('tương phản thấp'); }
    else if (range > 0.92) { auto.contrast = -8; notes.push('tương phản mạnh'); }

    if (s.bright > 0.05) { auto.highlights = clamp(-15 - s.bright * 120, -45, 0); notes.push('có vùng cháy sáng'); }
    if (s.dark > 0.18) { auto.shadows = clamp(12 + s.dark * 50, 0, 40); notes.push('nhiều vùng tối bệt'); }

    if (s.warm > 0.12) { auto.temp = clamp(-s.warm * 70, -25, 0); notes.push('ám vàng'); }
    else if (s.warm < -0.08) { auto.temp = clamp(-s.warm * 70, 0, 25); notes.push('ám lam'); }
    else if (s.warm > 0.04) notes.push('tông ấm');
    else if (s.warm < -0.02) notes.push('tông lạnh');

    if (s.meanSat < 0.16 && s.meanSat >= 0.04) { auto.vibrance = 20; notes.push('màu nhạt'); }
    else if (s.meanSat > 0.55) { auto.saturation = -10; notes.push('màu rất đậm'); }

    if (s.green > 0.22) notes.push('nhiều xanh lá');
    if (s.blue > 0.22) notes.push('nhiều xanh lam');
    if (s.skin > 0.18) notes.push('nhiều tông da');

    const score = new Map();
    for (const rule of RULES) {
      if (!rule.when(s)) continue;
      for (const [id, pts] of rule.picks) {
        const cur = score.get(id) || { pts: 0, why: rule.why, top: 0 };
        cur.pts += pts;
        if (pts > cur.top) { cur.top = pts; cur.why = rule.why; }
        score.set(id, cur);
      }
    }
    let picks = [...score.entries()].sort((a, b) => b[1].pts - a[1].pts).slice(0, 4).map(([id, v]) => ({ id, why: v.why }));
    for (const [id, why] of FALLBACK) {
      if (picks.length >= 4) break;
      if (!picks.some((p) => p.id === id)) picks.push({ id, why });
    }

    const changed = Object.values(auto).some((v) => v !== 0);
    return {
      desc: notes.length ? 'Ảnh ' + notes.join(', ') + '.' : 'Ảnh cân bằng, không cần sửa nhiều.',
      auto: changed ? auto : null,
      picks,
    };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
