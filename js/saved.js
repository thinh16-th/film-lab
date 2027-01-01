/* Nhận ra ảnh đã lưu hoặc đã nạp, để không sinh bản trùng. */
(function (root) {
  'use strict';
  const FL = root.FL = root.FL || {};
  const KEY = 'filmlab.saved', MAX = 2000;

  /** Dấu vân tay theo nội dung file, không theo tên. null: không tính được, coi như ảnh mới. */
  async function fingerprint(blob) {
    try {
      const d = new Uint8Array(await root.crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
      return Array.from(d.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
    } catch (e) { return null; }
  }

  /** Sổ ảnh đã lưu trên máy này: [[dấu vân tay, giờ lưu]], cũ trước mới sau. */
  function ledger(storage, max = MAX) {
    const read = () => {
      try {
        const list = JSON.parse(storage.getItem(KEY));
        return new Map(Array.isArray(list) ? list.filter(Array.isArray) : []);
      } catch (e) { return new Map(); }
    };
    return {
      at: (hash) => (hash && read().get(hash)) || 0,
      split(items) {
        const m = read(), known = (x) => !!x.hash && m.has(x.hash);
        return { fresh: items.filter((x) => !known(x)), old: items.filter(known) };
      },
      add(hashes, time = Date.now()) {
        const m = read();
        for (const h of hashes) if (h) { m.delete(h); m.set(h, time); }
        try { storage.setItem(KEY, JSON.stringify([...m].slice(-max))); } catch (e) { /* chế độ riêng tư hoặc hết chỗ: lần sau không nhận ra */ }
      },
    };
  }

  /** "lúc 14:05", "lúc 14:05 ngày 31/12/2026", hoặc "rồi" khi không biết giờ. */
  function when(time, now = new Date()) {
    if (!time) return 'rồi';
    const d = new Date(time), p = (n) => String(n).padStart(2, '0');
    const day = d.toDateString() === new Date(now).toDateString() ? '' : ` ngày ${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
    return `lúc ${p(d.getHours())}:${p(d.getMinutes())}${day}`;
  }

  /** fresh: mục chưa có; again: mục sẵn có ứng với từng mục bị bỏ. */
  function dedupe(items, have) {
    const seen = new Map(have.filter((x) => x.hash).map((x) => [x.hash, x])), fresh = [], again = [];
    for (const x of items) {
      if (x.hash && seen.has(x.hash)) { again.push(seen.get(x.hash)); continue; }
      if (x.hash) seen.set(x.hash, x);
      fresh.push(x);
    }
    return { fresh, again };
  }

  FL.saved = { fingerprint, ledger, when, dedupe };
  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
