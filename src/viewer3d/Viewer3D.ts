import * as THREE from 'three';
import { cutWallOpenings } from './wallOpenings';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { analyze, ROLES, type Role, type Motion } from './pieces';
import { classifyParts, furnitureMotions } from './partMaterials';
import { lookForName, lookKey, applyLook } from './surfaceLook';
import { pbrForName, type ElementFinish, type PartFinish } from './rvtFinish';

export type DisplayMode = 'shaded' | 'edges' | 'realistic' | 'wire' | 'xray';
export type BimColors = 'auto' | 'file' | 'clay';
export type BimBg = 'dark' | 'light' | 'sky';
export type ViewName = 'iso' | 'top' | 'bottom' | 'front' | 'right' | 'back' | 'left';

export interface Category { key: string; label: string; count: number; visible: boolean }
export interface PickResult3D { object: THREE.Object3D; point: THREE.Vector3; eid?: number; info: Record<string, string> }
/** the darkest that ambient occlusion may make any pixel */
const AO_FLOOR = 0.62;
/** one moving part: its own pivot, how far it is open, which way and from which edge */
interface OpPart { pivot: THREE.Object3D; child: THREE.Mesh; m: Motion; base: THREE.Vector3; flip: number; hinge: 0 | 1; t: number; target: number; from: number; start: number }
interface OpState { parts: OpPart[] }

export interface View3DOptions { bg: BimBg; colors: BimColors; mode: DisplayMode; grid: boolean; ao?: boolean }

const CATEGORY_AR: Record<string, string> = {
  IFCWALL: 'حوائط', IFCWALLSTANDARDCASE: 'حوائط', IFCSLAB: 'بلاطات', IFCROOF: 'أسقف', IFCDOOR: 'أبواب', IFCWINDOW: 'شبابيك',
  IFCCOLUMN: 'أعمدة', IFCBEAM: 'كمرات', IFCSTAIR: 'سلالم', IFCSTAIRFLIGHT: 'قلبات سلم', IFCRAILING: 'درابزين', IFCCOVERING: 'تكسيات وأسقف معلقة',
  IFCFURNISHINGELEMENT: 'فرش', IFCFURNITURE: 'فرش', IFCSPACE: 'الغرف (فراغات)', IFCBUILDINGELEMENTPROXY: 'عناصر أخرى', IFCPLATE: 'ألواح',
  IFCMEMBER: 'عناصر إنشائية', IFCFOOTING: 'قواعد', IFCPILE: 'خوازيق', IFCCURTAINWALL: 'حوائط ستائرية', IFCFLOWSEGMENT: 'مواسير ودكتات',
  IFCFLOWTERMINAL: 'أجهزة صحية وكهربية', IFCFLOWFITTING: 'وصلات', IFCOPENINGELEMENT: 'فتحات', IFCSITE: 'الموقع',
  IFCDUCTSEGMENT: 'دكتات', IFCPIPESEGMENT: 'مواسير', IFCLIGHTFIXTURE: 'إضاءة', IFCSANITARYTERMINAL: 'أجهزة صحية',
};
export function categoryLabel(k: string, lang: 'ar' | 'en') {
  const up = k.toUpperCase();
  if (lang === 'ar' && CATEGORY_AR[up]) return CATEGORY_AR[up];
  return up.startsWith('IFC') ? up.slice(3).charAt(0) + up.slice(4).toLowerCase() : k;
}

/** finishes for elements whose colour the file does not give: sRGB, roughness, metalness, opacity */
const PALETTE: Record<string, [number, number, number, number]> = {
  IFCWALL: [0xEDEAE4, 0.9, 0, 1], IFCWALLSTANDARDCASE: [0xEDEAE4, 0.9, 0, 1], IFCCURTAINWALL: [0xA9CFE3, 0.08, 0, 0.4],
  IFCSLAB: [0xD8D3CA, 0.85, 0, 1], IFCROOF: [0x8F7B6B, 0.8, 0, 1], IFCCOVERING: [0xF3F1EC, 0.9, 0, 1],
  IFCDOOR: [0x9A6B44, 0.6, 0, 1], IFCWINDOW: [0xA9CFE3, 0.06, 0, 0.42], IFCPLATE: [0xA9CFE3, 0.06, 0, 0.4],
  IFCCOLUMN: [0xBFBCB5, 0.9, 0, 1], IFCBEAM: [0xBFBCB5, 0.9, 0, 1], IFCMEMBER: [0xA8ADB3, 0.4, 0.5, 1], IFCFOOTING: [0xA9A59E, 0.95, 0, 1],
  IFCSTAIR: [0xCFC8BC, 0.8, 0, 1], IFCSTAIRFLIGHT: [0xCFC8BC, 0.8, 0, 1], IFCRAILING: [0x6B7178, 0.35, 0.7, 1], IFCRAMP: [0xCFC8BC, 0.8, 0, 1],
  IFCFURNITURE: [0xB38C66, 0.65, 0, 1], IFCFURNISHINGELEMENT: [0xB38C66, 0.65, 0, 1], IFCSYSTEMFURNITUREELEMENT: [0xB38C66, 0.65, 0, 1],
  IFCSANITARYTERMINAL: [0xF6F6F3, 0.22, 0, 1], IFCLIGHTFIXTURE: [0xF5F2E9, 0.4, 0.1, 1], IFCFLOWTERMINAL: [0xE9EAEC, 0.4, 0.2, 1],
  IFCSPACE: [0x7FB2FF, 1, 0, 0.12], IFCBUILDINGELEMENTPROXY: [0xC9C4BC, 0.8, 0, 1],
};
const DEFAULT_FINISH: [number, number, number, number] = [0xCFCBC4, 0.85, 0, 1];
const BACKGROUNDS: Record<BimBg, number> = { dark: 0x15171a, light: 0xeef0f2, sky: 0xdfe9f3 };
export const VIEW_DIRS: Record<ViewName, [number, number, number]> = {
  iso: [1, 0.85, 1], top: [0, 1, 0.0001], bottom: [0, -1, 0.0001], front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0],
};

