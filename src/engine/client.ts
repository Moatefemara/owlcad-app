import type { CadScene, CadLayout } from './cad/types';
import type { StyleResult } from './cad/styles';

export type Progress = (pct: number, stage: string) => void;

class RpcWorker {
  private w: Worker;
  private seq = 1;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void; progress?: Progress; done: string }>();
  constructor(factory: () => Worker) {
    this.w = factory();
    this.w.onmessage = (ev) => {
      const m = ev.data;
      const p = this.pending.get(m.id);
      if (!p) return;
      if (m.type === 'progress') { p.progress?.(m.pct, m.stage); return; }
      this.pending.delete(m.id);
      if (m.type === 'error') p.reject(new Error(m.message));
      else p.resolve(m);
    };
    this.w.onerror = (e) => {
      for (const p of this.pending.values()) p.reject(new Error(e.message || 'worker crashed'));
      this.pending.clear();
    };
  }
  call(msg: any, transfer: Transferable[] = [], progress?: Progress): Promise<any> {
    const id = this.seq++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, progress, done: '' });
      this.w.postMessage({ ...msg, id }, transfer);
    });
  }
  terminate() { this.w.terminate(); }
}

let cad: RpcWorker | null = null;
const cadWorker = () => (cad ??= new RpcWorker(() => new Worker(new URL('./cad/cad.worker.ts', import.meta.url), { type: 'module' })));

export async function openCad(buffer: ArrayBuffer, name: string, background: [number, number, number], progress?: Progress): Promise<CadScene> {
  const r = await cadWorker().call({ type: 'open', buffer, name, background, fontBase: shxBase() }, [buffer], progress);
  return r.scene as CadScene;
}
export async function pickCad(x: number, y: number, tolerance: number) {
  return cadWorker().call({ type: 'pick', x, y, tolerance });
}
export async function cadStyles(): Promise<StyleResult> {
  const r = await cadWorker().call({ type: 'styles' });
  return r.styles as StyleResult;
}
export async function cadLayout(model: number, name: string, background: [number, number, number]): Promise<CadLayout> {
  const r = await cadWorker().call({ type: 'layout', model, name, background });
  return r.layout as CadLayout;
}
export async function cadXref(buffer: ArrayBuffer, name: string, background: [number, number, number]): Promise<CadScene> {
  const r = await cadWorker().call({ type: 'xref', buffer, name, background }, [buffer]);
  return r.scene as CadScene;
}
export async function cadEdit(ops: import('./cad/edit').EditOp[], add: import('./cad/edit').EditOpIn | null, progress?: Progress): Promise<{ scene: CadScene; ops: import('./cad/edit').EditOp[] }> {
  const r = await cadWorker().call({ type: 'edit', ops, add, model: 0 }, [], progress);
  return { scene: r.scene, ops: r.ops };
}
export async function cadEnts(indexes: number[]): Promise<any[]> {
  const r = await cadWorker().call({ type: 'ent', indexes, model: 0 });
  return r.ents;
}
export async function cadQProps(): Promise<Record<string, string[]>> {
  const r = await cadWorker().call({ type: 'qprops', model: 0 });
  return r.cols;
}
export async function cadToDxf(extra?: { blocks: any[]; entities: any[] }): Promise<Uint8Array> {
  const r = await cadWorker().call({ type: 'toDxf', extra, model: 0 });
  return r.bytes;
}
export function resetCadWorker() {
  cad?.terminate();
  cad = null;
}

// ---- IFC --------------------------------------------------------------
let ifc: RpcWorker | null = null;
const ifcWorker = () => (ifc ??= new RpcWorker(() => new Worker(new URL('./bim/ifc.worker.ts', import.meta.url), { type: 'module' })));
export async function openIfc(buffer: ArrayBuffer, progress?: Progress) {
  return ifcWorker().call({ type: 'open', buffer }, [buffer], progress);
}
export async function ifcProps(eid: number) {
  return ifcWorker().call({ type: 'props', eid });
}

// ---- RVT (rvt-rs reader, classic worker) -------------------------------
export interface RvtResult {
  glb: ArrayBuffer;
  header: Record<string, any>;
  scene: any;
  ifcTypes: any;
  bim?: import('../viewer3d/bimIndex').RvtBim;
  elementCount: number;
  storeyCount: number;
  warnings: string[];
  elapsedMs: number;
  /** saved family/instance parameters by ElementId: [name|builtinId, isType, storage, value, targetName, targetFamily, siValue, siUnit] */
  params?: import('../viewer3d/bimIndex').RvtParams | null;
}
export function openRvt(buffer: ArrayBuffer, progress?: Progress): Promise<RvtResult> {
  const base = new URL(import.meta.env.BASE_URL, window.location.href);
  const w = new Worker(new URL('engines/rvt/rvt-worker.js', base));
  const wasmUrl = new URL('engines/rvt/rvt_bg.wasm', base).href;
  return new Promise((resolve, reject) => {
    let done: any = null, timer: any;
    w.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === 'PROGRESS') progress?.(m.percent, m.message);
      else if (m.type === 'DONE') {
        // the family parameters follow in a second message; the model opens without them if they take too long
        done = m;
        progress?.(98, 'Reading family parameters and materials...');
        timer = setTimeout(() => { w.terminate(); resolve(done); }, 45000);
      } else if (m.type === 'PARAMS') { clearTimeout(timer); w.terminate(); resolve({ ...done, params: m.params ?? null }); }
      else if (m.type === 'ERROR') { w.terminate(); if (done) resolve(done); else reject(new Error(m.message)); }
    };
    w.onerror = (e) => { w.terminate(); clearTimeout(timer); if (done) resolve(done); else reject(new Error(e.message || 'rvt worker failed')); };
    w.postMessage({ type: 'DECODE_RVT', requestId: 1, buffer, wasmUrl, mode: 'geometry' }, [buffer]);
  });
}

/** where the built-in SHX fonts are served (public/fonts/shx) */
function shxBase(): string {
  try { return new URL('fonts/shx/', document.baseURI).href; } catch { return ''; }
}
