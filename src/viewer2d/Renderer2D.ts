import type { CadScene, CadImage } from '../engine/cad/types';
import type { Camera2D } from './Camera';

/* Lines: one instanced quad per segment, antialiased in the fragment shader.
   Per segment: end points, colour, style (lineweight in 1/100 mm, linetype) and
   dash phase (distance along the chain in pattern units, 1 / linetype scale). */
const LINE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQuad;
layout(location=1) in vec4 aSeg;
layout(location=2) in vec3 aCol;
layout(location=3) in vec4 aStyle;
layout(location=4) in vec2 aDash;
uniform vec2 uCenter;
uniform float uScale;
uniform vec2 uHalf;
uniform float uBase;
uniform float uLwOn;
uniform float uLwScale;
uniform float uDpr;
uniform float uLight;
uniform int uColorMode;
uniform vec3 uTint;
uniform float uUseTint;
uniform float uLtScale;
out vec3 vCol;
out float vSide;
out float vW;
out float vU;
out float vPxPerU;
out float vDpr;
flat out int vLt;
vec3 themed(vec3 c){
  if (uUseTint > 0.5) return uTint;
  float l = dot(c, vec3(0.2126,0.7152,0.0722));
  if (uColorMode == 2) return uLight > 0.5 ? vec3(0.08) : vec3(0.9);
  if (uColorMode == 3) { float g = uLight > 0.5 ? min(l, 0.55) : max(l, 0.45); return vec3(g); }
  if (uLight > 0.5) {
    if (l > 0.82) return vec3(0.1, 0.1, 0.11);
    if (l > 0.6) return c * 0.62;
  }
  return c;
}
void main(){
  vec2 a = (aSeg.xy - uCenter) * uScale;
  vec2 b = (aSeg.zw - uCenter) * uScale;
  vec2 d = b - a;
  float len = length(d);
  vec2 dir = len > 1e-6 ? d / len : vec2(1.0, 0.0);
  vec2 n = vec2(-dir.y, dir.x);
  // widths are worked out in device pixels, like a CAD screen: thin lines stay one or two pixels
  float lwmm = aStyle.x / 100.0;
  float dev = max(1.0, uBase);
  if (uLwOn > 0.5) dev = min(16.0, max(dev, lwmm * 3.78 * uLwScale * clamp(uDpr, 1.0, 1.6)));
  float px = dev / uDpr;
  float hw = px * 0.5;
  float w = hw + 1.0 / uDpr;
  float t = aQuad.x;
  vec2 p = mix(a, b, t) + dir * (t * 2.0 - 1.0) * w * 0.5 + n * aQuad.y * w;
  gl_Position = vec4(p / uHalf, 0.0, 1.0);
  vCol = themed(aCol);
  vSide = aQuad.y * w;
  vW = hw;
  vLt = int(aStyle.y + 0.5);
  vDpr = uDpr;
  float inv = aDash.y > 0.0 ? aDash.y : 1.0;
  vU = (aDash.x + t * (len / uScale) * inv) / uLtScale;
  vPxPerU = uScale * uLtScale / inv;
}`;

const LINE_FS = `#version 300 es
precision highp float;
in vec3 vCol;
in float vSide;
in float vW;
in float vU;
in float vPxPerU;
in float vDpr;
flat in int vLt;
uniform float uAlpha;
uniform float uLtOn;
uniform vec4 uPat[64];
out vec4 o;
float el(int base, int k){
  int j = k + 2;
  vec4 v = uPat[base + j / 4];
  int c = j - (j / 4) * 4;
  return c == 0 ? v.x : c == 1 ? v.y : c == 2 ? v.z : v.w;
}
void main(){
  float d = abs(vSide);
  float a = clamp((vW - d) * vDpr + 0.5, 0.0, 1.0);
  if (uLtOn > 0.5 && vLt > 0 && vLt < 16) {
    int base = vLt * 4;
    float P = uPat[base].x;
    int n = int(uPat[base].y + 0.5);
    if (P > 0.0 && P * vPxPerU >= 4.0) {
      float m = mod(vU, P);
      float pos = 0.0;
      bool on = false;
      float dotR = max(vW, 1.2 / vDpr) / vPxPerU;
      for (int k = 0; k < 12; k++) {
        if (k >= n) break;
        float e = el(base, k);
        if (e > 0.0) { if (m >= pos && m <= pos + e) on = true; pos += e; }
        else if (e == 0.0) { if (abs(m - pos) <= dotR || abs(m - pos - P) <= dotR) on = true; }
        else pos -= e;
      }
      if (!on) discard;
    }
  }
  o = vec4(vCol, a * uAlpha);
}`;

const TRI_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec3 aCol;
uniform vec2 uCenter;
uniform float uScale;
uniform vec2 uHalf;
uniform float uLight;
uniform int uColorMode;
uniform float uUseTint;
uniform vec3 uTint;
out vec3 vCol;
void main(){
  vec2 p = (aPos - uCenter) * uScale;
  gl_Position = vec4(p / uHalf, 0.0, 1.0);
  float l = dot(aCol, vec3(0.2126,0.7152,0.0722));
  vec3 c = aCol;
  if (uUseTint > 0.5) c = uTint;
  else if (uColorMode == 2) c = uLight > 0.5 ? vec3(0.08) : vec3(0.9);
  else if (uColorMode == 3) { float g = uLight > 0.5 ? min(l, 0.55) : max(l, 0.45); c = vec3(g); }
  else if (uLight > 0.5 && l > 0.82) c = vec3(0.1, 0.1, 0.11);
  else if (uLight > 0.5 && l > 0.6) c = c * 0.62;
  vCol = c;
}`;

