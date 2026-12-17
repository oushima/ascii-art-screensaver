// WebGL2 draws the glyph atlas over the wash, then combines two blurred layers and vertical light streaks.
import type { PaintStyle } from '../../scenes/scene.js';

const VERT = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

// Pass 1: letters. Pixel -> cell -> glyph + colour -> atlas coverage.
const GLYPH_FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D uGlyph, uInk, uAtlas, uWash;
uniform float uWashGain;
uniform vec2 uCell;      // cell size in device px
uniform vec2 uPhase;     // device px of the window origin inside the first cell
uniform vec2 uSize;      // canvas size in px
uniform vec2 uGrid;      // slice cols, rows
uniform vec2 uTile;      // atlas tile layout: 16 x 6
uniform float uFade;
void main(){
  vec2 px = vec2(uv.x, 1.0 - uv.y) * uSize + uPhase;
  vec2 cell = floor(px / uCell);
  if (cell.x < 0.0 || cell.y < 0.0 || cell.x >= uGrid.x || cell.y >= uGrid.y) { o = vec4(0.0); return; }
  vec2 cuv = (cell + 0.5) / uGrid;
  // Soft background light: bilinear between cell centres, so gradients stay smooth.
  vec3 wash = texture(uWash, (px / uCell) / uGrid).rgb * uWashGain;
  float g = floor(texture(uGlyph, cuv).r * 255.0 + 0.5);
  if (g < 0.5) { o = vec4(wash * uFade, 1.0); return; }
  vec3 ink = texture(uInk, cuv).rgb;
  vec2 f = fract(px / uCell);
  vec2 t = vec2(mod(g, uTile.x), floor(g / uTile.x));
  float cov = texture(uAtlas, (t + f) / uTile).r;
  o = vec4((ink * cov + wash) * uFade, 1.0);
}`;

const COPY_FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o; uniform sampler2D uTex;
void main(){ o = texture(uTex, uv); }`;

// Separable gaussian (dir = (1,0) or (0,1) in texel units), radius taps derived from sigma.
const BLUR_FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D uTex; uniform vec2 uStep; uniform float uSigma;
void main(){
  int n = int(ceil(uSigma * 3.0));
  vec3 acc = vec3(0.0); float wsum = 0.0;
  for (int i = -24; i <= 24; i++) {
    if (i < -n || i > n) continue;
    float w = exp(-0.5 * float(i * i) / (uSigma * uSigma));
    acc += texture(uTex, uv + uStep * float(i)).rgb * w; wsum += w;
  }
  o = vec4(acc / wsum, 1.0);
}`;

// Vertical box blur: the faint light streaks.
const RAYS_FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D uTex; uniform vec2 uStep; uniform float uLen;
void main(){
  int n = int(min(uLen, 40.0));
  vec3 acc = vec3(0.0);
  for (int i = -40; i <= 40; i++) { if (i < -n || i > n) continue; acc += texture(uTex, uv + uStep * float(i)).rgb; }
  o = vec4(acc / float(2 * n + 1), 1.0);
}`;

