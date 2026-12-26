/* Film Lab — GLSL ES 3.00. Bốn pass: color -> bright -> blur -> final. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});

  const HEAD = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
`;

  const NOISE = `
float hash(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p){
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return s / 0.9375;
}
`;

  /* Vùng làm mờ: 1 = mờ, 0 = giữ rõ. Dùng chung cho pass lens và final. */
  const LENS = `
uniform sampler2D uMask;
uniform float uLensSize, uLensInvert;
uniform int uLensMode;
float lensAt(vec2 uv){
  float m;
  if (uLensMode == 0) m = texture(uMask, vec2(uv.x, 1.0 - uv.y)).r;
  else { float rr = mix(0.12, 0.55, uLensSize); m = smoothstep(rr, rr + 0.22, length(uv - 0.5)); }
  return uLensInvert > 0.5 ? 1.0 - m : m;
}
`;

  const vert = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }
`;

  /* Pass 1: chỉnh màu. Ảnh nguồn nạp không lật nên lật trục y ở đây. */
  const color = HEAD + `
uniform sampler2D uSrc;
uniform float uStrength, uExposure, uContrast, uHighlights, uShadows, uFade;
uniform float uTemp, uTint, uSat, uVib;
uniform vec3 uHsl[8];
uniform float uHslOn;
uniform vec3 uSplitS, uSplitH;
uniform float uSplitSAmt, uSplitHAmt;

const float BAND_HUE[8] = float[8](0.0, 30.0, 60.0, 120.0, 180.0, 225.0, 275.0, 320.0);
const float BAND_W[8]   = float[8](30.0, 30.0, 45.0, 60.0, 55.0, 50.0, 45.0, 40.0);

vec3 rgb2hsl(vec3 c){
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float l = (mx + mn) * 0.5, d = mx - mn, h = 0.0, s = 0.0;
  if (d > 1e-5) {
    s = d / (1.0 - abs(2.0 * l - 1.0) + 1e-5);
    if (mx == c.r) h = mod((c.g - c.b) / d, 6.0);
    else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
    else h = (c.r - c.g) / d + 4.0;
    h /= 6.0;
  }
  return vec3(h, clamp(s, 0.0, 1.0), l);
}
vec3 hsl2rgb(vec3 x){
  vec3 k = mod(vec3(0.0, 8.0, 4.0) + x.x * 12.0, 12.0);
  float a = x.y * min(x.z, 1.0 - x.z);
  return x.z - a * max(min(min(k - 3.0, 9.0 - k), 1.0), -1.0);
}

void main(){
  vec3 o = texture(uSrc, vec2(vUv.x, 1.0 - vUv.y)).rgb;
  vec3 c = o;

  // Phơi sáng: +-1.5 stop
  c *= exp2(uExposure * 1.5);

  // Nhiệt độ / tông màu, giữ nguyên độ sáng
  float l0 = luma(c);
  c *= vec3(1.0 + 0.25 * uTemp + 0.075 * uTint, 1.0 - 0.15 * uTint, 1.0 - 0.25 * uTemp + 0.075 * uTint);
  c *= l0 / max(luma(c), 1e-4);

  // Tương phản quanh điểm giữa
  c = (c - 0.5) * (uContrast > 0.0 ? 1.0 + uContrast * 0.7 : 1.0 + uContrast * 0.5) + 0.5;
  c = max(c, 0.0);

  // Vùng sáng / vùng tối
  float l = luma(c);
  c *= 1.0 + uHighlights * 0.35 * smoothstep(0.4, 1.0, l);
  float sm = 1.0 - smoothstep(0.0, 0.6, l);
  c = mix(c, pow(c, vec3(exp2(-uShadows * 0.8))), sm);
  c = clamp(c, 0.0, 1.0);

  // HSL theo 8 dải màu
  if (uHslOn > 0.5) {
    vec3 hsl = rgb2hsl(c);
    float hd = hsl.x * 360.0;
    vec3 d = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float dist = abs(hd - BAND_HUE[i]);
      dist = min(dist, 360.0 - dist);
      float w = max(0.0, 1.0 - dist / BAND_W[i]);
      d += w * w * (3.0 - 2.0 * w) * uHsl[i];
    }
    d *= smoothstep(0.04, 0.22, hsl.y);
    hsl.x = fract(hsl.x + d.x * (30.0 / 360.0));
    hsl.y = clamp(hsl.y * (1.0 + d.y), 0.0, 1.0);
    hsl.z = clamp(hsl.z * (1.0 + d.z * 0.4), 0.0, 1.0);
    c = hsl2rgb(hsl);
  }

  // Bão hòa / độ rực
  l = luma(c);
  c = mix(vec3(l), c, 1.0 + uSat);
  float spx = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  c = mix(vec3(luma(c)), c, 1.0 + uVib * (1.0 - clamp(spx, 0.0, 1.0)));
  c = clamp(c, 0.0, 1.0);

  // Tách tông: chỉ thêm sắc, không đổi độ sáng
  l = luma(c);
  c += (uSplitS - luma(uSplitS)) * uSplitSAmt * 0.6 * (1.0 - l) * (1.0 - l);
  c += (uSplitH - luma(uSplitH)) * uSplitHAmt * 0.6 * l * l;

  // Phai màu: nâng điểm đen, hạ nhẹ điểm trắng
  c = c * (1.0 - 0.25 * uFade) + 0.20 * uFade;

  outColor = vec4(mix(o, clamp(c, 0.0, 1.0), uStrength), 1.0);
}
`;

  /* Pass 2: giữ lại vùng sáng để làm quầng. */
  const bright = HEAD + `