const TRI_FS = `#version 300 es
precision highp float;
in vec3 vCol;
uniform float uAlpha;
out vec4 o;
void main(){ o = vec4(vCol, uAlpha); }`;

const IMG_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aQuad;
uniform vec2 uCenter;
uniform float uScale;
uniform vec2 uHalf;
uniform vec2 uOrigin;
uniform vec2 uU;
uniform vec2 uV;
out vec2 vT;
void main(){
  vec2 w = uOrigin + aQuad.x * uU + aQuad.y * uV;
  vec2 p = (w - uCenter) * uScale;
  gl_Position = vec4(p / uHalf, 0.0, 1.0);
  vT = vec2(aQuad.x, 1.0 - aQuad.y);
}`;
const IMG_FS = `#version 300 es
precision highp float;
in vec2 vT;
uniform sampler2D uTex;
uniform float uAlpha;
out vec4 o;
void main(){ vec4 c = texture(uTex, vT); o = vec4(c.rgb, c.a * uAlpha); }`;

function compile(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const mk = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  const u: Record<string, WebGLUniformLocation | null> = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i)!;
    u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

export type ColorModeCode = 0 | 1 | 2 | 3; // drawn, layer, mono, gray

export interface RenderStyle {
  light: boolean;
  colorMode: ColorModeCode;
  lineWidth: number; // css px
  background: [number, number, number];
  lwOn: boolean;
  lwScale: number;
  ltOn: boolean;
  ltScale: number;
  fills: boolean;
  fillAlpha: number;
}

export interface Clip { x: number; y: number; w: number; h: number } // css px, top-left origin

/** GPU copy of one scene (the model, a layout's paper space or an attached reference). */
export class SceneGpu {
  seg: WebGLBuffer; col: WebGLBuffer; layerCol: WebGLBuffer | null = null; style: WebGLBuffer | null = null; dash: WebGLBuffer | null = null;
  tri: WebGLBuffer; triCol: WebGLBuffer; triLayerCol: WebGLBuffer | null = null;
  layerColBg = '';
  patterns: Float32Array | null = null;
  constructor(private gl: WebGL2RenderingContext, public scene: CadScene) {
    const mk = (data: ArrayBufferView) => { const b = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
    this.seg = mk(scene.segs.length ? scene.segs : new Float32Array(4));
    this.col = mk(scene.segColors.length ? scene.segColors : new Uint8Array(6));
    this.tri = mk(scene.triPos.length ? scene.triPos : new Float32Array(2));
    this.triCol = mk(scene.triColors.length ? scene.triColors : new Uint8Array(4));
  }
  setStyles(style: Uint8Array, dash: Float32Array, linetypes: { pattern: number[] }[]) {
    const gl = this.gl;
    if (this.style) gl.deleteBuffer(this.style);
    if (this.dash) gl.deleteBuffer(this.dash);
    this.style = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.style); gl.bufferData(gl.ARRAY_BUFFER, style.length ? style : new Uint8Array(4), gl.STATIC_DRAW);
    this.dash = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.dash); gl.bufferData(gl.ARRAY_BUFFER, dash.length ? dash : new Float32Array(2), gl.STATIC_DRAW);
    const pat = new Float32Array(64 * 4);
    linetypes.slice(0, 16).forEach((lt, i) => {
      const p = lt.pattern.slice(0, 12);
      const base = i * 16;
      pat[base] = p.reduce((a, v) => a + Math.abs(v), 0);
      pat[base + 1] = p.length;
      p.forEach((v, k) => { pat[base + 2 + k] = v; });
    });
    this.patterns = pat;
  }
  /** colour buffers where every segment/triangle takes its layer colour */
  ensureLayerColors(bg: [number, number, number]) {
    const key = bg.join(',');
    if (this.layerCol && this.layerColBg === key) return;
    const gl = this.gl;
    const s = this.scene;
    const dark = 0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2] < 128;
    const fix = (c: [number, number, number]): [number, number, number] => {
      const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      if (dark && l < 45) return [200, 204, 210];
      if (!dark && l > 215) return [20, 20, 22];
      return c;
    };
    const sc = new Uint8Array(Math.max(6, s.segColors.length));
    const tc = new Uint8Array(Math.max(4, s.triColors.length));
    s.layers.forEach((L) => {
      const c = fix(L.color);
      for (let i = L.segStart; i < L.segStart + L.segCount; i++) { sc[i * 6] = sc[i * 6 + 3] = c[0]; sc[i * 6 + 1] = sc[i * 6 + 4] = c[1]; sc[i * 6 + 2] = sc[i * 6 + 5] = c[2]; }
      for (let i = L.triStart; i < L.triStart + L.triCount; i++) { tc[i * 3] = c[0]; tc[i * 3 + 1] = c[1]; tc[i * 3 + 2] = c[2]; }
    });
    if (this.layerCol) gl.deleteBuffer(this.layerCol);
    if (this.triLayerCol) gl.deleteBuffer(this.triLayerCol);
    this.layerCol = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.layerCol); gl.bufferData(gl.ARRAY_BUFFER, sc, gl.STATIC_DRAW);
    this.triLayerCol = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.triLayerCol); gl.bufferData(gl.ARRAY_BUFFER, tc, gl.STATIC_DRAW);
    this.layerColBg = key;
  }
  dispose() {
    const gl = this.gl;
    for (const b of [this.seg, this.col, this.layerCol, this.style, this.dash, this.tri, this.triCol, this.triLayerCol]) if (b) gl.deleteBuffer(b);
  }
}

export class Renderer2D {
  gl: WebGL2RenderingContext;
  /** HATCH display off: pattern lines and solid hatch fills are left out */
  hideHatches = false;
  private line: { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
  private tri: { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
  private img: { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
  private quad: WebGLBuffer;
  private unitQuad: WebGLBuffer;
  private flatBuf: WebGLBuffer;
  private hiBuf: WebGLBuffer;
  private hiCount = 0;
  private vao: WebGLVertexArrayObject;
  main: SceneGpu | null = null;
  textures = new Map<string, { tex: WebGLTexture; w: number; h: number }>();
  dpr = 1;

  constructor(public canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, premultipliedAlpha: false });
    if (!gl) throw new Error('webgl2');
    this.gl = gl;
    this.line = compile(gl, LINE_VS, LINE_FS);
    this.tri = compile(gl, TRI_VS, TRI_FS);
    this.img = compile(gl, IMG_VS, IMG_FS);
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.unitQuad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.unitQuad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.flatBuf = gl.createBuffer()!;
    this.hiBuf = gl.createBuffer()!;
    this.vao = gl.createVertexArray()!;
  }

  setScene(scene: CadScene) {
    this.main?.dispose();
    this.main = new SceneGpu(this.gl, scene);
    this.hiCount = 0;
    return this.main;
  }
  makeGpu(scene: CadScene) { return new SceneGpu(this.gl, scene); }

  /** Segments to draw highlighted (selection), relative coords x1,y1,x2,y2. */
  setHighlight(segs: Float32Array | null) {
    const gl = this.gl;
    this.hiCount = segs ? segs.length / 4 : 0;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.hiBuf);
    gl.bufferData(gl.ARRAY_BUFFER, segs && segs.length ? segs : new Float32Array(4), gl.DYNAMIC_DRAW);
  }

  resize(w: number, h: number, dpr: number) {
    this.dpr = dpr;
    const W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(h * dpr));
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
  }

  clear(bg: [number, number, number]) {
    const gl = this.gl;
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(bg[0] / 255, bg[1] / 255, bg[2] / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  private scissor(clip: Clip | null) {
    const gl = this.gl;
    if (!clip) { gl.disable(gl.SCISSOR_TEST); return; }
    const d = this.dpr;
    gl.enable(gl.SCISSOR_TEST);
    const x = Math.round(clip.x * d), y = Math.round(this.canvas.height - (clip.y + clip.h) * d);
    gl.scissor(x, y, Math.max(0, Math.round(clip.w * d)), Math.max(0, Math.round(clip.h * d)));
  }

  /** flat-coloured rectangles in world coords of the camera */
  rects(cam: Camera2D, rects: { x0: number; y0: number; x1: number; y1: number; rgb: [number, number, number]; outline?: boolean }[]) {
    const gl = this.gl;
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.tri.p);
    const u = this.tri.u;
    gl.uniform2f(u.uCenter, cam.cx, cam.cy);
    gl.uniform1f(u.uScale, cam.scale);
    gl.uniform2f(u.uHalf, cam.w / 2, cam.h / 2);
    gl.uniform1i(u.uColorMode, 0);
    gl.uniform1f(u.uLight, 0);
    gl.uniform1f(u.uUseTint, 1);
    gl.uniform1f(u.uAlpha, 1);
    gl.bindVertexArray(this.vao);
    gl.disableVertexAttribArray(1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.flatBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribDivisor(0, 0);
    for (const r of rects) {
      gl.uniform3f(u.uTint, r.rgb[0] / 255, r.rgb[1] / 255, r.rgb[2] / 255);
      let pts: number[];
      if (r.outline) {
        const px = 1 / cam.scale;
        const e = (a: number, b: number, c: number, d: number) => [a, b, c, b, a, d, c, b, c, d, a, d];
        pts = [...e(r.x0, r.y0, r.x1, r.y0 + px), ...e(r.x0, r.y1 - px, r.x1, r.y1), ...e(r.x0, r.y0, r.x0 + px, r.y1), ...e(r.x1 - px, r.y0, r.x1, r.y1)];
      } else pts = [r.x0, r.y0, r.x1, r.y0, r.x0, r.y1, r.x1, r.y0, r.x1, r.y1, r.x0, r.y1];
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.DYNAMIC_DRAW);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
      gl.drawArrays(gl.TRIANGLES, 0, pts.length / 2);
    }
    gl.uniform1f(u.uUseTint, 0);
    gl.bindVertexArray(null);
  }

  /** upload a picture for an image reference */
  setTexture(key: string, source: TexImageSource & { width: number; height: number }) {
    const gl = this.gl;
    const old = this.textures.get(key);
    if (old) gl.deleteTexture(old.tex);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.textures.set(key, { tex, w: source.width, h: source.height });
  }

  private drawImages(cam: Camera2D, images: CadImage[], visible: boolean[]) {
    const gl = this.gl;
    const list = images.filter((im) => visible[im.layer] && this.textures.has(im.path));
    if (!list.length) return;
    gl.useProgram(this.img.p);
    const u = this.img.u;
    gl.uniform2f(u.uCenter, cam.cx, cam.cy);
    gl.uniform1f(u.uScale, cam.scale);
    gl.uniform2f(u.uHalf, cam.w / 2, cam.h / 2);
    gl.uniform1f(u.uAlpha, 1);
    gl.uniform1i(u.uTex, 0);
    gl.bindVertexArray(this.vao);
    gl.disableVertexAttribArray(1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.unitQuad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribDivisor(0, 0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    for (const im of list) {
      gl.bindTexture(gl.TEXTURE_2D, this.textures.get(im.path)!.tex);
      gl.uniform2f(u.uOrigin, im.x, im.y);
      gl.uniform2f(u.uU, im.ux, im.uy);
      gl.uniform2f(u.uV, im.vx, im.vy);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindVertexArray(null);
  }

  /** Draw one scene with a camera; clip limits it to a screen rectangle (paper viewports). */
  draw(g: SceneGpu, cam: Camera2D, style: RenderStyle, visible: boolean[], clip: Clip | null = null, images = true, opts: { alpha?: number; tint?: [number, number, number] } = {}) {
    const alpha = opts.alpha ?? 1;
    const tint = opts.tint;
    const gl = this.gl;
    const s = g.scene;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.scissor(clip);
    const half = [cam.w / 2, cam.h / 2];
    const byLayer = style.colorMode === 1;
    if (byLayer) g.ensureLayerColors(style.background);
    const mode = byLayer ? 0 : style.colorMode;

    if (images && s.images?.length) { this.drawImages(cam, s.images, visible); this.scissor(clip); }
    gl.bindVertexArray(this.vao);

    // fills
    if (style.fills && s.triPos.length) {
      gl.useProgram(this.tri.p);
      const u = this.tri.u;
      gl.uniform2f(u.uCenter, cam.cx, cam.cy);
      gl.uniform1f(u.uScale, cam.scale);
      gl.uniform2f(u.uHalf, half[0], half[1]);
      gl.uniform1f(u.uLight, style.light ? 1 : 0);
      gl.uniform1i(u.uColorMode, mode);
      gl.uniform1f(u.uUseTint, tint ? 1 : 0);
      if (tint) gl.uniform3f(u.uTint, tint[0] / 255, tint[1] / 255, tint[2] / 255);
      gl.uniform1f(u.uAlpha, style.fillAlpha * alpha * (tint ? 0.5 : 1));
      gl.bindBuffer(gl.ARRAY_BUFFER, g.tri);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribDivisor(0, 0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, byLayer ? g.triLayerCol! : g.triCol);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribDivisor(1, 0);
      gl.vertexAttribPointer(1, 3, gl.UNSIGNED_BYTE, true, 3, 0);
      for (let i = 0; i < s.layers.length; i++) {
        const L = s.layers[i];
        const n = L.triCount - (this.hideHatches ? L.hatchTris ?? 0 : 0);
        if (!visible[i] || n <= 0) continue;
        gl.drawArrays(gl.TRIANGLES, L.triStart, n);
      }
    }

    // lines
    gl.useProgram(this.line.p);
    const u = this.line.u;
    gl.uniform2f(u.uCenter, cam.cx, cam.cy);
    gl.uniform1f(u.uScale, cam.scale);
    gl.uniform2f(u.uHalf, half[0], half[1]);
    gl.uniform1f(u.uBase, Math.max(0.5, style.lineWidth));
    gl.uniform1f(u.uDpr, this.dpr);
    const hasStyle = !!(g.style && g.dash);
    gl.uniform1f(u.uLwOn, style.lwOn && hasStyle ? 1 : 0);
    gl.uniform1f(u.uLwScale, style.lwScale);
    gl.uniform1f(u.uLtOn, style.ltOn && hasStyle ? 1 : 0);
    gl.uniform1f(u.uLtScale, Math.max(0.01, style.ltScale));
    if (g.patterns) gl.uniform4fv(u.uPat, g.patterns);
    gl.uniform1f(u.uLight, style.light ? 1 : 0);
    gl.uniform1i(u.uColorMode, mode);
    gl.uniform1f(u.uUseTint, tint ? 1 : 0);
    if (tint) gl.uniform3f(u.uTint, tint[0] / 255, tint[1] / 255, tint[2] / 255);
    gl.uniform1f(u.uAlpha, alpha);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 0);
    for (const loc of [1, 2]) { gl.enableVertexAttribArray(loc); gl.vertexAttribDivisor(loc, 1); }
    if (hasStyle) { for (const loc of [3, 4]) { gl.enableVertexAttribArray(loc); gl.vertexAttribDivisor(loc, 1); } }
    else { gl.disableVertexAttribArray(3); gl.disableVertexAttribArray(4); gl.vertexAttrib4f(3, 25, 0, 0, 0); gl.vertexAttrib2f(4, 0, 1); }
    const colBuf = byLayer ? g.layerCol! : g.col;
    let runStart = -1, runEnd = -1;
    const flush = () => {
      if (runStart < 0 || runEnd <= runStart) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, g.seg);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, runStart * 16);
      gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
      gl.vertexAttribPointer(2, 3, gl.UNSIGNED_BYTE, true, 6, runStart * 6);
      if (hasStyle) {
        gl.bindBuffer(gl.ARRAY_BUFFER, g.style);
        gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, false, 4, runStart * 4);
        gl.bindBuffer(gl.ARRAY_BUFFER, g.dash);
        gl.vertexAttribPointer(4, 2, gl.FLOAT, false, 8, runStart * 8);
      }
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, runEnd - runStart);
      runStart = runEnd = -1;
    };
    for (let i = 0; i < s.layers.length; i++) {
      const L = s.layers[i];
      const n = L.segCount - (this.hideHatches ? L.hatchSegs ?? 0 : 0);
      if (n <= 0) continue;
      if (!visible[i]) { flush(); continue; }
      if (runStart >= 0 && runEnd === L.segStart) runEnd += n;
      else { flush(); runStart = L.segStart; runEnd = L.segStart + n; }
      if (n < L.segCount) flush();
    }
    flush();
    for (const loc of [1, 2, 3, 4]) { gl.vertexAttribDivisor(loc, 0); gl.disableVertexAttribArray(loc); }
    gl.uniform1f(u.uUseTint, 0);
    gl.bindVertexArray(null);
    gl.disable(gl.SCISSOR_TEST);
  }

  /** selection highlight on top of the main scene */
  drawHighlight(cam: Camera2D, style: RenderStyle, accent: [number, number, number]) {
    if (!this.hiCount) return;
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.line.p);
    const u = this.line.u;
    gl.uniform2f(u.uCenter, cam.cx, cam.cy);
    gl.uniform1f(u.uScale, cam.scale);
    gl.uniform2f(u.uHalf, cam.w / 2, cam.h / 2);
    gl.uniform1f(u.uBase, Math.max(3, style.lineWidth * 2.2) * Math.min(this.dpr, 2));
    gl.uniform1f(u.uDpr, this.dpr);
    gl.uniform1f(u.uLwOn, 0);
    gl.uniform1f(u.uLtOn, 0);
    gl.uniform1f(u.uLtScale, 1);
    gl.uniform1f(u.uUseTint, 1);
    gl.uniform3f(u.uTint, accent[0] / 255, accent[1] / 255, accent[2] / 255);
    gl.uniform1f(u.uAlpha, 0.9);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.hiBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribDivisor(1, 1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, 0);
    gl.disableVertexAttribArray(2); gl.vertexAttrib3f(2, 1, 1, 1);
    gl.disableVertexAttribArray(3); gl.vertexAttrib4f(3, 25, 0, 0, 0);
    gl.disableVertexAttribArray(4); gl.vertexAttrib2f(4, 0, 1);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.hiCount);
    gl.vertexAttribDivisor(1, 0);
    gl.disableVertexAttribArray(1);
    gl.bindVertexArray(null);
    gl.uniform1f(u.uUseTint, 0);
  }

  dispose(all = true) {
    this.main?.dispose();
    this.main = null;
    for (const t of this.textures.values()) this.gl.deleteTexture(t.tex);
    this.textures.clear();
    if (all) {
      const gl = this.gl;
      for (const b of [this.quad, this.unitQuad, this.flatBuf, this.hiBuf]) gl.deleteBuffer(b);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }
}
