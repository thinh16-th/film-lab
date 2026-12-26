/* Film Lab — nhãn dán trên ảnh ghép. App không đóng gói hình nào: nhãn dán lấy từ ảnh, bàn phím hoặc bộ nhớ tạm của máy. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});

  /** Tách các emoji trong một chuỗi, giữ nguyên emoji ghép (cờ, gia đình, màu da); bỏ chữ thường. */
  FL.emojiOf = function (str) {
    const parts = typeof Intl !== 'undefined' && Intl.Segmenter
      ? [...new Intl.Segmenter('vi', { granularity: 'grapheme' }).segment(str)].map((x) => x.segment) : Array.from(str);
    return parts.filter((s) => /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(s));
  };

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

  /** Vẽ một nhãn dán. it = {x, y: tâm theo điểm ảnh, size, rot (độ), flip, outline}. */
  FL.drawCharm = function (ctx, image, it) {
    const k = it.size / Math.max(image.width, image.height), pic = it.outline ? cutout(image) : image;
    ctx.save();
    ctx.translate(it.x, it.y);
    ctx.rotate((it.rot || 0) * Math.PI / 180);
    if (it.flip) ctx.scale(-1, 1);
    ctx.imageSmoothingQuality = 'high';
    if (it.outline) { ctx.shadowColor = 'rgba(0,0,0,.25)'; ctx.shadowBlur = it.size * 0.03; ctx.shadowOffsetY = it.size * 0.01; }
    ctx.drawImage(pic, -pic.width * k / 2, -pic.height * k / 2, pic.width * k, pic.height * k);
    ctx.restore();
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
