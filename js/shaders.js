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
uniform vec4 uSrcRect; // phần nguồn được lấy (x, y, rộng, cao), gốc trên trái; rộng âm là lật gương
uniform float uStrength, uExposure, uContrast, uHighlights, uShadows, uFade;
uniform float uTemp, uTint, uSat, uVib, uDensity, uBurn;
uniform mat3 uMix;
uniform vec3 uHsl[8];
uniform float uHslOn;
uniform vec3 uSplitS, uSplitH;
uniform float uSplitSAmt, uSplitHAmt;
// Đánh đèn: uLamp = (x, y theo vUv), màu đèn đã nhân độ đậm
uniform int uLamps;
uniform highp sampler2D uCurve; // bảng 256 mức: Trắng, Đen và đường cong
uniform highp sampler3D uLut;
uniform float uCurveOn, uLutAmt, uLutSize;
uniform vec2 uLampPos[2], uLampAspect;
uniform vec3 uLampRgb[2];
uniform float uLampAmt, uLampSize, uLampSoft, uLampDark;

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

/* Chiếu đèn lên cảnh trước khi vào phim: nhân ánh sáng nên giữ chi tiết và màu của vật. */
vec3 relight(vec3 c){
  float r = mix(0.12, 1.0, uLampSize), e = mix(0.12, 1.0, uLampSoft);
  float reach = 0.0, sum = 0.0, l = luma(c);
  vec3 lamp = vec3(0.0);
  for (int i = 0; i < uLamps; i++) {
    float g = 1.0 - smoothstep(1.0 - e, 1.0 + e, length((vUv - uLampPos[i]) * uLampAspect) / r);
    reach = max(reach, g);
    sum += g;
    lamp += g * g * uLampRgb[i];
  }
  lamp /= max(sum, 1e-4); // chỗ hai đèn chồng nhau: pha màu, đèn gần hơn thắng, không sáng gấp đôi
  // vùng tối được nâng nhiều, vùng vốn đã sáng nhận ít hơn
  float gain = exp2(3.0 * uLampAmt * (1.0 - 0.8 * smoothstep(0.1, 0.8, l)));
  float w = min(1.0, uLampAmt * 2.0);
  vec3 k = vec3(exp2(-3.5 * uLampDark * (1.0 - reach)) * (1.0 - reach * w)) + lamp * w * gain;
  vec3 x = pow(pow(c, vec3(2.2)) * k + lamp * w * 0.006, vec3(1.0 / 2.2)); // chút sáng trong không khí
  // nén phần vượt trắng theo kênh sáng nhất, để chỗ trắng vẫn mang màu đèn
  float top = max(1.0, pow(max(k.r, max(k.g, k.b)) + 0.02, 1.0 / 2.2));
  vec3 t = clamp((x - 0.7) / (top - 0.7), 0.0, 1.0);
  return mix(x, 0.7 + 0.3 * (1.0 - pow(1.0 - t, vec3((top - 0.7) / 0.3))), step(0.7, x));
}

