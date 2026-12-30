/**
 * Surface look from the material's own name: tiles show their joints at the size the name gives
 * (MJ - Wall ceramic 300x600 → 300 × 600 mm tiles), wood shows a grain and stone a soft veining.
 * The pattern is laid in world metres from the face's direction, so it needs no texture
 * coordinates in the file and keeps its true size on every wall and floor. The material's own
 * colour stays; the pattern only lightens and darkens it.
 */
import * as THREE from 'three';

export type Look = { kind: 'tile'; w: number; h: number } | { kind: 'wood' } | { kind: 'stone' };

export function lookForName(name: string): Look | null {
  const n = name.toLowerCase();
  if (/glass|glazing|mirror|screen|led|diffuser|metal|steel|alumin|chrome|handle|paint|kemazet|plaster|gypsum|fabric|upholster|bedding|curtain|default/.test(n)) return null;
  const size = n.match(/(\d{2,4})\s*[x×*]\s*(\d{2,4})/);
  if (/tile|ceramic|porcelain tile|mosaic|سيراميك|بورسلين/.test(n) || (size && /porcelain|granite|marble|stone/.test(n))) {
    let w = size ? +size[1] : 600, h = size ? +size[2] : 600;
    // mm unless the numbers read as cm
    if (w <= 120 && h <= 120) { w *= 10; h *= 10; }
    return { kind: 'tile', w: w / 1000, h: h / 1000 };
  }
  if (/oak|timber|wood|veneer|walnut|pine|parquet|خشب/.test(n) && !/carcass|board/.test(n)) return { kind: 'wood' };
  if (/marble|granite|stone|worktop|terrazzo|رخام|جرانيت/.test(n)) return { kind: 'stone' };
  return null;
}

const texCache = new Map<string, THREE.Texture>();
function canvasTex(key: string, draw: (c: CanvasRenderingContext2D, s: number) => void): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  let t = texCache.get(key);
  if (t) return t;
  const s = 256, cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const c = cv.getContext('2d');
  if (!c) return null;
  c.fillStyle = 'rgb(128,128,128)'; c.fillRect(0, 0, s, s);
  draw(c, s);
  t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}
// a small fixed random so the pattern is the same every time
const rnd = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

function tileTex() {
  return canvasTex('tile', (c, s) => {
    // a faint unevenness inside the tile, then the joint around it
    const r = rnd(7);
    for (let i = 0; i < 900; i++) { const v = 120 + r() * 16; c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(r() * s, r() * s, 3, 3); }
    // the joint reads as a line at phone distance, so it is drawn wider than a real 3 mm joint
    c.fillStyle = 'rgb(28,28,28)';
    const j = 6;
    c.fillRect(0, 0, s, j); c.fillRect(0, 0, j, s);
    c.fillStyle = 'rgb(156,156,156)'; c.fillRect(0, j, s, 2); c.fillRect(j, 0, 2, s);
  });
}
function woodTex() {
  return canvasTex('wood', (c, s) => {
    const r = rnd(11);
    for (let y = 0; y < s; y++) {
      const v = 128 + Math.sin(y * 0.21 + Math.sin(y * 0.047) * 4) * 24 + (r() - 0.5) * 14;
      c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(0, y, s, 1);
    }
    for (let i = 0; i < 40; i++) { const y = r() * s, v = 100 + r() * 20; c.fillStyle = `rgba(${v},${v},${v},0.5)`; c.fillRect(0, y, s, 1); }
  });
}
function stoneTex() {
  return canvasTex('stone', (c, s) => {
    const r = rnd(23);
    for (let i = 0; i < 2600; i++) { const v = 112 + r() * 34; c.fillStyle = `rgb(${v},${v},${v})`; c.fillRect(r() * s, r() * s, 2, 2); }
    c.strokeStyle = 'rgba(95,95,95,0.55)'; c.lineWidth = 1.2;
    for (let k = 0; k < 5; k++) { c.beginPath(); let x = r() * s, y = 0; c.moveTo(x, y); while (y < s) { x += (r() - 0.5) * 18; y += 8 + r() * 10; c.lineTo(x, y); } c.stroke(); }
  });
}

export const lookKey = (l: Look | null) => (!l ? '' : l.kind === 'tile' ? `tile${l.w.toFixed(3)}x${l.h.toFixed(3)}` : l.kind);

/** lays the look on a material; returns false where it can't (no canvas) */
export function applyLook(m: THREE.MeshStandardMaterial, l: Look): boolean {
  const tex = l.kind === 'tile' ? tileTex() : l.kind === 'wood' ? woodTex() : stoneTex();
  if (!tex) return false;
  // pattern size in metres along the face, and how strongly it shows
  const scale = l.kind === 'tile' ? new THREE.Vector2(l.w, l.h) : l.kind === 'wood' ? new THREE.Vector2(1.6, 0.42) : new THREE.Vector2(0.9, 0.9);
  const amount = l.kind === 'tile' ? 0.5 : l.kind === 'wood' ? 0.7 : 0.45;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tLook = { value: tex };
    sh.uniforms.uLookScale = { value: scale };
    sh.uniforms.uLookAmt = { value: amount };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLookP;\nvarying vec3 vLookN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLookP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvLookN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLookP;\nvarying vec3 vLookN;\nuniform sampler2D tLook;\nuniform vec2 uLookScale;\nuniform float uLookAmt;')
      .replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 an = abs(vLookN);
    // floors and ceilings take x/z, walls take their run and the height (y up)
    vec2 lp = an.y > max(an.x, an.z) ? vLookP.xz : (an.x > an.z ? vLookP.zy : vLookP.xy);
    float lt = texture2D(tLook, lp / uLookScale).r;
    diffuseColor.rgb *= clamp(1.0 + (lt - 0.5) * 2.0 * uLookAmt, 0.55, 1.3);
  }`);
  };
  m.customProgramCacheKey = () => `look-${lookKey(l)}`;
  return true;
}
