/* Film Lab — luồng nền chạy model nhận diện, để giao diện không đứng.
   Nhận {id, input: Float32Array, size} -> trả {id, raw} hoặc {id, error}. */
'use strict';
const DIR = new URL('../vendor/ai/', self.location.href).href;
let session = null;

function load() {
  if (session) return session;
  session = (async () => {
    importScripts(DIR + 'ort.wasm.min.js');
    self.ort.env.wasm.wasmPaths = DIR;
    self.ort.env.wasm.numThreads = 1; // nhiều luồng bị treo khi thử trong trình duyệt
    const res = await fetch(DIR + 'silueta.onnx');
    if (!res.ok) throw new Error(`không tải được model (${res.status})`);
    return self.ort.InferenceSession.create(await res.arrayBuffer(), { executionProviders: ['wasm'] });
  })();
  session.catch(() => { session = null; }); // cho phép thử lại
  return session;
}

self.onmessage = async (e) => {
  const { id, input, size } = e.data;
  try {
    const s = await load();
    const out = await s.run({ [s.inputNames[0]]: new self.ort.Tensor('float32', input, [1, 3, size, size]) });
    const raw = Float32Array.from(out[s.outputNames[0]].data.subarray(0, size * size));
    self.postMessage({ id, raw }, [raw.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};