void main(){
  vec3 o = texture(uSrc, uSrcRect.xy + vec2(vUv.x, 1.0 - vUv.y) * uSrcRect.zw).rgb;
  vec3 c = uLamps > 0 ? relight(o) : o;

  // Phơi sáng: +-1.5 stop
  float ev = exp2(uExposure * 1.5);
  c *= ev;

  // Nhiệt độ / tông màu, giữ nguyên độ sáng
  float l0 = luma(c);
  vec3 wb = vec3(1.0 + 0.25 * uTemp + 0.075 * uTint, 1.0 - 0.15 * uTint, 1.0 - 0.25 * uTemp + 0.075 * uTint);
  c *= wb;
  c *= l0 / max(luma(c), 1e-4);

  // Đảo màu: mỗi hàng của ma trận cộng lại bằng 1 nên xám vẫn xám
  c = uMix * c;
  vec3 top = uMix * (ev * wb / luma(wb)); // trắng của ảnh gốc đang nằm ở đâu

  // Giảm tương phản quanh điểm giữa
  if (uContrast < 0.0) {
    float k = 1.0 + uContrast * 0.5;
    c = (c - 0.5) * k + 0.5;
    top = (top - 0.5) * k + 0.5;
  }

  // Vai sáng của film: phần vượt trắng được nén dần, trắng của ảnh gốc về đúng 1. Không chỉnh gì thì không đổi.
  top = max(top, 1.0);
  vec3 t = clamp((c - 0.7) / (top - 0.7), 0.0, 1.0);
  c = mix(min(c, 1.0), 0.7 + 0.3 * (1.0 - pow(1.0 - t, (top - 0.7) / 0.3)), step(0.7, c));
  c = max(c, 0.0);

  // Tăng tương phản: cong ở hai đầu nên không cháy trắng, không bệt đen
  if (uContrast > 0.0) {
    vec3 k = vec3(1.0 + uContrast * 0.7);
    c = mix(0.5 * pow(2.0 * c, k), 1.0 - 0.5 * pow(max(2.0 - 2.0 * c, 0.0), k), step(0.5, c));
  }

  // Vùng sáng / vùng tối
  float l = luma(c);
  c *= 1.0 + uHighlights * 0.35 * smoothstep(0.4, 1.0, l);
  float sm = 1.0 - smoothstep(0.0, 0.6, l);
  c = mix(c, pow(c, vec3(exp2(-uShadows * 0.8))), sm);
  c = clamp(c, 0.0, 1.0);

  // Trắng, Đen, đường cong
  if (uCurveOn > 0.5) {
    vec3 at = (c * 255.0 + 0.5) / 256.0;
    c = vec3(texture(uCurve, vec2(at.r, 0.5)).r, texture(uCurve, vec2(at.g, 0.5)).g, texture(uCurve, vec2(at.b, 0.5)).b);
  }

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

  // Độ đậm màu film: màu càng đậm càng sẫm; da được giữ nhẹ tay; vùng rất sáng nhạt màu dần
  if (uDensity > 0.0) {
    float M = max(max(c.r, c.g), max(c.b, 1e-4)), sat = (M - min(c.r, min(c.g, c.b))) / M;
    c = M * pow(c / M, vec3(1.0 + 0.55 * uDensity * mix(0.45, 1.0, smoothstep(0.3, 0.65, sat))));
    l = luma(c);
    c = mix(c, vec3(l), 0.6 * uDensity * smoothstep(0.72, 1.0, l));
  }

  // Tách tông: chỉ thêm sắc, không đổi độ sáng
  l = luma(c);
  c += (uSplitS - luma(uSplitS)) * uSplitSAmt * 0.6 * (1.0 - l) * (1.0 - l);
  c += (uSplitH - luma(uSplitH)) * uSplitHAmt * 0.6 * l * l;

  // Cháy sáng: vùng sáng tan dần vào trắng ngả ấm (ảnh đen trắng thì trắng trung tính)
  if (uBurn > 0.0) {
    l = luma(clamp(c, 0.0, 1.0));
    float b = uBurn * smoothstep(0.5 - 0.2 * uBurn, 1.0, l);
    c = 1.0 - (1.0 - clamp(c, 0.0, 1.0)) * (1.0 - b * (uSat < -0.985 ? vec3(0.95) : vec3(0.98, 0.945, 0.86)));
  }

  // LUT đã nhập: đứng ở vị trí của filter
  if (uLutAmt > 0.0) {
    vec3 x = clamp(c, 0.0, 1.0);
    c = mix(x, texture(uLut, (x * (uLutSize - 1.0) + 0.5) / uLutSize).rgb, uLutAmt);
  }

  // Phai màu: nâng điểm đen, hạ nhẹ điểm trắng
  c = c * (1.0 - 0.25 * uFade) + 0.20 * uFade;

  outColor = vec4(mix(o, clamp(c, 0.0, 1.0), uStrength), 1.0);
}
`;

  /* Khử mù, rõ nét, sắc nét. uBase: bản mờ rộng của ảnh. Chỉ chạy khi có chỉnh. */
  const detail = HEAD + `
