/* Film Lab — bộ xử lý WebGL2. Nhận ảnh nội dung (đã xoay/crop) + recipe, vẽ lên canvas. */
(function (root) {
  'use strict';
  const FL = root.FL || (root.FL = {});
  const GLOW_SIZE = 384; // cạnh dài texture làm quầng sáng và nền mờ của khung
  const LENS_SIZE = 768; // cạnh dài texture làm mờ vùng

  const MAIN = ['final', 'color', 'blur', 'bright']; // ảnh nào cũng cần: biên dịch trước, có đủ là vẽ được

  function hueToRgb(deg) {
    const h = ((deg % 360) + 360) % 360 / 60;
    const x = 1 - Math.abs(h % 2 - 1);
    const t = [[1, x, 0], [x, 1, 0], [0, 1, x], [0, x, 1], [x, 0, 1], [1, 0, x]];
    return t[Math.floor(h) % 6];
  }
  const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

  class Engine {
    /** opts.live: dùng cho khung ngắm, không ai đọc lại canvas nên không cần giữ hình; quầng sáng tính ở cỡ nhỏ hơn. */
    constructor(canvas, opts) {
      const live = !!(opts && opts.live);
      this.glowSize = live ? 224 : GLOW_SIZE;
      this.srcRect = [0, 0, 1, 1];
      const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: !live, premultipliedAlpha: false, antialias: false });
      if (!gl) throw new Error('Trình duyệt không hỗ trợ WebGL2.');
      this.canvas = canvas;
      this.gl = gl;
      this.maxSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 16384);
      this.width = 0;   // kích thước ảnh nội dung
      this.height = 0;
      this.outW = 0;    // kích thước canvas (bằng nội dung, hoặc bằng khung)
      this.outH = 0;
      this.hasMask = false;

      const S = FL.SHADERS;
      this.prog = {};
      this._born = performance.now();
      this._vert = this._shader(gl.VERTEX_SHADER, S.vert);
      for (const k of [...MAIN, 'compose', 'detail', 'lens', 'motion']) this.prog[k] = this._program(S[k]);
      gl.flush(); // đẩy việc biên dịch đi ngay, không đợi tới lần vẽ đầu

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      this.src = this._texture();
      this.mask = this._texture();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
      this.fbA = this._target(); // ảnh sau chỉnh màu
      this.fbB = this._target(); // quầng sáng / nền mờ
      this.fbC = this._target();
      this.fbD = this._target(); // làm mờ vùng
      this.fbE = this._target();
      this.fbF = this._target(); // ảnh hoàn thiện, khi cần đặt vào khung
      this.fbG = this._target(); // bản mờ cho ống kính mềm
      this.fbH = this._target();
      this.fbI = this._target(); // ảnh sau nét mờ; đổi chỗ với fbA sau khi vẽ
      this.stamp = this._texture();
      this.curve = this._texture();
      this.curveKey = '';
      this.noLut = this._lut3d(1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); // sampler3D luôn cần một texture 3D
      this.lut = null;
      this.lutId = '';
      this.stampFrom = null;     // canvas dấu ngày đang nằm trong texture
    }

    _shader(type, src) {
      const gl = this.gl, sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    }

    /** Chỉ gửi đi biên dịch, không hỏi kết quả: hỏi ngay thì trang đứng chờ từng cái. Lỗi được kiểm ở _check, lần đầu dùng tới. */
    _program(fsSrc) {
      const gl = this.gl, p = gl.createProgram(), frag = this._shader(gl.FRAGMENT_SHADER, fsSrc);
      gl.attachShader(p, this._vert);
      gl.attachShader(p, frag);
      gl.bindAttribLocation(p, 0, 'aPos');
      gl.linkProgram(p);
      return { p, frag, ok: false, loc: new Map() };
    }

    /** Đã biên dịch xong chưa; hỏi không làm trang đứng. Trình duyệt không cho hỏi, hoặc đợi quá 8 giây: coi như xong, lúc vẽ sẽ tự chờ. */
    get ready() {
      if (this._ready || this.lost) return true;
      const gl = this.gl, x = gl.getExtension('KHR_parallel_shader_compile');
      this._ready = !x || performance.now() - this._born > 8000 || MAIN.every((k) => gl.getProgramParameter(this.prog[k].p, x.COMPLETION_STATUS_KHR));
      return this._ready;
    }

    _check(prog) {
      const gl = this.gl;
      if (!gl.getProgramParameter(prog.p, gl.LINK_STATUS)) {
        this._alive();
        throw new Error('Lỗi shader: ' + [gl.getShaderInfoLog(this._vert), gl.getShaderInfoLog(prog.frag), gl.getProgramInfoLog(prog.p)].filter(Boolean).join(' '));
      }
      prog.ok = true;
    }

    _texture() {
      const gl = this.gl;
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    }

    _lut3d(n, inside, format, type, data) {
      const gl = this.gl, T = gl.TEXTURE_3D, t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(T, t);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(T, k, gl.LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(T, k, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage3D(T, 0, inside, n, n, n, 0, format, type, data);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.activeTexture(gl.TEXTURE0);
      return t;
    }

    /** Đặt bảng đường cong và LUT cho pass màu. LUT chưa có trên máy thì bỏ qua. */
    _grade(r) {
      const gl = this.gl, table = FL.curveTable(r), key = table ? JSON.stringify([r.whites, r.blacks, r.curve]) : '';
      this._tex('uCurve', 6, this.curve);
      if (key !== this.curveKey || !this.curveSet) {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 256, 1, 0, gl.RGBA, gl.FLOAT, table || new Float32Array(1024));
        this.curveKey = key; this.curveSet = true;
      }
      this._f('uCurveOn', table ? 1 : 0);
      const L = r.lut ? FL.luts && FL.luts.get(r.lut) : null;
      if (L && this.lutId !== L.id) {
        if (this.lut) gl.deleteTexture(this.lut);
        this.lut = this._lut3d(L.size, gl.RGB16F, gl.RGB, gl.FLOAT, L.data);
        this.lutId = L.id;
      }
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_3D, L ? this.lut : this.noLut);
      this._i('uLut', 7);
      this._f('uLutAmt', L ? r.strength / 100 : 0);
      this._f('uLutSize', L ? L.size : 1);
    }

    _target() {
      const gl = this.gl;
      const tex = this._texture();
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { fb, tex, w: 0, h: 0 };
    }

    _resize(target, w, h) {
      if (target.w === w && target.h === h) return;
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, target.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      target.w = w;
      target.h = h;
    }

    _upload(tex, source) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }

    /** Nạp ảnh nội dung (ImageBitmap hoặc canvas). */
    setImage(source) {
      const w = source.width, h = source.height;
      if (w > this.maxSize || h > this.maxSize) throw new Error(`Ảnh ${w}x${h} vượt giới hạn ${this.maxSize}px của GPU.`);
      this._upload(this.src, source);
      this.srcRect = [0, 0, 1, 1];
      this._size(w, h);
    }

    /** Nạp thẳng một hình của video, không qua canvas 2D. rect: phần lấy (0..1); mirror: lật gương; w, h: cỡ vẽ ra. */
    setVideo(video, rect, mirror, w, h) {
      this._upload(this.src, video);
      this.srcRect = mirror ? [rect.x + rect.w, rect.y, -rect.w, rect.h] : [rect.x, rect.y, rect.w, rect.h];
      this._size(w, h);
    }

    _size(w, h) {
      if (this.width !== w || this.height !== h) for (const t of [this.fbI, this.fbF]) if (t.w) this._resize(t, 1, 1); // trả bộ nhớ: sau khi xuất ảnh 12 MP mỗi vùng giữ gần 50 MB
      this.width = w;
      this.height = h;
      this._resize(this.fbA, w, h);
      const sized = (limit) => {
        const k = Math.min(1, limit / Math.max(w, h));
        return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
      };
      const [gw, gh] = sized(this.glowSize);
      this._resize(this.fbB, gw, gh);
      this._resize(this.fbC, gw, gh);
      this._resize(this.fbG, gw, gh);
      this._resize(this.fbH, gw, gh);
      const [lw, lh] = sized(LENS_SIZE);
      this._resize(this.fbD, lw, lh);
      this._resize(this.fbE, lw, lh);
    }

    /** Nạp vùng cọ làm mờ (canvas đen trắng cùng tỉ lệ với ảnh nội dung), hoặc null. */
    setMask(source) {
      this.hasMask = !!source;
      if (source) this._upload(this.mask, source);
    }

    /** Hệ thống đã thu hồi bộ vẽ (iPhone làm vậy khi thiếu bộ nhớ hoặc để lâu). Khi đó mọi lệnh vẽ đều im lặng ra hình trống: phải dựng bộ mới trên canvas mới. */
    get lost() { return this.gl.isContextLost(); }
    _alive() { if (this.lost) throw new Error('bộ vẽ bị hệ thống thu hồi'); }

    _setOutput(w, h) {
      this._alive();
      if (this.outW === w && this.outH === h && this.canvas.width === w && this.canvas.height === h) return;
      this.canvas.width = w;
      this.canvas.height = h;
      const gl = this.gl;
      if (gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h) {
        throw new Error(`Trình duyệt không cấp được vùng vẽ ${w}x${h}.`);
      }
      this.outW = w;
      this.outH = h;
    }

    _use(prog, target) {
      const gl = this.gl;
      if (!prog.ok) this._check(prog);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fb : null);
      gl.viewport(0, 0, target ? target.w : this.outW, target ? target.h : this.outH);
      gl.useProgram(prog.p);
      this._cur = prog;
    }

    _loc(name) {
      const c = this._cur;
      if (!c.loc.has(name)) c.loc.set(name, this.gl.getUniformLocation(c.p, name));
      return c.loc.get(name);
    }

    _f(name, v) { this.gl.uniform1f(this._loc(name), v); }
    _i(name, v) { this.gl.uniform1i(this._loc(name), v); }
    _v(name, a) {
      const gl = this.gl, l = this._loc(name);
      if (a.length === 2) gl.uniform2fv(l, a); else if (a.length === 3) gl.uniform3fv(l, a); else gl.uniform4fv(l, a);
    }

    _tex(name, unit, tex) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(this._loc(name), unit);
    }

    /** Bật: dựng các tầng thu nhỏ để đọc ảnh lớn không bị sót. Tắt: trả về cách đọc thường. */
    _mipmap(tex, on) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (on) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, on ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    }

    _draw() { this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4); }

    /** Làm mờ Gauss nhiều vòng: srcTex -> tmp -> dst, kết quả nằm ở dst. dst được phép chính là nơi chứa srcTex. */
    _blurChain(srcTex, tmp, dst, step, iters) {
      let input = srcTex;
      step *= Math.max(tmp.w, tmp.h) <= this.glowSize ? this.glowSize / GLOW_SIZE : 1; // bộ vẽ khung ngắm dùng ảnh quầng nhỏ hơn: giữ độ lan như bản lưu
      for (let i = 0; i < iters; i++) {
        const m = step * Math.pow(2, i);
        this._use(this.prog.blur, tmp);
        this._tex('uTex', 0, input);
        this._v('uDir', [m / tmp.w, 0]);
        this._draw();
        this._use(this.prog.blur, dst);
        this._tex('uTex', 0, tmp.tex);
        this._v('uDir', [0, m / tmp.h]);
        this._draw();
        input = dst.tex;
      }
    }

    /** Vẽ recipe lên ảnh hiện tại.
        opts.original: vẽ ảnh chưa chỉnh · opts.noFrame: bỏ khung ·
        opts.stamp: dấu ngày do FL.stamp.make dựng ·
        opts.lens: {amt, mode: 'brush'|'center', size, invert, show} làm mờ vùng; show: tô đỏ vùng chọn thay vì làm mờ. */
    render(recipe, opts) {
      if (!this.width) return;
      const r = FL.effective(recipe);
      const o = opts || {};
      const original = !!o.original;
      const P = this.prog;
      const W = this.width, H = this.height;

      const frame = o.noFrame ? null : FL.geo.frameLayout(W, H, r.frameAspect, r.framePad, this.maxSize);
      this._setOutput(frame ? frame.fw : W, frame ? frame.fh : H);

      // 1. Màu
      this._use(P.color, this.fbA);
      this._tex('uSrc', 0, this.src);
      this._v('uSrcRect', this.srcRect);
      this._f('uStrength', original ? 0 : 1);
      this._f('uExposure', r.exposure / 100);
      this._f('uContrast', r.contrast / 100);
      this._f('uHighlights', r.highlights / 100);
      this._f('uShadows', r.shadows / 100);
      this._f('uFade', r.fade / 100);
      this._f('uTemp', r.temp / 100);
      this._f('uTint', r.tint / 100);
      this._f('uSat', r.saturation / 100);
      this._f('uVib', r.vibrance / 100);
      this._f('uDensity', r.density / 100);
      this._f('uBurn', r.burn / 100);
      this.gl.uniformMatrix3fv(this._loc('uMix'), true, r.mix || [1, 0, 0, 0, 1, 0, 0, 0, 1]);
      const hsl = new Float32Array(24);
      let hslOn = 0;
      FL.HSL_BANDS.forEach((b, i) => {
        const a = r.hsl[b.key];
        for (let j = 0; j < 3; j++) { hsl[i * 3 + j] = a[j] / 100; if (a[j] !== 0) hslOn = 1; }
      });
      this.gl.uniform3fv(this._loc('uHsl'), hsl);
      this._f('uHslOn', hslOn);
      // tổng có trọng số của sắc filter và sắc chỉnh tay
      const tone = (list) => list.reduce((sum, [hue, amt]) => hueToRgb(hue).map((v, i) => sum[i] + v * amt / 100), [0, 0, 0]);
      this._v('uSplitS', tone(r.splitShadow));
      this._v('uSplitH', tone(r.splitHigh));
      this._f('uSplitSAmt', 1);
      this._f('uSplitHAmt', 1);
      this._grade(r);
      const lamps = original ? [] : FL.lamps(r);
      this._i('uLamps', lamps.length);
      if (lamps.length) {
        const long = Math.max(W, H), sat = r.lightSat / 100;
        // đèn màu đậm vốn tối: bù một phần độ sáng rồi mới pha theo độ đậm màu
        const lit = ({ rgb }) => { const l = Math.max(0.45, rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114); return rgb.map((v) => 1 + (v / l - 1) * sat); };
        this.gl.uniform2fv(this._loc('uLampPos'), lamps.flatMap((l) => [l.x, 1 - l.y]));
        this.gl.uniform3fv(this._loc('uLampRgb'), lamps.flatMap(lit));
        this._v('uLampAspect', [W / long, H / long]);
        this._f('uLampAmt', r.lightAmt / 100);
        this._f('uLampSize', r.lightSize / 100);
        this._f('uLampSoft', r.lightSoft / 100);
        this._f('uLampDark', r.lightDark / 100);
      }
      this._draw();

      // Khử mù, rõ nét, sắc nét
      if (!original && (r.clarity || r.dehaze || r.sharp)) {
        if (r.clarity || r.dehaze) {
          this._mipmap(this.fbA.tex, true);
          this._blurChain(this.fbA.tex, this.fbH, this.fbG, 1, 3);
          this._mipmap(this.fbA.tex, false);
        }
        this._resize(this.fbI, W, H);
        this._use(P.detail, this.fbI);
        this._tex('uTex', 0, this.fbA.tex);
        this._tex('uBase', 1, this.fbG.tex);
        this._v('uRes', [W, H]);
        this._f('uClarity', r.clarity / 100);
        this._f('uDehaze', r.dehaze / 100);
        this._f('uSharp', r.sharp / 100);
        this._draw();
        [this.fbA, this.fbI] = [this.fbI, this.fbA];
      }

      // Nét mờ khi chụp
      if (!original && r.blurType !== 'none' && r.blurAmt > 0) {
        this._mipmap(this.fbA.tex, true);
        this._resize(this.fbI, W, H);
        this._use(P.motion, this.fbI);
        this._tex('uTex', 0, this.fbA.tex);
        this._v('uRes', [W, H]);
        this._v('uCenter', [r.blurX / 100, 1 - r.blurY / 100]);
        this._i('uType', FL.ENUMS.blurType.indexOf(r.blurType));
        this._f('uAmt', r.blurAmt / 100);
        this._f('uAngle', r.blurAngle * Math.PI / 180);
        this._f('uTrail', r.blurTrail / 100);
        this._f('uKeep', r.blurKeep / 100);
        this._draw();
        this._mipmap(this.fbA.tex, false);
        [this.fbA, this.fbI] = [this.fbI, this.fbA];
      }

      // 2. Làm mờ vùng (chỉ khi có vùng để mờ)
      const L = o.lens || {};
      const lensMode = L.mode === 'center' ? 1 : 0;
      const showSel = !original && !!L.show && lensMode === 0 && this.hasMask;
      const lensOn = !original && !showSel && L.amt > 0 && (lensMode === 1 || this.hasMask);
      const lensUniforms = () => {
        this._i('uLensMode', lensMode);
        this._f('uLensSize', (L.size || 0) / 100);
        this._f('uLensInvert', L.invert && !showSel ? 1 : 0);
      };
      if (lensOn) {
        this._use(P.lens, this.fbE);
        this._tex('uTex', 0, this.fbA.tex);
        this._tex('uMask', 3, this.mask);
        lensUniforms();
        this._draw();
        this._blurChain(this.fbE.tex, this.fbD, this.fbE, 0.4 + 2.4 * (L.amt / 100), 3);
      }

      // 3. Quầng sáng và ống kính mềm. Thu nhỏ qua mipmap để đèn nhỏ không bị sót và bản xuất giống bản xem.
      const hal = original ? 0 : r.halAmt / 100, soft = original ? 0 : r.soft / 100, bloom = original ? 0 : r.burn / 100;
      if (hal > 0 || soft > 0 || bloom > 0) this._mipmap(this.fbA.tex, true);
      if (soft > 0 || bloom > 0) this._blurChain(this.fbA.tex, this.fbH, this.fbG, 0.55, 2);
      if (hal > 0) {
        this._use(P.bright, this.fbB);
        this._tex('uTex', 0, this.fbA.tex);
        this._f('uThreshold', r.halThreshold / 100);
        this._draw();
        this._blurChain(this.fbB.tex, this.fbC, this.fbB, 0.5 + 3 * (r.halSpread / 100), 2);
      }
      if (hal > 0 || soft > 0 || bloom > 0) this._mipmap(this.fbA.tex, false);

      // 4. Hiệu ứng: ra canvas, hoặc ra fbF nếu còn phải đặt vào khung
      if (frame) this._resize(this.fbF, W, H);
      const st = original ? null : o.stamp;
      if (st && this.stampFrom !== st.canvas) { this._upload(this.stamp, st.canvas); this.stampFrom = st.canvas; }
      this._use(P.final, frame ? this.fbF : null);
      this._tex('uTex', 0, this.fbA.tex);
      this._tex('uBlur', 1, this.fbB.tex);
      this._tex('uLens', 2, this.fbE.tex);
      this._tex('uMask', 3, this.mask);
      this._v('uRes', [W, H]);
      this._f('uOriginal', original ? 1 : 0);
      this._f('uLensAmt', lensOn ? 1 : 0);
      lensUniforms();
      this._f('uMaskShow', showSel ? 1 : 0);
      this._f('uHalAmt', hal);
      this._f('uVignette', r.vignette / 100);
      this._f('uGrainAmt', r.grainAmt / 100);
      this._f('uGrainSize', r.grainSize / 100);
      this._f('uGrainRough', r.grainRough / 100);
      this._i('uTexType', FL.ENUMS.texType.indexOf(r.texType));
      this._i('uTexBlend', FL.ENUMS.texBlend.indexOf(r.texBlend));
      this._f('uTexAmt', r.texAmt / 100);
      this._f('uTexScale', r.texScale / 100);
      this._f('uDust', r.dust / 100);
      this._f('uLofi', original ? 0 : r.lofi / 100);
      this._tex('uSoftTex', 4, this.fbG.tex);
      this._tex('uStamp', 5, this.stamp);
      this._f('uSoft', soft);
      this._f('uBloom', bloom);
      this._f('uAberr', original ? 0 : r.aberr / 100);
      this._f('uFlash', r.flash / 100);
      this._f('uLeak', r.leak / 100);
      this._f('uGrainColor', r.saturation <= -99 ? 0 : 1);
      this._v('uSeed', [r.seed * 7 % 499, r.seed * 13 % 487]);
      this._v('uStampRect', st ? st.rect : [0, 0, 0, 0]);
      this._v('uStampColor', st ? hexToRgb(st.color) : [0, 0, 0]);
      this._draw();

      // 5. Đặt vào khung
      if (frame) {
        const mode = FL.ENUMS.frameFill.indexOf(r.frameFill);
        if (mode > 0) this._blurChain(this.fbF.tex, this.fbC, this.fbB, 2.5, 3);
        this._use(P.compose, null);
        this._tex('uTex', 0, this.fbF.tex);
        this._tex('uBlur', 1, this.fbB.tex);
        const rc = frame.rect;
        this._v('uRect', [rc.x / frame.fw, rc.y / frame.fh, rc.w / frame.fw, rc.h / frame.fh]);
        const fa = frame.fw / frame.fh, ca = W / H;
        this._v('uCover', fa > ca ? [1, ca / fa] : [fa / ca, 1]);
        this._v('uColor', hexToRgb(r.frameColor));
        this._i('uMode', mode);
        this._draw();
      }
    }

    /** Lấy ảnh vừa vẽ. Gọi ngay sau render(). */
    toBlob(type, quality) {
      return new Promise((resolve, reject) => {
        this._alive(); // đừng lưu hình trống
        this.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Không tạo được file ảnh.'))), type, quality);
      });
    }
  }

  FL.Engine = Engine;
})(typeof window !== 'undefined' ? window : globalThis);