function skyTexture() {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 256;
  const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#86acd4'); gr.addColorStop(0.5, '#d4e2ee'); gr.addColorStop(0.6, '#eceff1'); gr.addColorStop(1, '#c8c5bf');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** edges where faces meet at more than `angle` degrees; open borders are skipped (no tile grids, no triangle noise) */
export function creaseEdges(geom: THREE.BufferGeometry, angle = 32, thinRel = 0): THREE.BufferGeometry {
  const pos = geom.getAttribute('position') as THREE.BufferAttribute;
  const idx = geom.index;
  const nTri = Math.floor((idx ? idx.count : pos.count) / 3);
  const vid = new Map<string, number>();
  const pts: number[] = [];
  const vi = (i: number) => {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let v = vid.get(k);
    if (v === undefined) { v = pts.length / 3; vid.set(k, v); pts.push(x, y, z); }
    return v;
  };
  const tri = new Uint32Array(nTri * 3);
  for (let t = 0; t < nTri; t++) for (let k = 0; k < 3; k++) tri[t * 3 + k] = vi(idx ? idx.getX(t * 3 + k) : t * 3 + k);
  const nor = new Float32Array(nTri * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < nTri; t++) {
    a.fromArray(pts, tri[t * 3] * 3); b.fromArray(pts, tri[t * 3 + 1] * 3); c.fromArray(pts, tri[t * 3 + 2] * 3);
    b.sub(a); c.sub(a);
    const n = b.cross(c);
    const l = n.length();
    if (l > 0) n.divideScalar(l);
    nor[t * 3] = n.x; nor[t * 3 + 1] = n.y; nor[t * 3 + 2] = n.z;
  }
  const edges = new Map<number, number[]>();
  const nv = pts.length / 3;
  for (let t = 0; t < nTri; t++) for (let k = 0; k < 3; k++) {
    const p = tri[t * 3 + k], q = tri[t * 3 + ((k + 1) % 3)];
    if (p === q) continue;
    const ek = p < q ? p * nv + q : q * nv + p;
    const l = edges.get(ek);
    if (l) l.push(t); else edges.set(ek, [t]);
  }
  const cos = Math.cos((angle * Math.PI) / 180);
  const out: number[] = [];
  // faces narrower than this (grout joints, tile grooves, thin skirtings) make no lines
  let minAlt = 0;
  if (thinRel > 0) {
    const bb = new THREE.Box3().setFromArray(pts);
    minAlt = bb.getSize(new THREE.Vector3()).length() * thinRel;
  }
  const alt = (t: number, p: number, q: number) => {
    // height of triangle t over its side p-q
    const ax = pts[p * 3], ay = pts[p * 3 + 1], az = pts[p * 3 + 2];
    const ex = pts[q * 3] - ax, ey = pts[q * 3 + 1] - ay, ez = pts[q * 3 + 2] - az;
    const len = Math.hypot(ex, ey, ez) || 1;
    let o = tri[t * 3];
    if (o === p || o === q) o = tri[t * 3 + 1];
    if (o === p || o === q) o = tri[t * 3 + 2];
    const fx = pts[o * 3] - ax, fy = pts[o * 3 + 1] - ay, fz = pts[o * 3 + 2] - az;
    const cx = ey * fz - ez * fy, cy = ez * fx - ex * fz, cz = ex * fy - ey * fx;
    return Math.hypot(cx, cy, cz) / len;
  };
  for (const [ek, ts] of edges) {
    if (ts.length < 2) continue;
    if (minAlt > 0) {
      const p0 = Math.floor(ek / nv), q0 = ek - p0 * nv;
      if (ts.some((t) => alt(t, p0, q0) < minAlt)) continue;
    }
    let crease = false;
    for (let i = 1; i < ts.length && !crease; i++) {
      const d = nor[ts[0] * 3] * nor[ts[i] * 3] + nor[ts[0] * 3 + 1] * nor[ts[i] * 3 + 1] + nor[ts[0] * 3 + 2] * nor[ts[i] * 3 + 2];
      if (Math.abs(d) < cos) crease = true;
    }
    if (!crease) continue;
    const p = Math.floor(ek / nv), q = ek - p * nv;
    out.push(pts[p * 3], pts[p * 3 + 1], pts[p * 3 + 2], pts[q * 3], pts[q * 3 + 1], pts[q * 3 + 2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return g;
}

/** placeholder materials from the converter or Revit defaults, which do not describe the real finish */
export function isPlaceholderMaterial(name: string, source: string) {
  return source === 'rvt-rs' || /^(Default|Poche|Phase|Category |Render Material)/i.test(name || '');
}

export interface FileFinish { color: THREE.Color; opacity: number; roughness: number; metalness: number; name: string; source: string }
/** display finish of an element for a colour scheme */
export function resolveFinish(f: FileFinish, cat: string, scheme: BimColors) {
  const pal = PALETTE[cat] ?? DEFAULT_FINISH;
  const glass = pal[3] < 1 && cat !== 'IFCSPACE';
  let color: THREE.Color, rough: number, metal: number, opacity: number;
  if (scheme === 'file' || (scheme === 'auto' && !isPlaceholderMaterial(f.name, f.source) && f.color.getHexString() !== '505050')) {
    color = f.color; rough = Math.max(0.15, f.roughness); metal = Math.min(0.85, f.metalness); opacity = f.opacity;
  } else if (scheme === 'clay') {
    color = new THREE.Color().setHex(glass ? 0xbfd7e6 : cat === 'IFCSPACE' ? pal[0] : 0xf2f0eb, THREE.SRGBColorSpace);
    rough = glass ? 0.1 : 0.88; metal = 0; opacity = glass ? 0.4 : cat === 'IFCSPACE' ? pal[3] : 1;
  } else {
    color = new THREE.Color().setHex(pal[0], THREE.SRGBColorSpace); rough = pal[1]; metal = pal[2]; opacity = Math.min(pal[3], f.opacity < 0.99 ? f.opacity : 1);
  }
  return { color, rough, metal, opacity };
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class Viewer3D {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  root = new THREE.Group();
  private edges = new THREE.Group();
  private ro: ResizeObserver;
  private raf = 0;
  box = new THREE.Box3();
  empty = false;
  opts: View3DOptions;
  get mode() { return this.opts.mode; }
  /** meshes of each element id: rvt-rs entity index, IFC express id, or a made-up id for plain glTF */
  private elMeshes = new Map<number, THREE.Mesh[]>();
  private elCat = new Map<number, string>();
  private elName = new Map<number, string>();
  private hidden = new Set<number>();
  private isolated: Set<number> | null = null;
  private selectedIds: number[] = [];
  private overlay: THREE.Mesh | null = null;
  /** height (world y) where the top slab or ceilings start, if they cover the plan */
  capHeight: number | null = null;
  clip = { x: [0, 1], y: [0, 1], z: [0, 1] } as Record<'x' | 'y' | 'z', [number, number]>;
  private planes = [0, 1, 2, 3, 4, 5].map(() => new THREE.Plane());
  private highlightMat = new THREE.MeshStandardMaterial({ color: 0xffc94a, emissive: 0x7a4a00, roughness: 0.5, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, transparent: true, opacity: 0.92, depthFunc: THREE.LessEqualDepth });
  private xrayMat = new THREE.MeshBasicMaterial({ color: 0x9aa3ad, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide });
  private matCache = new Map<string, THREE.MeshStandardMaterial>();
  private edgeMat = new THREE.LineBasicMaterial({ color: 0x30353c, transparent: true, opacity: 0.42 });
  private sun = new THREE.DirectionalLight(0xffffff, 2.1);
  private hemi = new THREE.HemisphereLight(0xf4f7fb, 0x6e675c, 1.05);
  private ground: THREE.Mesh | null = null;
  private grid: THREE.GridHelper | null = null;
  private edgesBuilt = false;
  /** edges that ride on a moving part (door leaf, sash) */
  private childEdges: THREE.LineSegments[] = [];
  /** first-person walk: eye position, heading and pitch; move is the joystick (x = strafe, y = forward) */
  walk: { on: boolean; yaw: number; pitch: number; move: { x: number; y: number }; last: number; savedClip: Record<'x' | 'y' | 'z', [number, number]> | null; drag: { x: number; y: number } | null } =
    { on: false, yaw: 0, pitch: 0, move: { x: 0, y: 0 }, last: 0, savedClip: null, drag: null };
  onWalkChange?: (on: boolean) => void;
  /** hour of the day for the sun in realistic mode (6 to 18) */
  sunHour = 14;
  private finishes = new Map<number, ElementFinish>();
  /** moving parts of each operable element */
  private ops = new Map<number, OpState>();
  private anim: { p0: THREE.Vector3; p1: THREE.Vector3; t0: THREE.Vector3; t1: THREE.Vector3; start: number; ms: number } | null = null;
  measurePts: THREE.Vector3[] = [];
  private measureGroup = new THREE.Group();
  labels: { pos: THREE.Vector3; text: string }[] = [];
  onFrame?: () => void;
  private down: { x: number; y: number; t: number } | null = null;
  private lastTap = 0;
  onTap?: (hit: PickResult3D | null) => void;
  private zwOn = false;
  /** while true, a drag draws a rectangle and zooms into it */
  get zoomWindow() { return this.zwOn; }
  set zoomWindow(on: boolean) { this.zwOn = on; this.controls.enabled = !on; if (!on && this.zw) { this.zw.el.remove(); this.zw = null; } }
  onZoomWindowEnd?: () => void;
  private zw: { x0: number; y0: number; el: HTMLDivElement } | null = null;
  private dirty = true;
  /** ambient occlusion: worked out once the view rests and laid over the picture, so moving stays light on a phone */
  private gtao: GTAOPass | null = null;
  private aoQuad: FullScreenQuad | null = null;
  /**
   * Occlusion multiplied over the picture, never darker than AO_FLOOR: a GPU that gets the pass
   * wrong (no half-float targets, poor depth precision) can only leave soft shade, never black faces.
   */
  private aoBlend = new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, intensity: { value: 0.9 }, floorV: { value: AO_FLOOR } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float intensity; uniform float floorV; varying vec2 vUv;
      void main() {
        float a = texture2D(tDiffuse, vUv).r;
        if (!(a >= 0.0 && a <= 1.0)) a = 1.0;
        a = max(mix(1.0, a, intensity), floorV);
        gl_FragColor = vec4(vec3(a), 1.0);
      }`,
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendEquation: THREE.AddEquation,
    blendSrcAlpha: THREE.DstAlphaFactor, blendDstAlpha: THREE.ZeroFactor, blendEquationAlpha: THREE.AddEquation,
  });
  private aoDone = true;
  private lastMove = 0;
  private aoOn() { const m = this.opts.mode; return this.opts.ao !== false && (m === 'realistic' || m === 'shaded' || m === 'edges'); }
  setAO(on: boolean) { this.opts.ao = on; this.aoDone = false; this.dirty = true; }
  private ensureAO() {
    if (this.gtao) return this.gtao;
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const g = new GTAOPass(this.scene, this.camera, Math.max(1, size.x), Math.max(1, size.y));
    // glass and see-through parts do not darken what is behind them
    const base = (g as any)._overrideVisibility.bind(g);
    (g as any)._overrideVisibility = () => {
      base();
      const cache = (g as any)._visibilityCache as THREE.Object3D[];
      this.scene.traverse((o: any) => {
        if (o.isMesh && o.visible && (o.material?.transparent || (Array.isArray(o.material) && o.material.every((m: any) => m.transparent)))) { o.visible = false; cache.push(o); }
      });
    };
    g.output = GTAOPass.OUTPUT.Off;
    // the model's materials are two-sided: the depth / normal pass must see the same faces as the
    // picture, or a face whose triangles run the other way is taken as hidden and comes out black
    (g as any).normalMaterial.side = THREE.DoubleSide;
    this.gtao = g;
    this.aoQuad = new FullScreenQuad(this.aoBlend);
    this.tuneAO();
    return g;
  }
  /** the picture as it is on screen, then the occlusion multiplied over it */
  private renderAO() {
    const g = this.ensureAO();
    const r = this.renderer;
    this.renderer.render(this.scene, this.camera);
    g.render(r, null as any, null as any, 0, false);
    this.aoBlend.uniforms.tDiffuse.value = g.pdRenderTarget.texture;
    const auto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(null);
    this.aoQuad!.render(r);
    r.autoClear = auto;
  }
  private tuneAO() {
    if (!this.gtao) return;
    const r = Math.min(1.4, Math.max(0.12, this.modelSize * 0.018));
    this.gtao.updateGtaoMaterial({ radius: r, distanceExponent: 1.2, thickness: r * 1.5, scale: 1.35, samples: 16, distanceFallOff: 1 });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3 });
  }

  constructor(private host: HTMLElement, opts: View3DOptions) {
    this.opts = { ...opts };
    host.innerHTML = '';
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.className = 'cv';
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.05, 10000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.rotateSpeed = 0.75;
    this.controls.zoomSpeed = 0.9;
    this.controls.screenSpacePanning = true;
    this.controls.zoomToCursor = true;
    this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN } as any;
    this.controls.addEventListener('change', () => this.requestRender());
    this.controls.addEventListener('start', () => { this.anim = null; });
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    (this.scene as any).environmentIntensity = 0.55;
    this.scene.add(this.hemi);
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);
    this.scene.add(this.root, this.edges, this.measureGroup);
    this.setBackground(this.opts.bg);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      if (this.anim) {
        const a = this.anim;
        const k = Math.min(1, (now - a.start) / a.ms);
        const e = ease(k);
        this.camera.position.lerpVectors(a.p0, a.p1, e);
        this.controls.target.lerpVectors(a.t0, a.t1, e);
        this.camera.lookAt(this.controls.target);
        if (k >= 1) this.anim = null;
        this.dirty = true;
      }
      if (this.ops.size && this.stepOps(now)) this.dirty = true;
      if (this.walk.on) { if (this.stepWalk(now)) this.dirty = true; }
      else
      if (this.controls.update()) this.dirty = true;
      if (this.dirty) this.fitClipRange();
      if (this.dirty) {
        this.dirty = false; this.aoDone = false; this.lastMove = now;
        this.renderer.render(this.scene, this.camera);
        if (this.walk.on && this.minimap) this.renderMinimap();
        this.onFrame?.();
      } else if (!this.aoDone && now - this.lastMove > 200) {
        this.aoDone = true;
        if (this.aoOn() && this.root.children.length) {
          try { this.renderAO(); } catch { this.opts.ao = false; this.renderer.render(this.scene, this.camera); }
          if (this.walk.on && this.minimap) this.renderMinimap();
          this.onFrame?.();
        }
      }
    };
    this.raf = requestAnimationFrame(loop);
    (window as any).__owl3d = this;
  }
  requestRender() { this.dirty = true; }
  private modelSize = 10;
  /** near/far follow the camera so close-ups stay crisp and far views do not flicker */
  private fitClipRange() {
    const dist = this.walk.on ? 1.5 : this.camera.position.distanceTo(this.controls.target);
    const near = this.walk.on ? 0.03 : Math.min(Math.max(dist / 60, this.modelSize / 20000, 0.01), this.modelSize / 10);
    const far = dist + this.modelSize * 4;
    if (Math.abs(near - this.camera.near) / this.camera.near > 0.05 || Math.abs(far - this.camera.far) / this.camera.far > 0.05) {
      this.camera.near = near; this.camera.far = far; this.camera.updateProjectionMatrix();
    }
  }

  setBackground(bg: BimBg) {
    this.opts.bg = bg;
    this.scene.background = bg === 'sky' ? skyTexture() : new THREE.Color(BACKGROUNDS[bg]);
    this.updateGridColors();
    this.requestRender();
  }

  resize() {
    const r = this.host.getBoundingClientRect();
    this.renderer.setSize(r.width, r.height, false);
    if (this.gtao) { const d = this.renderer.getDrawingBufferSize(new THREE.Vector2()); this.gtao.setSize(Math.max(1, d.x), Math.max(1, d.y)); }
    this.camera.aspect = Math.max(1e-3, r.width / Math.max(1, r.height));
    this.camera.updateProjectionMatrix();
    this.planMat.resolution.set(Math.max(1, r.width), Math.max(1, r.height));
    this.requestRender();
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.controls.dispose();
    this.root.traverse((o: any) => { o.geometry?.dispose?.(); o.userData?.__srcGeom?.dispose?.(); });
    this.edges.traverse((o: any) => { o.geometry?.dispose?.(); });
    for (const m of this.matCache.values()) m.dispose();
    this.gtao?.dispose(); this.aoQuad?.dispose(); this.aoBlend.dispose();
    this.renderer.dispose();
    this.host.innerHTML = '';
  }

  // ---------------------------------------------------------------- loading
  /** walls that got their door / window openings cut on load */
  wallCuts = 0;

  async loadGlb(glb: ArrayBuffer) {
    const loader = new GLTFLoader();
    const gltf = await new Promise<any>((res, rej) => loader.parse(glb, '', res, rej));
    const model = gltf.scene as THREE.Object3D;
    // doors and windows buried in solid box walls: cut their openings (Revit shows them cut)
    try {
      const catOf = (o: any) => String(o.userData?.ifcType ?? o.parent?.userData?.ifcType ?? '').toUpperCase();
      this.wallCuts = cutWallOpenings(model, catOf);
    } catch { this.wallCuts = 0; }
    let fake = 1_000_000;
    model.traverse((o: any) => {
      if (!o.isMesh) return;
      const ud = o.userData ?? {}, pud = o.parent?.userData ?? {};
      const type = String(ud.ifcType ?? pud.ifcType ?? ud.category ?? pud.category ?? 'IFCBUILDINGELEMENTPROXY').toUpperCase();
      const eid = Number(ud.entityIndex ?? pud.entityIndex ?? NaN);
      o.userData.__eid = Number.isFinite(eid) ? eid : fake++;
      o.userData.__cat = type;
      const fm = (Array.isArray(o.material) ? o.material[0] : o.material) as THREE.MeshStandardMaterial;
      o.userData.__file = {
        color: fm?.color?.clone?.() ?? new THREE.Color(0xcccccc), opacity: fm?.opacity ?? 1, roughness: fm?.roughness ?? 0.7, metalness: fm?.metalness ?? 0,
        name: fm?.name ?? '', source: fm?.userData?.colourSource ?? 'file',
      };
      const g = o.geometry as THREE.BufferGeometry;
      o.userData.__srcGeom = g;
      // the Revit converter writes no normals: smooth curved parts, keep corners sharp
      if (!g.getAttribute('normal')) {
        const tris = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
        let ng: THREE.BufferGeometry = g;
        try { ng = tris < 150_000 ? toCreasedNormals(g, (35 * Math.PI) / 180) : g.clone(); } catch { ng = g.clone(); }
        if (!ng.getAttribute('normal')) ng.computeVertexNormals();
        o.geometry = ng;
      }
      this.elName.set(o.userData.__eid, String(o.name || o.parent?.name || ''));
    });
    this.root.add(model);
    this.afterLoad();
  }

  loadIfcBuckets(buckets: { pos: Float32Array; nor: Float32Array; idx: Uint16Array | Uint32Array; eid: Uint32Array; color: number[]; type: string }[]) {
    for (const b of buckets) {
      if (b.type.toUpperCase() === 'IFCOPENINGELEMENT') continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(b.nor, 3));
      g.setAttribute('eid', new THREE.BufferAttribute(b.eid, 1));
      g.setIndex(new THREE.BufferAttribute(b.idx, 1));
      const [r, gg, bb, a] = b.color;
      const mesh = new THREE.Mesh(g, this.xrayMat);
      mesh.userData.__cat = b.type.toUpperCase();
      mesh.userData.__ifc = true;
      mesh.userData.__idxAll = b.idx;
      mesh.userData.__file = { color: new THREE.Color().setRGB(r, gg, bb, THREE.SRGBColorSpace), opacity: a, roughness: 0.75, metalness: 0.05, name: '', source: 'file' };
      mesh.userData.__srcGeom = g;
      this.root.add(mesh);
    }
    this.afterLoad();
  }

  /** every element the viewer holds, for the model browser */
  elementList() { return [...this.elMeshes.keys()].map((id) => ({ id, ifc: this.elCat.get(id) ?? '', name: this.elName.get(id) ?? '' })); }

  private afterLoad() {
    this.root.updateMatrixWorld(true);
    this.elMeshes.clear();
    const add = (id: number, m: THREE.Mesh, cat: string) => { const a = this.elMeshes.get(id); if (a) { if (!a.includes(m)) a.push(m); } else this.elMeshes.set(id, [m]); if (!this.elCat.has(id)) this.elCat.set(id, cat); };
    this.root.traverse((o: any) => {
      if (!o.isMesh) return;
      if (o.userData.__ifc) {
        const ea = o.geometry.getAttribute('eid').array as Uint32Array;
        const seen = new Set<number>();
        for (let i = 0; i < ea.length; i++) seen.add(ea[i]);
        for (const id of seen) add(id, o, o.userData.__cat);
      } else add(o.userData.__eid, o, o.userData.__cat);
    });
    // frame the building without the room volumes, which start hidden
    this.box.makeEmpty();
    this.root.traverse((o: any) => { if (o.isMesh && o.userData.__cat !== 'IFCSPACE') this.box.expandByObject(o); });
    if (this.box.isEmpty()) this.box.setFromObject(this.root);
    this.empty = this.box.isEmpty();
    if (this.empty) this.box.set(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    const size = this.box.getSize(new THREE.Vector3()).length() || 10;
    this.modelSize = size;
    this.camera.near = Math.max(size / 3000, 0.005);
    this.camera.far = size * 40;
    this.camera.updateProjectionMatrix();
    this.controls.maxDistance = size * 8;
    this.capHeight = this.findCap();
    this.placeLights();
    this.setGrid(this.opts.grid);
    this.applyMaterials();
    this.setView('iso', false);
  }

  /** where a roof slab or a set of ceilings starts that hides the rooms from above */
  private findCap(): number | null {
    const b = this.box, h = b.max.y - b.min.y;
    if (h <= 0) return null;
    const foot = (b.max.x - b.min.x) * (b.max.z - b.min.z);
    let covered = 0, low = Infinity;
    for (const [id, ms] of this.elMeshes) {
      const cat = this.elCat.get(id) ?? '';
      if (!/IFCSLAB|IFCROOF|IFCCOVERING/.test(cat)) continue;
      const eb = this.elementBox(id);
      if (eb.isEmpty() || eb.min.y < b.min.y + h * 0.55) continue;
      if (eb.max.y - eb.min.y > h * 0.25) continue;
      covered += (eb.max.x - eb.min.x) * (eb.max.z - eb.min.z);
      low = Math.min(low, eb.min.y);
      void ms;
    }
    return covered > foot * 0.45 && Number.isFinite(low) ? low - h * 0.004 : null;
  }
  /** world box of one element */
  elementBox(id: number) {
    const b = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const m of this.elMeshes.get(id) ?? []) {
      if (!m.userData.__ifc) { b.union(new THREE.Box3().setFromObject(m)); continue; }
      const pos = m.geometry.getAttribute('position'), ea = m.geometry.getAttribute('eid');
      for (let i = 0; i < ea.count; i++) if (ea.getX(i) === id) b.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
    }
    return b;
  }

  private placeLights() {
    const c = this.box.getCenter(new THREE.Vector3());
    const s = this.box.getSize(new THREE.Vector3());
    const r = Math.max(s.x, s.y, s.z) * 0.8 || 10;
    this.sun.position.copy(c).add(new THREE.Vector3(0.55, 1, 0.35).normalize().multiplyScalar(r * 2));
    this.sun.target.position.copy(c);
    this.sun.target.updateMatrixWorld();
    const cam = this.sun.shadow.camera as THREE.OrthographicCamera;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.near = 0.1; cam.far = r * 5;
    cam.updateProjectionMatrix();
    const gs = Math.max(s.x, s.z) * 6 || 50;
    this.ground?.removeFromParent();
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(gs, gs), new THREE.ShadowMaterial({ opacity: 0.22 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.set(c.x, this.box.min.y - s.y * 0.002, c.z);
    this.ground.receiveShadow = true;
    this.ground.visible = false;
    this.scene.add(this.ground);
    this.setSunHour(this.sunHour);
    this.tuneAO();
  }

  private finishFor(o: any): THREE.Material | THREE.Material[] {
    const roles: Role[] | undefined = o.userData.__groupRoles;
    const fin = this.finishes.get(o.userData.__eid);
    if (roles) return roles.map((r) => this.matFor(o, fin?.roles[r] ?? (r === 'glass' ? undefined : fin?.roles.body), r));
    const body = fin ? fin.roles.body ?? fin.roles.fabric ?? fin.roles.panel ?? fin.roles.frame ?? Object.values(fin.roles)[0] : undefined;
    return this.matFor(o, body);
  }

  private matFor(o: any, fin?: PartFinish, role?: Role): THREE.MeshStandardMaterial {
    const cat = o.userData.__cat as string;
    const clay = this.opts.colors === 'clay';
    let color: THREE.Color, rough: number, metal: number, opacity: number, emissive = 0;
    const name = fin?.name ?? o.userData.__file?.name ?? '';
    if (fin && !clay) {
      color = new THREE.Color().setHex(fin.hex, THREE.SRGBColorSpace);
      opacity = fin.opacity;
      const p = pbrForName(fin.name) ?? { rough: 0.7, metal: 0 };
      rough = p.rough; metal = p.metal; emissive = p.emissive ?? 0;
    } else if (role === 'glass') {
      color = new THREE.Color().setHex(0xbfd9e8, THREE.SRGBColorSpace); rough = 0.05; metal = 0; opacity = 0.32;
    } else {
      ({ color, rough, metal, opacity } = resolveFinish(o.userData.__file, cat, this.opts.colors));
      const p = !clay && !isPlaceholderMaterial(name, o.userData.__file?.source ?? '') ? pbrForName(name) : null;
      if (p) { rough = p.rough; metal = p.metal; emissive = p.emissive ?? 0; }
      if (role === 'hardware' && !clay) { color = new THREE.Color().setHex(0x8d9096, THREE.SRGBColorSpace); rough = 0.3; metal = 0.85; opacity = 1; }
    }
    if (role === 'glass' || /glass|glazing/i.test(fin?.name ?? '')) opacity = Math.min(opacity, clay ? 0.4 : 0.38);
    // thin layers (tiles, linings, skirtings) win over the surfaces they sit on instead of flickering
    let thin = false;
    if (!o.userData.__ifc) {
      let t = o.userData.__thin;
      if (t === undefined) { const sz = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()); t = o.userData.__thin = Math.min(sz.x, sz.y, sz.z) < 0.06; }
      thin = t;
    }
    if (opacity < 0.05) opacity = 0.2;
    // tiles, wood and stone show their pattern at true size (only in the material colours, not clay)
    const look = !clay && opacity > 0.9 ? lookForName(name) : null;
    const key = `${color.getHexString()}|${rough.toFixed(2)}|${metal.toFixed(2)}|${opacity.toFixed(2)}|${thin ? 't' : 'n'}|${emissive}|${lookKey(look)}`;
    let m = this.matCache.get(key);
    if (!m) {
      const transparent = opacity < 0.99;
      m = new THREE.MeshStandardMaterial({
        color, roughness: rough, metalness: metal, transparent, opacity, depthWrite: !transparent, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: thin ? -1 : 1, polygonOffsetUnits: thin ? -2 : 2, envMapIntensity: transparent ? 1.3 : metal > 0.5 ? 1.25 : 0.9,
      });
      if (emissive) { m.emissive = color.clone(); m.emissiveIntensity = emissive; }
      if (look) applyLook(m, look);
      this.matCache.set(key, m);
    }
    return m;
  }

  // ---------------------------------------------------------------- family finishes and moving parts
  /**
   * Gives each element its family's own materials part by part, and splits doors, windows,
   * curtains and lift-up fronts into fixed and moving parts so they can open.
   */
  setFinishes(map: Map<number, ElementFinish>) {
    this.finishes = map;
    const rooms = [...this.elMeshes.keys()].filter((id) => this.elCat.get(id) === 'IFCSPACE').map((id) => this.elementBox(id)).filter((b) => !b.isEmpty());
    let split = false;
    for (const [id, f] of map) {
      if (!f.kind && f.furnish) {
        const meshes = this.elMeshes.get(id);
        if (meshes && meshes.length === 1 && !meshes[0].userData.__ifc && !meshes[0].userData.__split) { try { if (this.splitParts(meshes[0], f.furnish)) split = true; } catch (e) { console.warn('parts', id, e); } }
        continue;
      }
      if (!f.kind || this.ops.has(id)) continue;
      const meshes = this.elMeshes.get(id);
      if (!meshes || meshes.length !== 1 || meshes[0].userData.__ifc || meshes[0].userData.__split) continue;
      try { if (this.splitElement(id, meshes[0], f, rooms)) split = true; } catch (e) { console.warn('split', id, e); }
    }
    if (split) {
      this.root.updateMatrixWorld(true);
      if (this.edgesBuilt) { this.edges.traverse((o: any) => o.geometry?.dispose?.()); this.edges.clear(); for (const l of this.childEdges) { l.removeFromParent(); l.geometry.dispose(); } this.childEdges = []; this.edgesBuilt = false; }
    }
    this.applyMaterials();
  }
  /** re-colour after the user picks materials, without splitting again */
  updateFinish(id: number, f: ElementFinish) { this.finishes.set(id, f); this.applyMaterials(); }

  /** size of an element in metres: across, deep, high */
  elementSizeM(id: number): [number, number, number] | null {
    const ms = this.elMeshes.get(id);
    if (!ms?.length) return null;
    const b = new THREE.Box3(); for (const m of ms) b.expandByObject(m);
    if (b.isEmpty()) return null;
    const s = b.getSize(new THREE.Vector3());
    return [s.x, s.z, s.y];
  }
  /** one mesh into its parts (worktop, fronts, handles…) so each takes its own material */
  private splitParts(o: THREE.Mesh, kind: NonNullable<ElementFinish['furnish']>) {
    o.updateMatrixWorld(true);
    const g = o.geometry as THREE.BufferGeometry;
    const unit = o.matrixWorld.getMaxScaleOnAxis() || 1;
    const inv = new THREE.Matrix3().setFromMatrix4(o.matrixWorld).invert();
    const upL = new THREE.Vector3(0, 1, 0).applyMatrix3(inv);
    const ax = [Math.abs(upL.x), Math.abs(upL.y), Math.abs(upL.z)];
    const up = ax.indexOf(Math.max(...ax));
    const roles = classifyParts(g, up, unit, kind);
    if (!roles || roles.every((r) => r === 'body')) return false;
    const motions = furnitureMotions(g, roles, up, unit, kind);
    const moving = new Set<number>(); for (const mo of motions) for (const t of mo.tris) moving.add(t);
    const statics = roles.map((_, i) => i).filter((i) => !moving.has(i));
    const sg = buildRoleGeometry(g, statics, roles);
    o.geometry = sg.geom;
    o.userData.__groupRoles = sg.roles;
    o.userData.__srcGeom = sg.geom;
    o.userData.__split = true;
    if (motions.length && this.elMeshes.has(o.userData.__eid)) this.addMotions(o.userData.__eid, o, g, motions, roles);
    return true;
  }
  private splitElement(id: number, o: THREE.Mesh, f: ElementFinish, rooms: THREE.Box3[]) {
    o.updateMatrixWorld(true);
    const g = o.geometry as THREE.BufferGeometry;
    const unit = o.matrixWorld.getMaxScaleOnAxis() || 1;
    const inv = new THREE.Matrix3().setFromMatrix4(o.matrixWorld).invert();
    const upL = new THREE.Vector3(0, 1, 0).applyMatrix3(inv);
    const ax = [Math.abs(upL.x), Math.abs(upL.y), Math.abs(upL.z)];
    const up = ax.indexOf(Math.max(...ax));
    // which side of the wall is inside: the side a room is on
    g.computeBoundingBox();
    const bb = g.boundingBox!, sz = bb.getSize(new THREE.Vector3());
    const hz = [0, 1, 2].filter((a) => a !== up);
    const dAx = sz.getComponent(hz[0]) >= sz.getComponent(hz[1]) ? hz[1] : hz[0];
    let interior: number | undefined;
    if (rooms.length) {
      const c = bb.getCenter(new THREE.Vector3()).applyMatrix4(o.matrixWorld);
      const dir = new THREE.Vector3().setComponent(dAx, 1).applyMatrix3(new THREE.Matrix3().setFromMatrix4(o.matrixWorld)).normalize();
      const inRoom = (p: THREE.Vector3) => rooms.some((b) => p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z);
      const a = inRoom(c.clone().addScaledVector(dir, 0.45)), b = inRoom(c.clone().addScaledVector(dir, -0.45));
      if (a !== b) interior = a ? 1 : -1;
    }
    const an = analyze(g, { kind: f.kind, up, unit, family: f.family, interior, shutters: f.shutters, fileOpen: f.fileOpen });
    const moving = new Set<number>();
    for (const m of an.motions) for (const t of m.tris) moving.add(t);
    const nTri = an.triRole.length;
    const statics: number[] = [];
    for (let t = 0; t < nTri; t++) if (!moving.has(t)) statics.push(t);
    const sg = buildRoleGeometry(g, statics, an.triRole);
    o.geometry = sg.geom;
    o.userData.__groupRoles = sg.roles;
    o.userData.__srcGeom = sg.geom;
    o.userData.__split = true;
    this.addMotions(id, o, g, an.motions, an.triRole);
    return true;
  }
  /** each moving part on its own pivot, so it can open alone */
  private addMotions(id: number, o: THREE.Mesh, g: THREE.BufferGeometry, motions: Motion[], triRole: Role[]) {
    const parts: OpPart[] = [];
    for (const m of motions) {
      // a part drawn open is turned closed first, so every part starts from closed
      let pre: THREE.Matrix4 | undefined;
      if (m.pre?.length) {
        pre = new THREE.Matrix4();
        for (const r of m.pre) {
          const t = new THREE.Matrix4().makeTranslation(r.pivot[0], r.pivot[1], r.pivot[2])
            .multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(...r.axis).normalize(), r.angle))
            .multiply(new THREE.Matrix4().makeTranslation(-r.pivot[0], -r.pivot[1], -r.pivot[2]));
          pre.premultiply(t);
        }
      }
      const mg = buildRoleGeometry(g, m.tris, triRole, m.pivot, pre);
      const pivot = new THREE.Object3D();
      const par = m.parent !== undefined ? parts[m.parent] : undefined;
      if (par) pivot.position.set(m.pivot[0] - par.m.pivot[0], m.pivot[1] - par.m.pivot[1], m.pivot[2] - par.m.pivot[2]);
      else pivot.position.set(m.pivot[0], m.pivot[1], m.pivot[2]);
      const child = new THREE.Mesh(mg.geom, o.material);
      child.userData = { __eid: id, __cat: o.userData.__cat, __file: o.userData.__file, __groupRoles: mg.roles, __srcGeom: mg.geom, __movable: true, __thin: false, __part: parts.length };
      child.name = o.name;
      pivot.add(child);
      (par ? par.pivot : o).add(pivot);
      const t0 = m.startOpen ? 1 : 0;
      const part: OpPart = { pivot, child, m, base: pivot.position.clone(), flip: 1, hinge: 0, t: t0, target: t0, from: t0, start: 0 };
      parts.push(part);
      if (t0) this.applyPart(part);
      this.elMeshes.get(id)!.push(child);
    }
    if (parts.length) this.ops.set(id, { parts });
  }

  // ---------------------------------------------------------------- walk through
  /** steps inside the model at eye height, from where the camera looks (or the given floor point) */
  // ---------------------------------------------------------------- walk start, mini-map, saved viewpoints
  /** the floor level being shown from above while the walk's start is chosen (null when not choosing) */
  walkPick: number | null = null;
  onWalkPick?: (on: boolean) => void;
  minimap = true;
  private miniCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
  private miniMarker: THREE.Mesh | null = null;
  private miniRange = 7;
  private pickSaved: { pos: THREE.Vector3; target: THREE.Vector3; clip: Record<'x' | 'y' | 'z', [number, number]> } | null = null;
  /** floor levels to walk on: the tops of floors and slabs, clustered, with the lowest point of the model */
  walkLevels(): number[] {
    const tops: number[] = [];
    for (const [id, ms] of this.elMeshes) {
      const c = (this.elCat.get(id) ?? '').toUpperCase();
      if (!/SLAB|FLOOR/.test(c)) continue;
      const b = new THREE.Box3(); for (const m of ms) b.expandByObject(m);
      if (!b.isEmpty() && b.max.y - b.min.y < 1.2) tops.push(b.max.y);
    }
    tops.push(this.box.min.y);
    tops.sort((a, b) => a - b);
    const out: number[] = [];
    for (const y of tops) if (!out.length || y - out[out.length - 1] > 1.8) out.push(y); else out[out.length - 1] = Math.max(out[out.length - 1], y);
    return out.filter((y) => y < this.box.max.y - 1).slice(0, 10);
  }
  /** show the plan of one level from above, cut just under its ceiling; a tap then starts the walk there */
  startPick(level: number) {
    if (this.walk.on) this.stopWalk();
    if (this.walkPick === null) this.pickSaved = { pos: this.camera.position.clone(), target: this.controls.target.clone(), clip: { x: [...this.clip.x], y: [...this.clip.y], z: [...this.clip.z] } as any };
    this.walkPick = level;
    const s = this.box.getSize(new THREE.Vector3());
    const top = Math.min(1, Math.max(0.02, (level + 1.9 - this.box.min.y) / (s.y || 1)));
    this.clip = { x: [0, 1], y: [0, top], z: [0, 1] }; this.applyClip();
    const c = this.box.getCenter(new THREE.Vector3());
    const dist = this.distFor(this.box) * 1.05;
    // straight down, the same way the Top view looks (the orbit keeps its up direction)
    this.camera.up.set(0, 1, 0);
    this.animateTo(new THREE.Vector3(c.x, level + dist, c.z + dist * 0.0001), new THREE.Vector3(c.x, level, c.z), 420);
    this.onWalkPick?.(true);
  }
  cancelPick() {
    if (this.walkPick === null) return;
    this.walkPick = null;
    if (this.pickSaved) { this.clip = this.pickSaved.clip; this.applyClip(); this.animateTo(this.pickSaved.pos, this.pickSaved.target, 300); }
    this.pickSaved = null;
    this.onWalkPick?.(false);
  }
  // ---------------------------------------------------------------- level plan
  /** a floor plan of the model: seen from straight above, cut at a height over the level, cut edges drawn heavy */
  plan: null | { level: number; cutH: number } = null;
  onPlan?: (on: boolean) => void;
  private planSaved: null | { pos: THREE.Vector3; target: THREE.Vector3; clip: any; mode: DisplayMode; bg: BimBg; fov: number; ao: boolean | undefined; ground: boolean } = null;
  private planLines: LineSegments2 | null = null;
  private planMat = new LineMaterial({ color: 0x0b0c0e, linewidth: 2.4, worldUnits: false });
  startPlan(level: number, cutH = 1.2) {
    if (this.walk.on) this.stopWalk();
    if (this.walkPick !== null) this.cancelPick();
    if (!this.planSaved) {
      this.planSaved = { pos: this.camera.position.clone(), target: this.controls.target.clone(), clip: { x: [...this.clip.x], y: [...this.clip.y], z: [...this.clip.z] }, mode: this.opts.mode, bg: this.opts.bg, fov: this.camera.fov, ao: this.opts.ao, ground: !!this.ground?.visible };
      if (this.opts.mode !== 'edges') this.setMode('edges');
      this.setBackground('light');
      this.opts.ao = false;
      this.controls.enableRotate = false;
      this.controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN } as any;
      this.controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN } as any;
    }
    if (this.ground) this.ground.visible = false;
    this.plan = { level, cutH };
    const b = this.box, sy = (b.max.y - b.min.y) || 1;
    const cut = level + cutH;
    this.clip = { x: [0, 1], y: [Math.max(0, (level - 0.08 - b.min.y) / sy), Math.min(1, Math.max(0.01, (cut - b.min.y) / sy))], z: [0, 1] };
    this.applyClip();
    this.buildPlanLines(cut - 0.003);
    const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    this.camera.fov = 12; this.camera.updateProjectionMatrix();
    // the screen's height shows z and its width shows x; leave room for the plan bar at the bottom
    const span = Math.max(s.z, s.x / Math.max(0.3, this.camera.aspect)) * 1.3;
    const dist = span / (2 * Math.tan(THREE.MathUtils.degToRad(6)));
    this.camera.up.set(0, 1, 0);
    this.animateTo(new THREE.Vector3(c.x, cut + dist, c.z + dist * 0.0001), new THREE.Vector3(c.x, level, c.z), 380);
    this.onPlan?.(true);
    this.requestRender();
  }
  setPlanCut(cutH: number) { if (this.plan) { this.plan.cutH = cutH; this.startPlan(this.plan.level, cutH); } }
  stopPlan() {
    if (!this.plan) return;
    const sv = this.planSaved!;
    this.plan = null; this.planSaved = null;
    if (this.planLines) { this.scene.remove(this.planLines); this.planLines.geometry.dispose(); this.planLines = null; }
    this.controls.enableRotate = true;
    this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN } as any;
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN } as any;
    this.opts.ao = sv.ao;
    this.camera.fov = sv.fov; this.camera.updateProjectionMatrix();
    this.clip = sv.clip; this.applyClip();
    if (sv.mode !== this.opts.mode) this.setMode(sv.mode);
    this.setBackground(sv.bg);
    if (this.ground) this.ground.visible = sv.ground;
    this.animateTo(sv.pos, sv.target, 320);
    this.onPlan?.(false);
  }
  /** where every visible solid crosses the cut plane: the heavy lines of a plan */
  private buildPlanLines(y: number) {
    if (this.planLines) { this.scene.remove(this.planLines); this.planLines.geometry.dispose(); this.planLines = null; }
    const out: number[] = [];
    const v = new THREE.Vector3(), bb = new THREE.Box3();
    this.root.updateMatrixWorld(true);
    this.root.traverse((o: any) => {
      if (!o.isMesh || o.userData.__cat === 'IFCSPACE' || /room|space|area/i.test(String(o.userData.__cat ?? ''))) return;
      if ((o.userData.__mat as any)?.transparent && (o.userData.__mat as any)?.opacity < 0.35) return;
      for (let q: any = o; q; q = q.parent) if (!q.visible) return;
      const g = o.geometry as THREE.BufferGeometry;
      if (!g.boundingBox) g.computeBoundingBox();
      bb.copy(g.boundingBox!).applyMatrix4(o.matrixWorld);
      if (bb.min.y > y || bb.max.y < y) return;
      const pos = g.attributes.position; const idx = g.index; const m = o.matrixWorld;
      const w = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos as any, i).applyMatrix4(m); w[i * 3] = v.x; w[i * 3 + 1] = v.y; w[i * 3 + 2] = v.z; }
      const n = idx ? idx.count : pos.count;
      for (let t = 0; t + 2 < n; t += 3) {
        const ia = idx ? idx.getX(t) : t, ib = idx ? idx.getX(t + 1) : t + 1, ic = idx ? idx.getX(t + 2) : t + 2;
        const P = [ia, ib, ic]; const hits: number[] = [];
        for (let e = 0; e < 3; e++) {
          const p = P[e] * 3, q = P[(e + 1) % 3] * 3; const dp = w[p + 1] - y, dq = w[q + 1] - y;
          if ((dp < 0) !== (dq < 0)) { const k = dp / (dp - dq); hits.push(w[p] + (w[q] - w[p]) * k, y, w[p + 2] + (w[q + 2] - w[p + 2]) * k); }
        }
        if (hits.length === 6) out.push(...hits);
      }
    });
    if (!out.length) return;
    const geo = new LineSegmentsGeometry(); geo.setPositions(out);
    const r = this.host.getBoundingClientRect(); this.planMat.resolution.set(Math.max(1, r.width), Math.max(1, r.height));
    this.planLines = new LineSegments2(geo, this.planMat);
    this.planLines.renderOrder = 10;
    this.scene.add(this.planLines);
  }
  /** start walking at a point, on the floor under it, facing the most open direction */
  startWalkAt(p: THREE.Vector3, level?: number | null) {
    const from = new THREE.Vector3(p.x, (level ?? p.y) + 1.5, p.z);
    const floor = this.floorBelow(from) ?? level ?? p.y;
    const saved = this.pickSaved;
    this.walkPick = null; this.pickSaved = null; this.anim = null;
    this.onWalkPick?.(false);
    if (saved) { this.clip = saved.clip; this.applyClip(); }
    const eye = new THREE.Vector3(p.x, floor + 1.6, p.z);
    // look where there is the most room: eight rays at eye height
    let best = 0, yaw = 0;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const dir = new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a));
      const rc = new THREE.Raycaster(eye, dir, 0.05, 60);
      const hit = rc.intersectObjects(this.root.children, true).find((h) => { let q: any = h.object; while (q) { if (!q.visible) return false; q = q.parent; } return (h.object as any).userData.__cat !== 'IFCSPACE'; });
      const d = hit ? hit.distance : 60;
      if (d > best) { best = d; yaw = a; }
    }
    this.startWalk(eye, yaw);
  }
  boxCenter() { const c = this.box.getCenter(new THREE.Vector3()); return c; }
  /** the mini-map's place on screen (CSS px from the bottom-right corner) */
  minimapRect() { const size = Math.round(Math.min(150, this.host.clientWidth * 0.36)); return { right: 12, bottom: 24, size }; }
  /** where a tap on the mini-map (0..1 across and down) is in the model */
  minimapToWorld(u: number, v: number): THREE.Vector3 {
    const c = this.camera.position, r = this.miniRange;
    return new THREE.Vector3(c.x + (u * 2 - 1) * r, c.y - 1.6, c.z + (v * 2 - 1) * r);
  }
  teleport(p: THREE.Vector3) { if (this.walk.on) this.walkTo(p); }
  private renderMinimap() {
    const size = Math.round(Math.min(150, this.host.clientWidth * 0.36));
    const pad = 12;
    const W = this.host.clientWidth, H = this.host.clientHeight;
    const c = this.camera.position, r = this.miniRange;
    const cam = this.miniCam;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r; cam.near = 0.1; cam.far = 200;
    cam.position.set(c.x, c.y + 50, c.z); cam.up.set(0, 0, -1); cam.lookAt(c.x, c.y - 10, c.z); cam.updateProjectionMatrix();
    cam.layers.enableAll();
    if (!this.miniMarker) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.9, -0.45, 0, 0.35, 0.45, 0, 0.35], 3));
      this.miniMarker = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xff4d4f, depthTest: false, side: THREE.DoubleSide }));
      this.miniMarker.renderOrder = 10; this.miniMarker.layers.set(2);
      this.scene.add(this.miniMarker);
    }
    const k = r / 7;
    this.miniMarker.scale.set(k, 1, k);
    this.miniMarker.position.set(c.x, c.y + 2, c.z);
    this.miniMarker.rotation.set(0, this.walk.yaw, 0);
    const cut = new THREE.Plane(new THREE.Vector3(0, -1, 0), c.y + 0.4);
    const r0 = this.renderer;
    const prevClip = r0.clippingPlanes, prevBg = this.scene.background;
    r0.clippingPlanes = [cut];
    this.scene.background = new THREE.Color(0xf2f3f4);
    r0.setScissorTest(true);
    // bottom-right corner (GL counts from the bottom); the walk stick sits bottom-left
    const x = W - pad - size, yb = pad + 12;
    r0.setViewport(x, yb, size, size); r0.setScissor(x, yb, size, size);
    const sh = r0.shadowMap.enabled; r0.shadowMap.enabled = false;
    r0.render(this.scene, cam);
    r0.shadowMap.enabled = sh;
    r0.setScissorTest(false);
    r0.setViewport(0, 0, W, H);
    r0.clippingPlanes = prevClip; this.scene.background = prevBg;
  }
  /** the camera as a saved viewpoint */
  getPose() {
    return { walk: this.walk.on, pos: this.camera.position.toArray(), target: this.controls.target.toArray(), yaw: this.walk.yaw, pitch: this.walk.pitch };
  }
  setPose(p: { walk: boolean; pos: number[]; target: number[]; yaw: number; pitch: number }) {
    if (p.walk) {
      if (!this.walk.on) this.startWalk(new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]), p.yaw);
      this.camera.position.set(p.pos[0], p.pos[1], p.pos[2]); this.walk.yaw = p.yaw; this.walk.pitch = p.pitch; this.applyWalkCamera();
    } else {
      if (this.walk.on) this.stopWalk();
      this.animateTo(new THREE.Vector3(p.pos[0], p.pos[1], p.pos[2]), new THREE.Vector3(p.target[0], p.target[1], p.target[2]), 500);
    }
  }

  startWalk(at?: THREE.Vector3, yaw?: number) {
    const w = this.walk;
    if (w.on) return;
    const target = at ?? this.controls.target.clone();
    const floor = at ? at.y - 1.6 : this.floorBelow(new THREE.Vector3(target.x, this.box.max.y + 1, target.z)) ?? this.box.min.y;
    const eye = new THREE.Vector3(target.x, floor + 1.6, target.z);
    const dir = this.controls.target.clone().sub(this.camera.position);
    w.yaw = yaw ?? Math.atan2(-dir.x, -dir.z); w.pitch = 0;
    w.savedClip = { x: [...this.clip.x], y: [...this.clip.y], z: [...this.clip.z] } as any;
    this.clip = { x: [0, 1], y: [0, 1], z: [0, 1] }; this.applyClip();
    w.on = true; w.last = performance.now();
    this.anim = null;
    this.controls.enabled = false;
    this.camera.position.copy(eye);
    this.camera.near = 0.03; this.camera.fov = 70; this.camera.updateProjectionMatrix();
    this.applyWalkCamera();
    this.onWalkChange?.(true);
  }
  stopWalk() {
    const w = this.walk;
    if (!w.on) return;
    w.on = false; w.move = { x: 0, y: 0 };
    this.controls.enabled = true;
    this.camera.fov = 45; this.camera.updateProjectionMatrix();
    if (w.savedClip) { this.clip = w.savedClip; this.applyClip(); }
    const fwd = new THREE.Vector3(-Math.sin(w.yaw), 0, -Math.cos(w.yaw));
    this.controls.target.copy(this.camera.position).addScaledVector(fwd, 2);
    this.setView('iso');
    this.onWalkChange?.(false);
  }
  private applyWalkCamera() {
    const w = this.walk;
    this.camera.rotation.set(w.pitch * -1, w.yaw, 0, 'YXZ');
    this.camera.updateMatrixWorld();
    this.requestRender();
  }
  private floorBelow(p: THREE.Vector3): number | null {
    const rc = new THREE.Raycaster(p, new THREE.Vector3(0, -1, 0), 0, 1e5);
    const hits = rc.intersectObjects(this.root.children, true).filter((h) => {
      const o: any = h.object; let q: any = o; while (q) { if (!q.visible) return false; q = q.parent; }
      const c = o.userData.__cat ?? '';
      return c !== 'IFCSPACE' && !/IFCCOVERING|IFCLIGHTFIXTURE/.test(c) && (h.face?.normal ? Math.abs(h.face.normal.clone().transformDirection(o.matrixWorld).y) > 0.6 : true);
    });
    return hits.length ? hits[0].point.y : null;
  }
  private walkTo(p: THREE.Vector3) {
    const floor = this.floorBelow(new THREE.Vector3(p.x, p.y + 0.5, p.z)) ?? p.y;
    const to = new THREE.Vector3(p.x, floor + 1.6, p.z);
    const from = this.camera.position.clone();
    const t0 = performance.now();
    const step = () => {
      if (!this.walk.on) return;
      const k = Math.min(1, (performance.now() - t0) / 500);
      this.camera.position.lerpVectors(from, to, ease(k));
      this.applyWalkCamera();
      if (k < 1) requestAnimationFrame(step);
    };
    step();
  }
  private stepWalk(now: number) {
    const w = this.walk;
    const dt = Math.min(0.1, (now - w.last) / 1000);
    w.last = now;
    if (!w.move.x && !w.move.y) return false;
    const speed = 1.6; // m/s
    const fwd = new THREE.Vector3(-Math.sin(w.yaw), 0, -Math.cos(w.yaw));
    const right = new THREE.Vector3(Math.cos(w.yaw), 0, -Math.sin(w.yaw));
    const d = fwd.multiplyScalar(w.move.y * speed * dt).addScaledVector(right, w.move.x * speed * dt);
    const len = d.length();
    if (len < 1e-6) return false;
    // stop at walls: look a little ahead at knee and chest height
    const dir = d.clone().normalize();
    for (const h of [-1.1, -0.3]) {
      const rc = new THREE.Raycaster(this.camera.position.clone().add(new THREE.Vector3(0, h, 0)), dir, 0, len + 0.25);
      const hit = rc.intersectObjects(this.root.children, true).find((x) => { const o: any = x.object; let q: any = o; while (q) { if (!q.visible) return false; q = q.parent; } return o.userData.__cat !== 'IFCSPACE' && !((o.userData.__mat as any)?.transparent); });
      if (hit) return false;
    }
    const next = this.camera.position.clone().add(d);
    const floor = this.floorBelow(new THREE.Vector3(next.x, next.y - 0.9, next.z));
    if (floor !== null && Math.abs(floor + 1.6 - next.y) < 0.45) next.y += (floor + 1.6 - next.y) * 0.5;
    this.camera.position.copy(next);
    this.applyWalkCamera();
    return true;
  }

  /** moves the sun to an hour of the day (realistic mode): low and warm in the morning and evening */
  setSunHour(h: number) {
    this.sunHour = Math.max(6, Math.min(18, h));
    const c = this.box.getCenter(new THREE.Vector3());
    const s = this.box.getSize(new THREE.Vector3());
    const r = Math.max(s.x, s.y, s.z) * 0.8 || 10;
    const k = (this.sunHour - 6) / 12;                       // 0 at sunrise, 1 at sunset
    const elev = Math.max(0.12, Math.sin(Math.PI * k)) * 1.15;  // radians, highest at noon
    const az = Math.PI * (0.5 + k);                           // east, south, west
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev));
    this.sun.position.copy(c).addScaledVector(dir, r * 2);
    const warm = 1 - Math.sin(Math.PI * k);
    this.sun.color.setRGB(1, 1 - warm * 0.22, 1 - warm * 0.45);
    this.requestRender();
  }

  /** true when the model gives the element a real material (not a converter placeholder) */
  hasFileMaterial(id: number) { const f = this.elMeshes.get(id)?.[0]?.userData.__file; return !!f && !isPlaceholderMaterial(f.name, f.source) && f.color.getHexString() !== '505050'; }
  /** the material parts an element's geometry was split into, or null */
  partRoles(id: number): Role[] | null {
    const out: Role[] = [];
    for (const m of this.elMeshes.get(id) ?? []) for (const r of (m.userData.__groupRoles ?? []) as Role[]) out.push(r);
    return out.length ? out : null;
  }
  // ---------------------------------------------------------------- moving whole elements
  private offsets = new Map<number, [number, number, number]>();
  /** how far an element is moved from where the file puts it, in metres along the model's X, Y and Z (Z up) */
  elementOffset(id: number): [number, number, number] { return this.offsets.get(id) ?? [0, 0, 0]; }
  moveElement(id: number, d: [number, number, number]) {
    const ms = this.elMeshes.get(id);
    if (!ms?.length) return;
    const zero = d.every((x) => Math.abs(x) < 1e-6);
    if (zero) this.offsets.delete(id); else this.offsets.set(id, [...d]);
    // model X east, Y north, Z up; the scene is Y up with north toward -Z
    const w = new THREE.Vector3(d[0], d[2], -d[1]);
    const moved = new Set<THREE.Object3D>();
    for (const m of ms) {
      if (m.userData.__movable) continue;
      const par = m.parent;
      if (!par) continue;
      if (!m.userData.__pos0) m.userData.__pos0 = m.position.clone();
      par.updateMatrixWorld(true);
      const w0 = par.localToWorld((m.userData.__pos0 as THREE.Vector3).clone());
      m.position.copy(par.worldToLocal(w0.add(w)));
      m.updateMatrixWorld(true);
      moved.add(m);
    }
    for (const ls of this.edges.children) if (moved.has(ls.userData.__src)) { ls.matrix.copy(ls.userData.__src.matrixWorld); ls.matrixWorldNeedsUpdate = true; }
    if (this.selectedIds.length) this.select(this.selectedIds);
    this.requestRender();
  }
  moveState(): Record<string, [number, number, number]> { return Object.fromEntries([...this.offsets].map(([k, v]) => [String(k), v])); }
  setMoveState(st: Record<string, [number, number, number]>) { for (const [k, d] of Object.entries(st)) this.moveElement(Number(k), d); }

  /** elements that can open or close */
  operableIds() { return [...this.ops.keys()]; }
  isOpen(id: number) { const s = this.ops.get(id); return !!s && s.parts.some((p) => p.target > 0.5); }
  canOperate(id: number) { return this.ops.has(id); }
  /** opens or closes every moving part of an element, animated */
  setOpen(id: number, open: boolean, animate = true) {
    const s = this.ops.get(id);
    if (!s) return;
    s.parts.forEach((_, i) => this.setPartOpen(id, i, open ? 1 : 0, animate));
  }
  /** each moving part of an element: what it is, how it moves and how far it is open (0 closed, 1 open) */
  opParts(id: number): { label: Motion['label']; kind: Motion['kind']; open: number; hinge: boolean; dir: boolean; flipped: boolean; otherHand: boolean }[] {
    const s = this.ops.get(id);
    if (!s) return [];
    return s.parts.map((p) => ({ label: p.m.label, kind: p.m.kind, open: p.target, hinge: !!p.m.alt, dir: p.m.kind !== 'gather', flipped: p.flip < 0, otherHand: p.hinge === 1 }));
  }
  /** opens one part to a fraction of the way (0 closed, 1 fully open) */
  setPartOpen(id: number, i: number, v: number, animate = true) {
    const p = this.ops.get(id)?.parts[i];
    if (!p) return;
    p.from = p.t; p.target = Math.max(0, Math.min(1, v)); p.start = animate ? performance.now() : -1e9;
    if (!animate) { p.t = p.target; this.applyPart(p); }
    this.requestRender();
  }
  /** a part opens the other way: a leaf to the other side of the wall, a slide the other direction */
  flipPart(id: number, i: number) {
    const p = this.ops.get(id)?.parts[i];
    if (!p) return;
    p.flip = -p.flip; this.applyPart(p); this.requestRender();
  }
  /** a hinged part hangs from its other edge (left hand to right hand) */
  handPart(id: number, i: number) {
    const p = this.ops.get(id)?.parts[i];
    if (!p?.m.alt) return;
    p.hinge = p.hinge ? 0 : 1;
    const at = p.hinge ? p.m.alt : p.m.pivot;
    p.base.set(at[0], at[1], at[2]);
    p.pivot.position.copy(p.base);
    // the geometry stays where it is: it is drawn from the first hinge
    p.child.position.set(p.m.pivot[0] - at[0], p.m.pivot[1] - at[1], p.m.pivot[2] - at[2]);
    this.applyPart(p); this.requestRender();
  }
  /** a door swings to the other side, a window's sash the other way */
  flipSwing(id: number) {
    const s = this.ops.get(id);
    if (!s) return;
    s.parts.forEach((p, i) => { if (p.m.kind !== 'gather') this.flipPart(id, i); });
  }
  /** how every moving part stands, to keep with the file */
  opState(): Record<string, [number, number, number][]> {
    const out: Record<string, [number, number, number][]> = {};
    for (const [id, s] of this.ops) if (s.parts.some((p) => p.target > 0 || p.flip < 0 || p.hinge)) out[id] = s.parts.map((p) => [+p.target.toFixed(3), p.flip, p.hinge]);
    return out;
  }
  setOpState(st: Record<string, [number, number, number][]>) {
    for (const [k, arr] of Object.entries(st)) {
      const id = Number(k), s = this.ops.get(id);
      if (!s) continue;
      arr.forEach(([t, flip, hinge], i) => {
        const p = s.parts[i]; if (!p) return;
        if (flip < 0 && p.flip > 0) p.flip = -1;
        if (hinge && !p.hinge) this.handPart(id, i);
        p.t = p.target = p.from = Math.max(0, Math.min(1, t)); this.applyPart(p);
      });
    }
    this.requestRender();
  }
  private applyMotion(s: OpState) { for (const p of s.parts) this.applyPart(p); }
  private applyPart(p: OpPart) {
    const e = ease(p.t);
    const a = new THREE.Vector3(...p.m.axis);
    // a swing hung from the other edge turns the other way to open to the same side
    const hand = p.hinge ? -1 : 1;
    if (p.m.kind === 'swing' || p.m.kind === 'tilt') p.pivot.quaternion.setFromAxisAngle(a, p.m.amount * p.flip * hand * e);
    else if (p.m.kind === 'slide') p.pivot.position.copy(p.base).addScaledVector(a, p.m.amount * p.flip * e);
    else if (p.m.kind === 'gather') { const k = 1 + (p.m.amount - 1) * e; p.pivot.scale.set(1 + (k - 1) * Math.abs(a.x), 1 + (k - 1) * Math.abs(a.y), 1 + (k - 1) * Math.abs(a.z)); }
    p.pivot.updateMatrixWorld(true);
  }
  private stepOps(now: number) {
    let moved = false, done = false;
    for (const s of this.ops.values()) for (const p of s.parts) {
      if (p.t === p.target) continue;
      const k = Math.min(1, (now - p.start) / 650);
      p.t = p.from + (p.target - p.from) * k;
      if (k >= 1) { p.t = p.target; done = true; }
      this.applyPart(p);
      moved = true;
    }
    if (done && this.selectedIds.length) this.select(this.selectedIds);
    return moved;
  }

  /** (re)assigns each element's display material for the colour scheme */
  applyMaterials() {
    this.root.traverse((o: any) => {
      if (!o.isMesh) return;
      const m = this.finishFor(o);
      o.userData.__mat = m;
      o.renderOrder = !Array.isArray(m) && m.transparent ? 2 : 0;
    });
    this.setMode(this.opts.mode);
  }
  setColors(c: BimColors) { this.opts.colors = c; this.applyMaterials(); }

  private buildEdges() {
    if (this.edgesBuilt) return;
    this.edgesBuilt = true;
    this.edges.clear();
    let budget = 1_200_000;
    this.root.traverse((o: any) => {
      if (!o.isMesh || o.userData.__cat === 'IFCSPACE') return;
      const g: THREE.BufferGeometry = o.userData.__ifc ? o.geometry : o.userData.__srcGeom ?? o.geometry;
      const n = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
      if (n > 200_000 || budget - n < 0) return;
      budget -= n;
      this.addEdges(o, g);
    });
  }
  private addEdges(o: THREE.Mesh, g: THREE.BufferGeometry) {
    const eg = creaseEdges(g, 32, 0.0025);
    if (!eg.getAttribute('position').count) return;
    const ls = new THREE.LineSegments(eg, this.edgeMat);
    if (o.userData.__movable) { ls.userData.__src = o; o.add(ls); this.childEdges.push(ls); ls.visible = this.edges.visible; return; }
    ls.matrixAutoUpdate = false;
    ls.matrix.copy(o.matrixWorld);
    ls.userData.__src = o;
    ls.visible = o.visible;
    this.edges.add(ls);
  }

  // ---------------------------------------------------------------- display
  setMode(m: DisplayMode) {
    this.opts.mode = m;
    if (m === 'edges' || m === 'xray' || m === 'realistic') this.buildEdges();
    const realistic = m === 'realistic';
    this.renderer.shadowMap.enabled = realistic;
    this.sun.castShadow = realistic;
    this.renderer.toneMappingExposure = realistic ? 1.08 : 1.0;
    this.hemi.intensity = realistic ? 0.85 : 1.05;
    this.sun.intensity = realistic ? 2.6 : 2.0;
    if (this.ground) this.ground.visible = realistic;
    this.root.traverse((o: any) => {
      if (!o.isMesh) return;
      o.castShadow = realistic && !(o.userData.__mat as any)?.transparent;
      o.receiveShadow = realistic;
      o.material = m === 'xray' ? this.xrayMat : o.userData.__mat;
    });
    for (const mm of this.matCache.values()) { mm.wireframe = m === 'wire'; mm.needsUpdate = true; }
    this.edges.visible = m === 'edges' || m === 'xray' || m === 'realistic';
    for (const l of this.childEdges) l.visible = this.edges.visible;
    this.edgeMat.color.set(m === 'xray' ? (this.opts.bg === 'dark' ? 0xc9d1da : 0x3a4048) : m === 'realistic' ? 0x2a2622 : 0x30353c);
    // realistic: a faint pencil line keeps corners readable without looking like a CAD wireframe
    this.edgeMat.opacity = m === 'xray' ? 0.4 : m === 'realistic' ? 0.16 : 0.42;
    this.applyClip();
    this.requestRender();
  }

  setGrid(on: boolean) {
    this.opts.grid = on;
    this.grid?.removeFromParent();
    this.grid = null;
    if (on && !this.box.isEmpty()) {
      const s = this.box.getSize(new THREE.Vector3());
      const c = this.box.getCenter(new THREE.Vector3());
      const span = Math.max(s.x, s.z) * 2.2 || 10;
      const step = Math.pow(10, Math.floor(Math.log10(span / 10)));
      const div = Math.max(4, Math.min(200, Math.round(span / step)));
      this.grid = new THREE.GridHelper(div * step, div);
      this.grid.position.set(c.x, this.box.min.y - s.y * 0.003, c.z);
      this.updateGridColors();
      this.scene.add(this.grid);
    }
    this.requestRender();
  }
  private updateGridColors() {
    if (!this.grid) return;
    const mat = this.grid.material as THREE.LineBasicMaterial;
    mat.transparent = true;
    mat.opacity = this.opts.bg === 'dark' ? 0.35 : 0.5;
    mat.vertexColors = false;
    mat.color.set(this.opts.bg === 'dark' ? 0x4a5058 : 0x9aa1a9);
    mat.needsUpdate = true;
  }

  // ---------------------------------------------------------------- visibility
  private visibleId(id: number) { return !this.hidden.has(id) && (!this.isolated || this.isolated.has(id)); }
  /** elements to hide; the rest shows (isolation still applies) */
  setHidden(ids: Iterable<number>) { this.hidden = new Set(ids); this.applyVisibility(); }
  get hiddenIds() { return this.hidden; }
  /** show only these elements, or everything again with null */
  setIsolated(ids: Iterable<number> | null) { this.isolated = ids ? new Set(ids) : null; this.applyVisibility(); }
  get isolatedIds() { return this.isolated; }
  private applyVisibility() {
    const ifcDirty = new Set<THREE.Mesh>();
    this.root.traverse((o: any) => {
      if (!o.isMesh) return;
      if (!o.userData.__ifc) { o.visible = this.visibleId(o.userData.__eid); return; }
      const all: Uint16Array | Uint32Array = o.userData.__idxAll;
      const ea = o.geometry.getAttribute('eid').array as Uint32Array;
      let keepAll = true;
      for (let i = 0; i < all.length && keepAll; i += 3) if (!this.visibleId(ea[all[i]])) keepAll = false;
      const cur = o.geometry.index.array;
      if (keepAll) { if (cur !== all) { o.geometry.setIndex(new THREE.BufferAttribute(all, 1)); ifcDirty.add(o); } o.visible = true; return; }
      const kept: number[] = [];
      for (let i = 0; i < all.length; i += 3) if (this.visibleId(ea[all[i]])) kept.push(all[i], all[i + 1], all[i + 2]);
      o.geometry.setIndex(kept.length ? kept : [0, 0, 0]);
      o.visible = kept.length > 0;
      ifcDirty.add(o);
    });
    for (const e of [...this.edges.children]) {
      const src = e.userData.__src as THREE.Mesh;
      if (ifcDirty.has(src)) { e.removeFromParent(); (e as any).geometry.dispose(); }
      else e.visible = src.visible;
    }
    if (this.edgesBuilt) for (const m of ifcDirty) if (m.visible) this.addEdges(m, m.geometry);
    if (this.selectedIds.length) this.select(this.selectedIds.filter((id) => this.visibleId(id)));
    this.requestRender();
  }

  // ---------------------------------------------------------------- camera
  private animateTo(pos: THREE.Vector3, target: THREE.Vector3, ms = 450) {
    if (ms <= 0) {
      this.anim = null;
      this.camera.position.copy(pos); this.controls.target.copy(target); this.camera.lookAt(target); this.controls.update(); this.requestRender();
      return;
    }
    this.anim = { p0: this.camera.position.clone(), p1: pos.clone(), t0: this.controls.target.clone(), t1: target.clone(), start: performance.now(), ms };
    this.requestRender();
  }
  private distFor(box: THREE.Box3) {
    const size = box.getSize(new THREE.Vector3());
    const r = Math.max(size.length() * 0.5, 1e-3);
    const vf = (this.camera.fov * Math.PI) / 180;
    const hf = 2 * Math.atan(Math.tan(vf / 2) * this.camera.aspect);
    return (r / Math.sin(Math.min(vf, hf) / 2)) * 0.9;
  }

  setView(v: ViewName, animate = true) {
    const box = this.visibleBox();
    const c = box.getCenter(new THREE.Vector3());
    const d = new THREE.Vector3(...VIEW_DIRS[v]).normalize();
    this.camera.up.set(0, 1, 0);
    this.animateTo(c.clone().addScaledVector(d, this.distFor(box)), c, animate ? 520 : 0);
  }
  /** fit everything shown, or the selected element, keeping the current direction */
  fit(selectionOnly = false) {
    const box = selectionOnly && this.selectedIds.length ? this.idsBox(this.selectedIds) : this.visibleBox();
    this.fitBox(box);
  }
  fitIds(ids: number[]) { this.fitBox(this.idsBox(ids)); }
  private fitBox(box: THREE.Box3) {
    if (box.isEmpty()) box = this.visibleBox();
    const c = box.getCenter(new THREE.Vector3());
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.animateTo(c.clone().addScaledVector(dir, this.distFor(box)), c);
  }
  private idsBox(ids: number[]) { const b = new THREE.Box3(); for (const id of ids) b.union(this.elementBox(id)); return b; }
  get hasSelection() { return this.selectedIds.length > 0; }
  private visibleBox() {
    const b = new THREE.Box3();
    for (const id of this.elMeshes.keys()) {
      if (!this.visibleId(id) || this.elCat.get(id) === 'IFCSPACE') continue;
      const ms = this.elMeshes.get(id)!;
      if (ms.length === 1 && !ms[0].userData.__ifc) b.union(new THREE.Box3().setFromObject(ms[0]));
    }
    // IFC buckets: whole visible buckets
    this.root.traverse((o: any) => { if (o.isMesh && o.userData.__ifc && o.visible && o.userData.__cat !== 'IFCSPACE') { o.geometry.computeBoundingBox(); b.union(o.geometry.boundingBox!.clone().applyMatrix4(o.matrixWorld)); } });
    return b.isEmpty() ? this.box.clone() : b;
  }
  /** camera orientation for the view cube (column-major 4x4) */
  viewRotation() { this.camera.updateMatrixWorld(); return this.camera.matrixWorldInverse.elements; }

  // ---------------------------------------------------------------- input
  private onDown = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (this.walk.on && e.isPrimary) this.walk.drag = { x: e.clientX, y: e.clientY };
    if (this.zwOn && e.isPrimary && !this.zw) {
      const r = this.host.getBoundingClientRect();
      const el = document.createElement('div');
      el.className = 'zw-rect';
      this.host.appendChild(el);
      this.zw = { x0: e.clientX - r.left, y0: e.clientY - r.top, el };
    }
  };
  private onMove = (e: PointerEvent) => {
    if (this.walk.on && this.walk.drag && e.isPrimary) {
      const w = this.walk, dx = e.clientX - w.drag!.x, dy = e.clientY - w.drag!.y;
      w.drag = { x: e.clientX, y: e.clientY };
      w.yaw += dx * 0.0045; w.pitch = Math.max(-1.2, Math.min(1.2, w.pitch + dy * 0.0035));
      this.applyWalkCamera();
      return;
    }
    if (!this.zw) return;
    const r = this.host.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    Object.assign(this.zw.el.style, { left: `${Math.min(x, this.zw.x0)}px`, top: `${Math.min(y, this.zw.y0)}px`, width: `${Math.abs(x - this.zw.x0)}px`, height: `${Math.abs(y - this.zw.y0)}px` });
  };
  private onUp = (e: PointerEvent) => {
    const d = this.down;
    this.down = null;
    this.walk.drag = null;
    if (this.walk.on) {
      // a tap on a floor walks there
      if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6 && performance.now() - d.t < 400) {
        const hit = this.pick(e.clientX, e.clientY);
        if (hit && hit.point.y < this.camera.position.y - 0.6) this.walkTo(hit.point);
        else this.onTap?.(hit);
      }
      return;
    }
    if (this.walkPick !== null) {
      // choosing where the walk starts: a tap on the plan drops the walker there
      if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8 && performance.now() - d.t < 500) {
        const hit = this.pick(e.clientX, e.clientY);
        if (hit) this.startWalkAt(hit.point, this.walkPick);
      }
      return;
    }
    if (this.zw) {
      const r = this.host.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const w = Math.abs(x - this.zw.x0), h = Math.abs(y - this.zw.y0);
      const z0 = this.zw;
      z0.el.remove();
      this.zw = null;
      if (w > 12 && h > 12) this.zoomToRect((x + z0.x0) / 2, (y + z0.y0) / 2, w, h);
      this.zoomWindow = false;
      this.onZoomWindowEnd?.();
      return;
    }
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 500) return;
    const now = performance.now();
    if (now - this.lastTap < 300) {
      // double tap: orbit around that point and move in
      this.lastTap = 0;
      const hit = this.pick(e.clientX, e.clientY);
      if (hit) {
        const dir = this.camera.position.clone().sub(this.controls.target);
        this.animateTo(hit.point.clone().add(dir.multiplyScalar(0.55)), hit.point);
      }
      return;
    }
    this.lastTap = now;
    this.onTap?.(this.pick(e.clientX, e.clientY));
  };
  /** zoom so the screen rectangle (centre cx,cy and size w,h in css px) fills the view */
  zoomToRect(cx: number, cy: number, w: number, h: number) {
    const r = this.host.getBoundingClientRect();
    const hit = this.pick(r.left + cx, r.top + cy);
    const dir = this.camera.position.clone().sub(this.controls.target);
    let target: THREE.Vector3;
    if (hit) target = hit.point;
    else {
      const ndc = new THREE.Vector2((cx / r.width) * 2 - 1, -(cy / r.height) * 2 + 1);
      const rc = new THREE.Raycaster();
      rc.setFromCamera(ndc, this.camera);
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(dir.clone().normalize(), this.controls.target);
      target = rc.ray.intersectPlane(plane, new THREE.Vector3()) ?? this.controls.target.clone();
    }
    const k = Math.max(0.03, Math.min(1, Math.max(w / r.width, h / r.height)));
    const dist = target.distanceTo(this.camera.position) * k;
    this.animateTo(target.clone().add(dir.normalize().multiplyScalar(dist)), target);
  }

  setClip(axis: 'x' | 'y' | 'z', lo: number, hi: number) {
    this.clip[axis] = [Math.min(lo, hi), Math.max(lo, hi)];
    this.applyClip();
  }
  /** section box around these elements (Revit's "Selection Box"), with a little room around them */
  sectionBoxIds(ids: number[], padRel = 0.04) {
    const u = new THREE.Box3();
    for (const id of ids) u.union(this.elementBox(id));
    if (u.isEmpty()) return null;
    const b = this.box;
    const pad = u.getSize(new THREE.Vector3()).length() * padRel + 0.05;
    for (const a of ['x', 'y', 'z'] as const) {
      const span = b.max[a] - b.min[a] || 1;
      this.clip[a] = [Math.max(0, (u.min[a] - pad - b.min[a]) / span), Math.min(1, (u.max[a] + pad - b.min[a]) / span)];
    }
    this.applyClip();
    return { x: [...this.clip.x], y: [...this.clip.y], z: [...this.clip.z] } as Record<'x' | 'y' | 'z', [number, number]>;
  }
  resetClip() { this.clip = { x: [0, 1], y: [0, 1], z: [0, 1] }; this.applyClip(); }
  get clipActive() { return (['x', 'y', 'z'] as const).some((a) => this.clip[a][0] > 0.001 || this.clip[a][1] < 0.999); }
  private applyClip() {
    const b = this.box;
    const axes: ('x' | 'y' | 'z')[] = ['x', 'y', 'z'];
    axes.forEach((a, i) => {
      const lo = b.min[a] + (b.max[a] - b.min[a]) * this.clip[a][0];
      const hi = b.min[a] + (b.max[a] - b.min[a]) * this.clip[a][1];
      const n = new THREE.Vector3(); n[a] = 1;
      this.planes[i * 2].set(n.clone(), -lo + 1e-6);
      this.planes[i * 2 + 1].set(n.clone().negate(), hi + 1e-6);
    });
    this.renderer.clippingPlanes = this.clipActive ? this.planes : [];
    this.requestRender();
  }

  // ---------------------------------------------------------------- picking
  pick(cx: number, cy: number): PickResult3D | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, this.camera);
    const hits = rc.intersectObjects(this.root.children, true).filter((h) => {
      let p: THREE.Object3D | null = h.object;
      while (p) { if (!p.visible) return false; p = p.parent; }
      const pt = h.point;
      return this.renderer.clippingPlanes.every((pl) => pl.distanceToPoint(pt) >= -1e-6);
    });
    const h = hits[0];
    if (!h) return null;
    const o = h.object as THREE.Mesh;
    let eid: number = o.userData.__eid;
    if (o.userData.__ifc && h.face) eid = o.geometry.getAttribute('eid').getX(h.face.a);
    const info: Record<string, string> = {};
    let n: THREE.Object3D | null = o;
    const ud: any = {};
    while (n && n !== this.root) { for (const [k, v] of Object.entries(n.userData ?? {})) if (!k.startsWith('__') && ud[k] === undefined) ud[k] = v; n = n.parent; }
    for (const [k, v] of Object.entries(ud)) {
      if (v === null || v === undefined) continue;
      if (typeof v === 'object') { try { info[k] = JSON.stringify(v).slice(0, 200); } catch {} }
      else info[k] = String(v);
    }
    if (o.name) info.name ??= o.name;
    info.category ??= categoryLabel(o.userData.__cat ?? '', 'en');
    const f = o.userData.__file;
    if (f?.name && !/^Category /.test(f.name)) info.material ??= f.name;
    return { object: o, point: h.point.clone(), eid, info };
  }

  /** overall size of an element in metres: x, y (up) and z */
  elementSize(id: number) { return this.elementBox(id).getSize(new THREE.Vector3()); }
  /** material name the model gives an element */
  elementMaterial(id: number) { const m = this.elMeshes.get(id)?.[0]; const n = m?.userData.__file?.name as string | undefined; return n && !/^Category /.test(n) ? n : undefined; }

  /** highlight these elements (an empty list clears) */
  select(ids: number[] | null) {
    this.selectedIds = ids ? [...ids] : [];
    if (this.overlay) { this.overlay.removeFromParent(); this.overlay.geometry.dispose(); this.overlay = null; }
    if (!this.selectedIds.length) { this.requestRender(); return; }
    const want = new Set(this.selectedIds);
    const pos: number[] = [], nor: number[] = [];
    const v = new THREE.Vector3(), nm = new THREE.Matrix3();
    const done = new Set<THREE.Mesh>();
    for (const id of this.selectedIds) for (const m of this.elMeshes.get(id) ?? []) {
      if (done.has(m)) continue;
      done.add(m);
      const g = m.geometry, p = g.getAttribute('position'), nn = g.getAttribute('normal');
      const idx = m.userData.__ifc ? m.userData.__idxAll : g.index?.array;
      const ea = m.userData.__ifc ? g.getAttribute('eid') : null;
      nm.getNormalMatrix(m.matrixWorld);
      const count = idx ? idx.length : p.count;
      for (let i = 0; i < count; i += 3) {
        const a = idx ? idx[i] : i;
        if (ea && !want.has(ea.getX(a))) continue;
        for (let k = 0; k < 3; k++) {
          const vi = idx ? idx[i + k] : i + k;
          v.fromBufferAttribute(p, vi).applyMatrix4(m.matrixWorld); pos.push(v.x, v.y, v.z);
          if (nn) { v.fromBufferAttribute(nn, vi).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z); }
        }
      }
    }
    if (!pos.length) { this.requestRender(); return; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (nor.length === pos.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); else g.computeVertexNormals();
    this.overlay = new THREE.Mesh(g, this.highlightMat);
    this.overlay.renderOrder = 5;
    this.scene.add(this.overlay);
    this.requestRender();
  }
  get selection() { return this.selectedIds; }

  // ---------------------------------------------------------------- measuring
  addMeasurePoint(p: THREE.Vector3) {
    this.measurePts.push(p.clone());
    const dot = new THREE.Mesh(new THREE.SphereGeometry(this.box.getSize(new THREE.Vector3()).length() / 400, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffd166, depthTest: false }));
    dot.position.copy(p);
    dot.renderOrder = 10;
    this.measureGroup.add(dot);
    if (this.measurePts.length % 2 === 0) {
      const [a, b] = this.measurePts.slice(-2);
      const g = new THREE.BufferGeometry().setFromPoints([a, b]);
      const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffd166, depthTest: false }));
      l.renderOrder = 10;
      this.measureGroup.add(l);
      this.labels.push({ pos: a.clone().add(b).multiplyScalar(0.5), text: `${a.distanceTo(b).toFixed(3)} m` });
    }
    this.requestRender();
  }
  clearMeasure() { this.measurePts = []; this.labels = []; this.measureGroup.clear(); this.requestRender(); }

  project(p: THREE.Vector3) {
    const v = p.clone().project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: (v.x + 1) / 2 * r.width, y: (1 - v.y) / 2 * r.height, visible: v.z < 1 };
  }

  snapshot(): HTMLCanvasElement {
    this.renderer.render(this.scene, this.camera);
    const src = this.renderer.domElement;
    const c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    c.getContext('2d')!.drawImage(src, 0, 0);
    return c;
  }
}

/** a non-indexed copy of some triangles, sorted by role into one draw group per role, moved by -origin */
function buildRoleGeometry(g: THREE.BufferGeometry, tris: number[], triRole: Role[], origin?: [number, number, number], pre?: THREE.Matrix4) {
  if (pre) {
    // turn the source once, then build from the turned copy
    const c = g.clone();
    c.applyMatrix4(pre);
    return buildRoleGeometry(c, tris, triRole, origin);
  }
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), idx = g.index;
  const order = [...tris].sort((a, b) => ROLES.indexOf(triRole[a]) - ROLES.indexOf(triRole[b]));
  const P = new Float32Array(order.length * 9), N = nor ? new Float32Array(order.length * 9) : null;
  const ox = origin?.[0] ?? 0, oy = origin?.[1] ?? 0, oz = origin?.[2] ?? 0;
  const roles: Role[] = [];
  const out = new THREE.BufferGeometry();
  let gStart = 0, cur: Role | null = null;
  order.forEach((t, i) => {
    const r = triRole[t];
    if (r !== cur) { if (cur !== null) out.addGroup(gStart * 3, (i - gStart) * 3, roles.length - 1); cur = r; gStart = i; roles.push(r); }
    for (let k = 0; k < 3; k++) {
      const v = idx ? idx.getX(t * 3 + k) : t * 3 + k;
      const o = i * 9 + k * 3;
      P[o] = pos.getX(v) - ox; P[o + 1] = pos.getY(v) - oy; P[o + 2] = pos.getZ(v) - oz;
      if (N) { N[o] = nor.getX(v); N[o + 1] = nor.getY(v); N[o + 2] = nor.getZ(v); }
    }
  });
  if (cur !== null) out.addGroup(gStart * 3, (order.length - gStart) * 3, roles.length - 1);
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  if (N) out.setAttribute('normal', new THREE.BufferAttribute(N, 3)); else out.computeVertexNormals();
  out.computeBoundingBox(); out.computeBoundingSphere();
  return { geom: out, roles };
}