uniform sampler2D uTex, uBase;
uniform vec2 uRes;
uniform float uClarity, uDehaze, uSharp;
void main(){
  vec3 o = texture(uTex, vUv).rgb, c = o, b = texture(uBase, vUv).rgb;
  float l = luma(o), wide = luma(b);
  if (uDehaze > 0.0) { // trừ lớp sương ước lượng từ kênh tối nhất của vùng xung quanh
    float h = 0.5 * uDehaze * min(b.r, min(b.g, b.b));
    c = pow(max((c - h) / (1.0 - h), 0.0), vec3(1.0 - 0.18 * uDehaze));
  } else if (uDehaze < 0.0) c = mix(c, vec3(0.82), -0.38 * uDehaze);
  float mid = 1.0 - pow(abs(2.0 * l - 1.0), 3.0); // nhẹ tay ở hai đầu để không đen bệt, không quầng
  c += 0.65 * uClarity * clamp(l - wide, -0.3, 0.3) * mid;
  if (uSharp > 0.0) {
    vec2 d = max(vec2(1.0), vec2(max(uRes.x, uRes.y) / 1500.0)) / uRes;
    float n = 0.25 * (luma(texture(uTex, vUv + d).rgb) + luma(texture(uTex, vUv - d).rgb) + luma(texture(uTex, vUv + vec2(d.x, -d.y)).rgb) + luma(texture(uTex, vUv + vec2(-d.x, d.y)).rgb));
    float e = l - n;
    c += 1.5 * uSharp * clamp(e, -0.12, 0.12) * smoothstep(0.004, 0.02, abs(e)); // bỏ qua nhiễu li ti
  }
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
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

  /* Nét mờ khi chụp: lấy trung bình dọc đường di chuyển của máy. Tính bằng ánh sáng tuyến tính nên đèn kéo thành vệt.
     Mỗi mẫu đọc ở tầng mipmap vừa với khoảng cách giữa hai mẫu, nên ít mẫu mà không lộ bậc và bản xuất giống bản xem. */
  const motion = HEAD + `
uniform sampler2D uTex;
uniform vec2 uRes, uCenter;
uniform float uAmt, uAngle, uTrail, uKeep;
uniform int uType; // 1 rung tay, 2 bóng ma, 3 phóng, 4 xoáy, 5 lệch nét, 6 mơ màng
const int N = 40;
void main(){
  vec4 base = texture(uTex, vUv);
  float side = max(uRes.x, uRes.y);
  vec2 px = uRes / side;                    // đổi uv sang đơn vị cạnh dài
  vec2 q = (vUv - uCenter) * px;
  float far = smoothstep(0.1, 0.62, length(q));
  float k = uAmt * mix(1.0, far, uKeep);    // giữ rõ quanh tâm
  vec2 dir = vec2(cos(uAngle), sin(uAngle));
  float len = uType == 1 ? 0.16 * k : uType == 2 ? 0.2 * k : uType == 3 ? 0.55 * k * length(q) : uType == 4 ? 0.7 * k * length(q) : uType == 5 ? 0.045 * k : 0.07 * k;
  if (len * side < 0.75) { outColor = base; return; }
  float gap = uType >= 5 ? 1.8 * len / sqrt(float(N)) : len / float(N);
  float lod = max(0.0, log2(gap * side * 1.4));
  vec3 sum = vec3(0.0);
  float ws = 0.0;
  for (int i = 0; i < N; i++) {
    float f = (float(i) + 0.5) / float(N), t = f - 0.5;
    vec2 at;
    float w = 1.0;
    if (uType == 1) at = q + dir * len * t + vec2(-dir.y, dir.x) * len * (0.09 * (t * t * 4.0 - 0.33) + 0.03 * sin(t * 9.0)); // tay rung theo đường hơi cong
    else if (uType == 2) { at = q - dir * len * f; w = 1.0 - 0.75 * f; }
    else if (uType == 3) at = q * (1.0 - 0.55 * k * f);
    else if (uType == 4) { float a = 0.7 * k * t, c = cos(a), s = sin(a); at = vec2(q.x * c - q.y * s, q.x * s + q.y * c); }
    else { float a = float(i) * 2.399963, r = len * sqrt(f); at = q + r * vec2(cos(a), sin(a)); }
    vec2 uv = at / px + uCenter;
    uv = 1.0 - abs(1.0 - mod(uv, 2.0)); // ra ngoài mép thì soi gương
    vec3 s = textureLod(uTex, uv, lod).rgb;
    vec3 lin = pow(s, vec3(2.2));
    w *= 1.0 + 9.0 * uTrail * uTrail * smoothstep(0.55, 1.0, luma(s)); // đèn sáng để lại vệt rõ hơn
    sum += lin * w;
    ws += w;
  }
  vec3 c = pow(sum / ws, vec3(1.0 / 2.2));
  if (uType == 2) c = mix(max(c, base.rgb * 0.75), base.rgb, 0.45);                       // flash cuối chuyến: hình rõ đè lên vệt mờ
  else if (uType == 6) c = mix(base.rgb, 1.0 - (1.0 - base.rgb) * (1.0 - c * 0.6), min(1.0, k * 1.8)) * 0.5 + c * 0.5;
  float on = smoothstep(0.75, 3.0, len * side); // vùng gần như không mờ thì trả về ảnh nét
  outColor = vec4(mix(base.rgb, c, on), 1.0);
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

  /* Pass 4: ống kính -> flash -> quầng sáng -> tối góc -> lọt sáng -> dấu ngày -> hạt -> chất liệu -> bụi xước.
     p là toạ độ "điểm ảnh chuẩn" (cạnh dài = 1500) nên không phụ thuộc độ phân giải. */
  const final = HEAD + NOISE + LENS + `
uniform sampler2D uTex, uBlur;
uniform vec2 uRes;
uniform float uOriginal;
uniform float uHalAmt, uVignette;
uniform float uGrainAmt, uGrainSize, uGrainRough;
uniform int uTexType, uTexBlend;
uniform float uTexAmt, uTexScale;
uniform float uDust, uLofi;
uniform sampler2D uSoftTex, uStamp;
uniform float uBloom; // quầng trắng quanh vùng cháy sáng
uniform float uSoft, uAberr, uFlash, uLeak, uGrainColor; // uGrainColor = 0: ảnh đen trắng, mọi hiệu ứng đều không màu
uniform vec2 uSeed;       // dời hạt, bụi, vệt sáng; (0, 0) là vị trí mặc định
uniform vec4 uStampRect;  // x, y, w, h của dấu ngày trong ảnh, gốc trên trái; w = 0 là không có
uniform vec3 uStampColor;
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
  vec2 fromMid = (vUv - 0.5) * uRes / length(uRes) * 2.0; // dài 1 ở góc ảnh
  float r2 = dot(fromMid, fromMid);

  // Ống kính rẻ: ba màu lệch nhau dần về phía mép
  if (uAberr > 0.0 && uGrainColor > 0.5) {
    float e = 0.004 * uAberr;
    c.r = texture(uTex, 0.5 + (vUv - 0.5) * (1.0 - e)).r;
    c.b = texture(uTex, 0.5 + (vUv - 0.5) * (1.0 + e)).b;
  }

  // Cảm biến bé và ảnh nén: chi tiết giảm, viền gắt, màu bệt theo ô như JPEG nhỏ
  if (uLofi > 0.0) {
    vec2 g = uRes / max(uRes.x, uRes.y) * mix(1300.0, 330.0, uLofi);
    #define TAP(p, r) (0.25 * (texture(uTex, (p) + vec2(r, r) / g).rgb + texture(uTex, (p) + vec2(-(r), r) / g).rgb + texture(uTex, (p) + vec2(r, -(r)) / g).rgb + texture(uTex, (p) - vec2(r, r) / g).rgb))
    float fine = luma(TAP(vUv, 0.3)), wide = luma(TAP(vUv, 1.3));
    vec3 k = TAP((floor(vUv * g / 3.0) + 0.5) * 3.0 / g, 0.9);
    vec3 low = vec3(fine + 0.55 * (fine - wide)) + mix(TAP(vUv, 1.3) - wide, k - luma(k), 0.65);
    c = mix(c, clamp(low + c - texture(uTex, vUv).rgb, 0.0, 1.0), min(1.0, uLofi * 3.0)); // giữ phần lệch màu mép đã tính ở trên
  }

  // Làm mờ vùng (trước mọi hiệu ứng để hạt vẫn phủ đều lên vùng mờ)
  if (uLensAmt > 0.0) {
    float lensMask = lensAt(vUv);
    vec4 far = texture(uLens, vUv);
    c = mix(c, far.rgb / max(far.a, 0.004), lensMask);
  }

  // Ống kính mềm: hòa bản mờ, mép ảnh mềm hơn giữa
  if (uSoft > 0.0) c = mix(c, texture(uSoftTex, vUv).rgb, uSoft * (0.22 + 0.4 * smoothstep(0.25, 1.0, r2)));

  // Đèn flash gắn máy: giữa ảnh sáng lên, xung quanh tối theo khoảng cách
  if (uFlash > 0.0) {
    float g = exp(-2.6 * r2);
    float gain = exp2(uFlash * mix(-1.7, 0.45, g) / 2.2);
    float w = max(gain, 1.0);
    vec3 x = c * gain, k = clamp((x - 0.7) / (w - 0.7), 0.0, 1.0);
    c = mix(x, 0.7 + 0.3 * (1.0 - pow(1.0 - k, vec3((w - 0.7) / 0.3))), step(0.7, x));
    if (uGrainColor > 0.5) c *= mix(vec3(1.0), vec3(0.985, 1.0, 1.03), uFlash * g);
  }

  // Quầng sáng (halation): đỏ cam quanh vùng sáng, hòa kiểu screen
  if (uHalAmt > 0.0) {
    vec3 glow = texture(uBlur, vUv).rgb;
    // sát nguồn sáng ngả cam, càng xa càng đỏ; chỗ đã sáng thì nhận ít hơn
    float g = luma(glow);
    vec3 hal = mix(glow, g * mix(vec3(1.0, 0.24, 0.09), vec3(1.0, 0.46, 0.22), smoothstep(0.08, 0.6, g)) * 1.7, 0.75);
    hal *= 1.0 - 0.5 * smoothstep(0.6, 1.0, luma(c));
    c = 1.0 - (1.0 - c) * (1.0 - clamp(hal * uHalAmt * 1.5, 0.0, 1.0));
  }

  // Cháy sáng: ánh sáng tràn sang vùng bên cạnh
  if (uBloom > 0.0) {
    vec3 g = texture(uSoftTex, vUv).rgb;
    float b = uBloom * 0.75 * smoothstep(0.45, 0.95, luma(g));
    c = 1.0 - (1.0 - c) * (1.0 - clamp(g * b * (uGrainColor > 0.5 ? vec3(1.0, 0.95, 0.88) : vec3(1.0)), 0.0, 1.0));
  }

  // Tối góc
  float r = length(vUv - 0.5) * 1.4142;
  c *= 1.0 - uVignette * 0.75 * smoothstep(0.35, 1.0, r);

  // Lọt sáng: vệt cam đỏ bám một cạnh, có khi thêm cạnh thứ hai
  if (uLeak > 0.0) {
    for (int i = 0; i < 2; i++) {
      vec2 s = uSeed + float(i) * 41.0 + 3.0;
      float side = hash(s), wide = mix(0.05, 0.17, hash(s + 5.3));
      float d = side < 0.35 ? vUv.x : side < 0.7 ? 1.0 - vUv.x : side < 0.85 ? vUv.y : 1.0 - vUv.y;
      float along = side < 0.7 ? vUv.y : vUv.x;
      d += 0.12 * (fbm(vec2(along * 2.0, s.y * 0.37)) - 0.5);
      float L = exp(-max(d, 0.0) / wide) * mix(0.25, 1.0, smoothstep(0.3, 0.7, vnoise(vec2(along * 2.2 + s.x, s.y * 0.73))));
      if (i == 1) L *= step(0.55, hash(s + 9.1)) * 0.7;
      vec3 add = L * vec3(1.0, 0.3, 0.06) + L * L * L * vec3(0.5, 0.42, 0.2);
      if (uGrainColor < 0.5) add = vec3(luma(add) * 1.3);
      c = 1.0 - (1.0 - c) * (1.0 - clamp(add * uLeak * 1.1, 0.0, 0.97));
    }
  }

  // Dấu ngày: in bằng ánh sáng lên phim, nên nằm dưới hạt
  if (uStampRect.z > 0.0) {
    vec2 q = (vec2(vUv.x, 1.0 - vUv.y) - uStampRect.xy) / uStampRect.zw;
    if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) {
      vec2 m = texture(uStamp, q).rg;
      c *= 1.0 - 0.45 * m.g; // tối nhẹ quanh chữ để đọc được trên nền sáng
      c = 1.0 - (1.0 - c) * (1.0 - uStampColor * m.g * 0.42);
      c = mix(c, uStampColor, m.r * 0.94);
    }
  }

  // Hạt film: nhiều nhất ở vùng trung tính, ba lớp màu lệch nhau nhẹ; lưới xoay để không lộ ô vuông
  if (uGrainAmt > 0.0) {
    float gs = mix(0.6, 3.5, uGrainSize);
    vec2 g = mat2(0.8, 0.6, -0.6, 0.8) * p / gs + uSeed;
    vec3 n = vec3((vnoise(g) - 0.5) + uGrainRough * 0.8 * (vnoise(mat2(0.6, 0.8, -0.8, 0.6) * g / 2.7 + 17.0) - 0.5));
    if (uGrainColor > 0.5) n = n * 0.72 + 0.55 * (vec3(vnoise(g + 31.0), vnoise(g + 57.0), vnoise(g / 1.3 + 83.0)) - 0.5);
    float l = clamp(luma(c), 0.0, 1.0);
    c += n * uGrainAmt * 0.32 * (0.22 + 0.78 * pow(4.0 * l * (1.0 - l), 0.6));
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
    vec2 g = p / 40.0, id = floor(g) + uSeed;
    g += uSeed;
    float speck = 0.0;
    if (hash(id + 3.1) > 1.0 - uDust * 0.25) {
      vec2 ctr = id + vec2(hash(id + 7.7), hash(id + 13.3));
      float rad = mix(0.015, 0.06, hash(id + 21.9));
      speck = smoothstep(rad, rad * 0.4, length(g - ctr));
      speck *= hash(id + 5.5) > 0.3 ? 1.0 : -0.8;
    }
    float col = floor(p.x / 90.0) + uSeed.x, line = 0.0, px = p.x + uSeed.x * 90.0;
    if (hash(vec2(col, 1.7)) > 1.0 - uDust * 0.12) {
      float x = (col + hash(vec2(col, 4.2))) * 90.0 + (vnoise(vec2(col, p.y * 0.01)) - 0.5) * 8.0;
      line = smoothstep(0.9, 0.0, abs(px - x)) * step(0.45, vnoise(vec2(col * 3.3, p.y * 0.004)));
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

  FL.SHADERS = { vert, color, detail, motion, bright, blur, lens, final, compose };
})(typeof window !== 'undefined' ? window : globalThis);
