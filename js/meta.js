/* Film Lab — đọc thông tin chụp (EXIF). Hàm thuần, không đụng DOM. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});

  /** Đọc phần cần dùng của EXIF trong file JPEG (chỉ cần khoảng 256 KB đầu). Không đọc vị trí GPS.
      Trả về {} nếu không có hoặc file hỏng. date: 'YYYY-MM-DD HH:MM'. */
  FL.readExif = function (buffer) {
    const out = {};
    try {
      const v = new DataView(buffer);
      if (v.getUint16(0) !== 0xFFD8) return out;
      let p = 2;
      while (p + 4 < v.byteLength) {
        const mark = v.getUint16(p), len = v.getUint16(p + 2);
        if ((mark & 0xFF00) !== 0xFF00 || mark === 0xFFDA) return out;
        if (mark === 0xFFE1 && v.getUint32(p + 4) === 0x45786966) break;
        p += 2 + len;
      }
      const t = p + 10; // đầu khối TIFF, mọi vị trí bên trong tính từ đây
      const le = v.getUint16(t) === 0x4949, u16 = (o) => v.getUint16(t + o, le), u32 = (o) => v.getUint32(t + o, le);
      const text = (o, n) => { let s = ''; for (let i = 0; i < n; i++) { const c = v.getUint8(t + o + i); if (!c) break; s += String.fromCharCode(c); } return s.trim(); };
      const ratio = (o) => u32(o) / (u32(o + 4) || 1);
      const read = (ifd, want) => {
        const n = u16(ifd);
        for (let i = 0; i < n; i++) {
          const e = ifd + 2 + i * 12, name = want[u16(e)];
          if (!name) continue;
          const type = u16(e + 2), cnt = u32(e + 4);
          if (type === 2) out[name] = text(cnt > 4 ? u32(e + 8) : e + 8, Math.min(cnt, 80));
          else if (type === 5) out[name] = ratio(u32(e + 8));
          else if (type === 3) out[name] = u16(e + 8);
          else if (type === 4) out[name] = u32(e + 8);
        }
      };
      read(u32(4), { 0x010F: 'make', 0x0110: 'model', 0x0132: 'date0', 0x8769: 'ptr' });
      if (out.ptr) read(out.ptr, { 0x829A: 'shutter', 0x829D: 'fnum', 0x8827: 'iso', 0x9003: 'date', 0x920A: 'focal', 0xA405: 'focal35' });
    } catch (e) { /* EXIF hỏng: dùng những gì đã đọc được */ }
    const d = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/.exec(out.date || out.date0 || '');
    delete out.ptr; delete out.date0; delete out.date;
    if (d && +d[1] > 1900 && +d[2] >= 1 && +d[2] <= 12 && +d[3] >= 1 && +d[3] <= 31) out.date = `${d[1]}-${d[2]}-${d[3]} ${d[4]}:${d[5]}`;
    return out;
  };

  /** {make, model...} -> 'Apple iPhone 15'; không lặp tên hãng nếu tên máy đã có. */
  FL.cameraName = (x) => (!x || !x.model ? '' : x.make && !x.model.toLowerCase().startsWith(x.make.toLowerCase().split(' ')[0]) ? `${x.make} ${x.model}` : x.model);
  /** '26mm  f/1.8  1/120s  ISO 64'; bỏ qua mục không có. */
  FL.exposureLine = function (x) {
    if (!x) return '';
    const n = (v, k) => String(+v.toFixed(k)), out = [], mm = x.focal35 || x.focal;
    if (mm > 0) out.push(`${Math.round(mm)}mm`);
    if (x.fnum > 0) out.push(`f/${n(x.fnum, 1)}`);
    if (x.shutter > 0) out.push(x.shutter >= 0.4 ? `${n(x.shutter, 1)}s` : `1/${Math.round(1 / x.shutter)}s`);
    if (x.iso > 0) out.push(`ISO ${x.iso}`);
    return out.join('  ');
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