const FINAL_FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D uSharp, uNear, uFar, uRays;
uniform vec3 uGain; uniform vec3 uBg; uniform vec2 uShift; uniform vec2 uOut; uniform vec2 uPad; uniform vec2 uBig;
void main(){
  // The picture was painted on a canvas padded by uPad on every side, so shifts and blurs have real content
  // to read at the window edge instead of a clamped or empty border.
  vec2 pt = vec2(uv.x * uOut.x + uPad.x, (1.0 - uv.y) * uOut.y + uPad.y) - vec2(uShift.x, uShift.y);
  vec2 u = vec2(pt.x / uBig.x, 1.0 - pt.y / uBig.y);
  vec3 c = vec3(0.0);
  if (u.x >= 0.0 && u.x <= 1.0 && u.y >= 0.0 && u.y <= 1.0)
    c = texture(uSharp, u).rgb + uGain.x * texture(uNear, u).rgb + uGain.y * texture(uFar, u).rgb + uGain.z * texture(uRays, u).rgb;
  o = vec4(max(c, uBg), 1.0);
}`;

interface Target { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }

export class GridPainter {
  private gl: WebGL2RenderingContext;
  private progs: Record<string, { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }> = {};
  private glyphTex!: WebGLTexture;
  private inkTex!: WebGLTexture;
  private washTex!: WebGLTexture;
  private hasWash = false;
  private atlas!: WebGLTexture;
  private tw = 0;
  private th = 0;
  private targets: Record<string, Target> = {};
  private gridW = 0;
  private gridH = 0;
  private emptyWash = new Uint8Array(3);
  private size: [number, number] = [0, 0];

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power', preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.gl = gl;
    const quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    for (const [name, fs] of Object.entries({ glyph: GLYPH_FS, copy: COPY_FS, blur: BLUR_FS, rays: RAYS_FS, final: FINAL_FS })) this.progs[name] = this.program(fs);
    this.glyphTex = this.texture();
    this.inkTex = this.texture();
    this.washTex = this.texture();
    gl.bindTexture(gl.TEXTURE_2D, this.washTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, this.emptyWash);
  }

  private program(fs: string) {
    const gl = this.gl;
    const mk = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, mk(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'p');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    const u: Record<string, WebGLUniformLocation | null> = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i)!; u[info.name] = gl.getUniformLocation(p, info.name); }
    return { p, u };
  }

  private texture(): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  private target(name: string, w: number, h: number): Target {
    const gl = this.gl;
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    const old = this.targets[name];
    if (old && old.w === w && old.h === h) return old;
    if (old) { gl.deleteTexture(old.tex); gl.deleteFramebuffer(old.fbo); }
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return (this.targets[name] = { tex, fbo, w, h });
  }

  /** Build the glyph atlas for a given cell size in device px. */
  buildAtlas(cellW: number, cellH: number, families: string[]) {
    const gl = this.gl;
    const tw = Math.max(6, Math.ceil(cellW)), th = Math.max(8, Math.ceil(cellH));
    this.tw = tw; this.th = th;
    const cv = document.createElement('canvas');
    cv.width = tw * 16; cv.height = th * 6;
    const g = cv.getContext('2d')!;
    const stack = [...families.filter(Boolean).map((f) => `"${f}"`), 'Menlo', '"SF Mono"', 'Consolas', '"DejaVu Sans Mono"', '"Liberation Mono"', '"Courier New"', 'monospace'].join(',');
    // Fit the font: advance width equals the tile width, height must fit.
    let size = th * 0.8;
    g.font = `${size}px ${stack}`;
    const adv = g.measureText('M').width || size * 0.6;
    size = Math.min(size * (cellW / adv), th * 0.92);
    g.font = `${size}px ${stack}`;
    g.fillStyle = '#fff';
    g.textBaseline = 'alphabetic';
    g.textAlign = 'center';
    for (let i = 0; i < 95; i++) {
      const ch = String.fromCharCode(32 + i);
      const x = (i % 16) * tw + tw / 2, y = Math.floor(i / 16) * th;
      g.save();
      g.beginPath(); g.rect((i % 16) * tw, y, tw, th); g.clip();
      g.fillText(ch, x, y + th * 0.78);
      g.restore();
    }
    const px = g.getImageData(0, 0, cv.width, cv.height).data;
    const r8 = new Uint8Array(cv.width * cv.height);
    for (let i = 0; i < r8.length; i++) r8[i] = px[i * 4 + 3];
    this.atlas = this.atlas ?? this.texture();
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, cv.width, cv.height, 0, gl.RED, gl.UNSIGNED_BYTE, r8);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }

  private draw(name: string, bind: (u: Record<string, WebGLUniformLocation | null>) => void, target: Target | null, w: number, h: number) {
    const gl = this.gl;
    const pr = this.progs[name];
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(pr.p);
    bind(pr.u);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private bindTex(unit: number, tex: WebGLTexture, loc: WebGLUniformLocation | null) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(loc, unit);
  }

  /** Upload a new grid slice. */
  setGrid(cols: number, rows: number, glyph: Uint8Array, ink: Uint8Array, wash?: Uint8Array) {
    const gl = this.gl;
    // KEEP: update same-sized texture storage in place. The 24 fixed-time Electron captures
    // had identical pixels after removing texture redefinitions from steady-state uploads.
    const resized = cols !== this.gridW || rows !== this.gridH;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.bindTexture(gl.TEXTURE_2D, this.glyphTex);
    if (resized) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, cols, rows, 0, gl.RED, gl.UNSIGNED_BYTE, glyph);
    else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RED, gl.UNSIGNED_BYTE, glyph);
    gl.bindTexture(gl.TEXTURE_2D, this.inkTex);
    if (resized) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, cols, rows, 0, gl.RGB, gl.UNSIGNED_BYTE, ink);
    else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RGB, gl.UNSIGNED_BYTE, ink);
    if (wash) {
      gl.bindTexture(gl.TEXTURE_2D, this.washTex);
      if (resized || !this.hasWash) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, cols, rows, 0, gl.RGB, gl.UNSIGNED_BYTE, wash);
      else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RGB, gl.UNSIGNED_BYTE, wash);
    } else if (this.hasWash) {
      gl.bindTexture(gl.TEXTURE_2D, this.washTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, this.emptyWash);
    }
    this.hasWash = !!wash;
    this.gridW = cols; this.gridH = rows;
  }

  /**
   * Paint. cell/phase in device px; glow in 0..2 (settings); bg 0..1 rgb; shift in device px.
   */
  paint(o: { w: number; h: number; cellW: number; cellH: number; phaseX: number; phaseY: number; fade: number; style: PaintStyle; glow: number; washGain?: number; padX?: number; padY?: number; bg: [number, number, number]; shiftX: number; shiftY: number }) {
    const gl = this.gl;
    const { w, h } = o;
    if (this.size[0] !== w || this.size[1] !== h) { this.canvas.width = w; this.canvas.height = h; this.size = [w, h]; }
    const padX = Math.round(o.padX ?? 0), padY = Math.round(o.padY ?? 0);
    const W2 = w + 2 * padX, H2 = h + 2 * padY;
    const sharp = this.target('sharp', W2, H2);
    const q = this.target('q', W2 / 4, H2 / 4);
    const qa = this.target('qa', W2 / 4, H2 / 4);
    const s = this.target('s', W2 / 16, H2 / 16);
    const sa = this.target('sa', W2 / 16, H2 / 16);
    const rays = this.target('rays', W2 / 16, H2 / 16);
    this.draw('glyph', (u) => {
      this.bindTex(0, this.glyphTex, u.uGlyph); this.bindTex(1, this.inkTex, u.uInk); this.bindTex(2, this.atlas, u.uAtlas); this.bindTex(3, this.washTex, u.uWash); gl.uniform1f(u.uWashGain, o.washGain ?? 1);
      gl.uniform2f(u.uCell, o.cellW, o.cellH); gl.uniform2f(u.uPhase, o.phaseX - padX, o.phaseY - padY); gl.uniform2f(u.uSize, W2, H2);
      gl.uniform2f(u.uGrid, this.gridW, this.gridH); gl.uniform2f(u.uTile, 16, 6); gl.uniform1f(u.uFade, o.fade);
    }, sharp, W2, H2);
    const copy = (src: Target, dst: Target) => this.draw('copy', (u) => this.bindTex(0, src.tex, u.uTex), dst, dst.w, dst.h);
    const blur = (src: Target, tmp: Target, dst: Target, sigma: number) => {
      this.draw('blur', (u) => { this.bindTex(0, src.tex, u.uTex); gl.uniform2f(u.uStep, 1 / src.w, 0); gl.uniform1f(u.uSigma, sigma); }, tmp, tmp.w, tmp.h);
      this.draw('blur', (u) => { this.bindTex(0, tmp.tex, u.uTex); gl.uniform2f(u.uStep, 0, 1 / tmp.h); gl.uniform1f(u.uSigma, sigma); }, dst, dst.w, dst.h);
    };
    // Tight glow at 1/4 resolution, wide glow and streaks at 1/16.
    copy(sharp, q);
    const near = this.target('near', W2 / 4, H2 / 4);
    blur(q, qa, near, Math.min(8, Math.max(0.6, (o.style.nearRadius * o.cellW) / 4)));
    copy(q, s);
    const far = this.target('far', W2 / 16, H2 / 16);
    blur(s, sa, far, Math.min(8, Math.max(0.6, (o.style.farRadius * o.cellW) / 16)));
    this.draw('rays', (u) => { this.bindTex(0, s.tex, u.uTex); gl.uniform2f(u.uStep, 0, 1 / s.h); gl.uniform1f(u.uLen, (o.style.rayLength * o.cellH) / 16); }, rays, rays.w, rays.h);
    this.draw('final', (u) => {
      this.bindTex(0, sharp.tex, u.uSharp); this.bindTex(1, near.tex, u.uNear); this.bindTex(2, far.tex, u.uFar); this.bindTex(3, rays.tex, u.uRays);
      gl.uniform3f(u.uGain, o.style.near * o.glow, o.style.far * o.glow, o.style.rays * o.glow);
      gl.uniform3f(u.uBg, o.bg[0], o.bg[1], o.bg[2]); gl.uniform2f(u.uShift, o.shiftX, o.shiftY); gl.uniform2f(u.uOut, w, h); gl.uniform2f(u.uPad, padX, padY); gl.uniform2f(u.uBig, W2, H2);
    }, null, w, h);
  }
}
