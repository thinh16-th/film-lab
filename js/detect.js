/* Film Lab — tự nhận diện chủ thể bằng model silueta (U²-Net rút gọn), chạy hoàn toàn trên máy.
   Thư viện và model chỉ nạp khi bấm nút lần đầu, từ app/vendor/ai/. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});
  const SIZE = 320;          // kích thước đầu vào cố định của model
  const REFINE_MAX = 1024;   // cạnh dài khi nắn lại đường viền theo ảnh
  const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

  /** RGBA -> tensor CHW đã chuẩn hoá như lúc huấn luyện model. */
  FL.toTensor = function (rgba) {
    const n = rgba.length / 4;
    let max = 1e-6;
    for (let i = 0; i < n; i++) max = Math.max(max, rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
    const out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[c * n + i] = (rgba[i * 4 + c] / max - MEAN[c]) / STD[c];
    return out;
  };

  function boxMean(src, w, h, r) {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      let s = 0;
      for (let x = 0; x <= Math.min(r, w - 1); x++) s += src[y * w + x];
      for (let x = 0; x < w; x++) {
        tmp[y * w + x] = s / (Math.min(w - 1, x + r) - Math.max(0, x - r) + 1);
        if (x + r + 1 < w) s += src[y * w + x + r + 1];
        if (x - r >= 0) s -= src[y * w + x - r];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = 0; y <= Math.min(r, h - 1); y++) s += tmp[y * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = s / (Math.min(h - 1, y + r) - Math.max(0, y - r) + 1);
        if (y + r + 1 < h) s += tmp[(y + r + 1) * w + x];
        if (y - r >= 0) s -= tmp[(y - r) * w + x];
      }
    }
    return out;
  }

  FL.boxMean = boxMean;

  /** Nắn vùng chọn thô theo đường nét của ảnh (guided filter). guide, mask: 0..1. */
  FL.refineMask = function (guide, mask, w, h, r, eps) {
    const n = w * h, mul = (a, b) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = a[i] * b[i]; return o; };
    const mI = boxMean(guide, w, h, r), mP = boxMean(mask, w, h, r);
    const cII = boxMean(mul(guide, guide), w, h, r), cIP = boxMean(mul(guide, mask), w, h, r);
    const a = new Float32Array(n), b = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      a[i] = (cIP[i] - mI[i] * mP[i]) / (cII[i] - mI[i] * mI[i] + eps);
      b[i] = mP[i] - a[i] * mI[i];
    }
    const mA = boxMean(a, w, h, r), mB = boxMean(b, w, h, r);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const v = Math.min(1, Math.max(0, (mA[i] * guide[i] + mB[i] - 0.15) / 0.7)); // dồn phần lưng chừng về hai đầu
      out[i] = v * v * (3 - 2 * v);
    }
    return out;
  };

  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  let worker = null, seq = 0;
  const waiting = new Map();

  function getWorker() {
    if (worker) return worker;
    worker = new Worker('js/detect-worker.js');
    worker.onmessage = (e) => {
      const p = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (p) { if (e.data.error) p.reject(new Error(e.data.error)); else p.resolve(e.data.raw); }
    };
    worker.onerror = () => { // luồng nền hỏng: bỏ đi để lần sau tạo lại
      worker = null;
      for (const p of waiting.values()) p.reject(new Error('không chạy được luồng nhận diện'));
      waiting.clear();
    };
    return worker;
  }
  function infer(input) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      waiting.set(id, { resolve, reject });
      getWorker().postMessage({ id, input, size: SIZE }, [input.buffer]);
    });
  }

  FL.detect = {
    /** Mở bằng nhấp đúp index.html thì trình duyệt chặn đọc model. */
    available: () => root.location.protocol !== 'file:',

    /** Ảnh -> canvas đen, độ đục = mức thuộc về chủ thể; null nếu không thấy chủ thể rõ ràng. */
    async run(source) {
      const small = canvas(SIZE, SIZE), sc = small.getContext('2d', { willReadFrequently: true });
      sc.imageSmoothingQuality = 'high';
      sc.drawImage(source, 0, 0, SIZE, SIZE);
      const k = Math.min(1, REFINE_MAX / Math.max(source.width, source.height));
      const w = Math.max(1, Math.round(source.width * k)), h = Math.max(1, Math.round(source.height * k));
      const big = canvas(w, h), bc = big.getContext('2d', { willReadFrequently: true });
      bc.imageSmoothingQuality = 'high';
      bc.drawImage(source, 0, 0, w, h);
      const rgba = bc.getImageData(0, 0, w, h).data;
      const input = FL.toTensor(sc.getImageData(0, 0, SIZE, SIZE).data);

      const raw = await infer(input);
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < SIZE * SIZE; i++) { lo = Math.min(lo, raw[i]); hi = Math.max(hi, raw[i]); }
      if (!(hi > 0.5)) return null;

      const id = sc.createImageData(SIZE, SIZE);
      for (let i = 0; i < SIZE * SIZE; i++) {
        id.data[i * 4] = Math.round((raw[i] - lo) / (hi - lo) * 255);
        id.data[i * 4 + 3] = 255;
      }
      sc.putImageData(id, 0, 0);
      bc.drawImage(small, 0, 0, w, h);
      const up = bc.getImageData(0, 0, w, h);
      const guide = new Float32Array(w * h), mask = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) {
        guide[i] = (0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]) / 255;
        mask[i] = up.data[i * 4] / 255;
      }
      const fine = FL.refineMask(guide, mask, w, h, Math.max(2, Math.round(Math.max(w, h) * 0.008)), 1e-3);
      for (let i = 0; i < w * h; i++) {
        up.data[i * 4] = up.data[i * 4 + 1] = up.data[i * 4 + 2] = 0;
        up.data[i * 4 + 3] = Math.round(fine[i] * 255);
      }
      bc.putImageData(up, 0, 0);
      return big;
    },
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FL;
})(typeof window !== 'undefined' ? window : globalThis);