uniform sampler2D uTex;
uniform float uThreshold;
void main(){
  vec3 c = texture(uTex, vUv).rgb;
  float th = mix(0.3, 0.95, uThreshold);
  outColor = vec4(c * smoothstep(th, min(th + 0.25, 1.0), luma(c)), 1.0);
}
`;

  /* Trước khi làm mờ vùng: nhân màu với trọng số nền để màu chủ thể không lem thành quầng quanh viền. */
  const lens = HEAD + LENS + `
uniform sampler2D uTex;
void main(){
  float w = mix(0.01, 1.0, lensAt(vUv));
  outColor = vec4(texture(uTex, vUv).rgb * w, w);
}
`;

  /* Pass 3: Gauss tách trục, 9 mẫu. */
  const blur = HEAD + `
uniform sampler2D uTex;
uniform vec2 uDir;
void main(){
  vec4 s = texture(uTex, vUv) * 0.227027;
  s += (texture(uTex, vUv + uDir * 1.0) + texture(uTex, vUv - uDir * 1.0)) * 0.1945946;
  s += (texture(uTex, vUv + uDir * 2.0) + texture(uTex, vUv - uDir * 2.0)) * 0.1216216;
  s += (texture(uTex, vUv + uDir * 3.0) + texture(uTex, vUv - uDir * 3.0)) * 0.054054;
  s += (texture(uTex, vUv + uDir * 4.0) + texture(uTex, vUv - uDir * 4.0)) * 0.016216;
  outColor = s;
}
`;

  /* Pass 4: quầng sáng -> tối góc -> hạt -> chất liệu -> bụi xước.
     p là toạ độ "điểm ảnh chuẩn" (cạnh dài = 1500) nên không phụ thuộc độ phân giải. */
  const final = HEAD + NOISE + LENS + `
uniform sampler2D uTex, uBlur;
uniform vec2 uRes;
uniform float uOriginal;
uniform float uHalAmt, uVignette;
uniform float uGrainAmt, uGrainSize, uGrainRough;
uniform int uTexType, uTexBlend;
uniform float uTexAmt, uTexScale;
uniform float uDust;
// Làm mờ vùng: uLens là bản mờ của ảnh, uMask là vùng cọ (trắng = mờ)
uniform sampler2D uLens;
uniform float uLensAmt, uMaskShow;

float texLinen(vec2 q){
  float tx = 0.5 + 0.5 * sin(q.x * 6.2831 + 3.0 * vnoise(vec2(q.x * 0.5, q.y * 0.07)));
  float ty = 0.5 + 0.5 * sin(q.y * 6.2831 + 3.0 * vnoise(vec2(q.x * 0.07, q.y * 0.5) + 31.0));
  float sa = vnoise(q * vec2(0.9, 0.04));
  float sb = vnoise(q.yx * vec2(0.9, 0.04) + 9.0);
  float weave = (tx * (0.6 + 0.8 * sa) + ty * (0.6 + 0.8 * sb)) * 0.5;
  float worn = fbm(q * 0.03);
  return 0.5 + (weave - 0.5) * 0.9 + (worn - 0.5) * 0.5 + (hash(floor(q * 4.0)) - 0.5) * 0.12;
}
float texCanvas(vec2 q){
  q *= 0.8;
  vec2 cell = floor(q), f = fract(q);
  float a = sin(f.x * 3.14159), b = sin(f.y * 3.14159);
  float v = mod(cell.x + cell.y, 2.0) < 1.0 ? a * (0.55 + 0.45 * b) : b * (0.55 + 0.45 * a);
  return 0.5 + (v - 0.6) * 1.0 + (vnoise(q * 0.2) - 0.5) * 0.25;
}
float texPaper(vec2 q){
  return 0.5 + (fbm(q * 0.08) - 0.5) * 0.7
             + (vnoise(q * vec2(1.5, 0.25) + 5.0) - 0.5) * 0.25
             + (vnoise(q * 2.0) - 0.5) * 0.15;
}

void main(){
  vec3 c = texture(uTex, vUv).rgb;
  if (uOriginal > 0.5) { outColor = vec4(c, 1.0); return; }
  vec2 p = vUv * uRes / max(uRes.x, uRes.y) * 1500.0;

  // Làm mờ vùng (trước mọi hiệu ứng để hạt vẫn phủ đều lên vùng mờ)
  if (uLensAmt > 0.0) {
    float lensMask = lensAt(vUv);
    vec4 far = texture(uLens, vUv);
    c = mix(c, far.rgb / max(far.a, 0.004), lensMask);
  }

  // Quầng sáng (halation): đỏ cam quanh vùng sáng, hòa kiểu screen
  if (uHalAmt > 0.0) {
    vec3 glow = texture(uBlur, vUv).rgb;
    vec3 hal = mix(glow, luma(glow) * vec3(1.0, 0.35, 0.15) * 1.6, 0.7);
    c = 1.0 - (1.0 - c) * (1.0 - clamp(hal * uHalAmt * 1.2, 0.0, 1.0));
  }

  // Tối góc
  float r = length(vUv - 0.5) * 1.4142;
  c *= 1.0 - uVignette * 0.75 * smoothstep(0.35, 1.0, r);

  // Hạt film: nhiều hơn ở vùng trung tính, ít hơn ở trắng và đen tuyệt đối
  if (uGrainAmt > 0.0) {
    float gs = mix(0.6, 3.5, uGrainSize);
    float n = (vnoise(p / gs) - 0.5) + uGrainRough * 0.8 * (vnoise(p / (gs * 2.7) + 17.0) - 0.5);
    float l = luma(c);
    float w = mix(1.0, 4.0 * l * (1.0 - l) + 0.25, 0.6);
    c += n * uGrainAmt * 0.35 * w;
  }

  // Chất liệu
  if (uTexType > 0) {
    vec2 q = p / mix(1.5, 8.0, uTexScale);
    float t = uTexType == 1 ? texLinen(q) : (uTexType == 2 ? texCanvas(q) : texPaper(q));
    t = clamp(t, 0.0, 1.0);
    vec3 b = clamp(c, 0.0, 1.0), res;
    if (uTexBlend == 0) res = mix(2.0 * b * t, 1.0 - 2.0 * (1.0 - b) * (1.0 - t), step(0.5, b));
    else if (uTexBlend == 1) res = (1.0 - 2.0 * t) * b * b + 2.0 * t * b;
    else res = b * (0.5 + t);
    c = mix(c, res, uTexAmt);
  }

  // Bụi và vết xước
  if (uDust > 0.0) {
    vec2 g = p / 40.0, id = floor(g);
    float speck = 0.0;
    if (hash(id + 3.1) > 1.0 - uDust * 0.25) {
      vec2 ctr = id + vec2(hash(id + 7.7), hash(id + 13.3));
      float rad = mix(0.015, 0.06, hash(id + 21.9));
      speck = smoothstep(rad, rad * 0.4, length(g - ctr));
      speck *= hash(id + 5.5) > 0.3 ? 1.0 : -0.8;
    }
    float col = floor(p.x / 90.0), line = 0.0;
    if (hash(vec2(col, 1.7)) > 1.0 - uDust * 0.12) {
      float x = (col + hash(vec2(col, 4.2))) * 90.0 + (vnoise(vec2(col, p.y * 0.01)) - 0.5) * 8.0;
      line = smoothstep(0.9, 0.0, abs(p.x - x)) * step(0.45, vnoise(vec2(col * 3.3, p.y * 0.004)));
    }
    c += speck * 0.5 + line * 0.3;
  }

  c = clamp(c, 0.0, 1.0);
  if (uMaskShow > 0.5) c = mix(c, vec3(1.0, 0.25, 0.2), (1.0 - lensAt(vUv)) * 0.5); // vùng đang chọn
  outColor = vec4(c, 1.0);
}
`;

  /* Pass 5 (chỉ khi có khung): đặt ảnh vào khung, phần thừa lấp bằng màu, ảnh mờ hoặc dải màu lấy từ ảnh. */
  const compose = HEAD + `
uniform sampler2D uTex, uBlur;
uniform vec4 uRect;   // x, y, w, h của ảnh trong khung (uv)
uniform vec2 uCover;  // hệ số để ảnh mờ phủ kín khung
uniform vec3 uColor;
uniform int uMode;    // 0 màu, 1 ảnh mờ, 2 dải màu
void main(){
  vec2 q = (vUv - uRect.xy) / uRect.zw;
  if (q.x >= 0.0 && q.x <= 1.0 && q.y >= 0.0 && q.y <= 1.0) { outColor = vec4(texture(uTex, q).rgb, 1.0); return; }
  vec3 bg = uColor;
  if (uMode == 1) bg = texture(uBlur, (vUv - 0.5) * uCover + 0.5).rgb * 0.88;
  else if (uMode == 2) bg = mix(texture(uBlur, vec2(0.5, 0.12)).rgb, texture(uBlur, vec2(0.5, 0.88)).rgb, vUv.y);
  outColor = vec4(bg, 1.0);
}
`;

  FL.SHADERS = { vert, color, bright, blur, lens, final, compose };
})(typeof window !== 'undefined' ? window : globalThis);
