/// <reference lib="webworker" />
import { IfcAPI } from 'web-ifc';
import wasmUrl from 'web-ifc/web-ifc.wasm?url';

let api: IfcAPI | null = null;
let modelID = -1;
const post = (m: any, t?: Transferable[]) => (self as unknown as Worker).postMessage(m, t ?? []);

async function ensure() {
  if (api) return api;
  const a = new IfcAPI();
  await a.Init((path: string) => (path.endsWith('.wasm') ? new URL(wasmUrl, self.location.href).href : path), true);
  api = a;
  return a;
}

class F32 { a = new Float32Array(1024); n = 0; push3(x: number, y: number, z: number) { if (this.n + 3 > this.a.length) { const b = new Float32Array(this.a.length * 2); b.set(this.a); this.a = b; } this.a[this.n++] = x; this.a[this.n++] = y; this.a[this.n++] = z; } out() { return this.a.slice(0, this.n); } }
class U32 { a = new Uint32Array(1024); n = 0; push(x: number) { if (this.n + 1 > this.a.length) { const b = new Uint32Array(this.a.length * 2); b.set(this.a); this.a = b; } this.a[this.n++] = x; } out() { return this.a.slice(0, this.n); } }
interface Bucket { pos: F32; nor: F32; idx: U32; eid: U32; color: [number, number, number, number]; type: string }

self.onmessage = async (ev: MessageEvent) => {
  const msg = ev.data;
  const id = msg.id;
  try {
    const a = await ensure();
    if (msg.type === 'open') {
      if (modelID >= 0) { a.CloseModel(modelID); modelID = -1; }
      post({ id, type: 'progress', pct: 10, stage: 'read' });
      modelID = a.OpenModel(new Uint8Array(msg.buffer), { COORDINATE_TO_ORIGIN: true });
      const buckets = new Map<string, Bucket>();
      const elements: Record<number, { type: string; name: string }> = {};
      const typeName = (eid: number) => {
        try { return a.GetNameFromTypeCode(a.GetLineType(modelID, eid)) || 'IFCPRODUCT'; } catch { return 'IFCPRODUCT'; }
      };
      let count = 0;
      a.StreamAllMeshes(modelID, (mesh: any, index: number, total: number) => {
        const eid = mesh.expressID;
        const tname = typeName(eid);
        if (!elements[eid]) {
          let name = '';
          try { const line: any = a.GetLine(modelID, eid, false); name = line?.Name?.value ?? line?.LongName?.value ?? ''; } catch {}
          elements[eid] = { type: tname, name };
        }
        const geoms = mesh.geometries;
        for (let g = 0; g < geoms.size(); g++) {
          const pg = geoms.get(g);
          const geom = a.GetGeometry(modelID, pg.geometryExpressID);
          const v = a.GetVertexArray(geom.GetVertexData(), geom.GetVertexDataSize());
          const ix = a.GetIndexArray(geom.GetIndexData(), geom.GetIndexDataSize());
          const c = pg.color;
          const key = `${tname}|${c.x.toFixed(3)},${c.y.toFixed(3)},${c.z.toFixed(3)},${c.w.toFixed(3)}`;
          let b = buckets.get(key);
          if (!b) buckets.set(key, (b = { pos: new F32(), nor: new F32(), idx: new U32(), eid: new U32(), color: [c.x, c.y, c.z, c.w], type: tname }));
          const m = pg.flatTransformation as number[];
          const base = b.pos.n / 3;
          for (let i = 0; i < v.length; i += 6) {
            const x = v[i], y = v[i + 1], z = v[i + 2];
            b.pos.push3(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
            const nx = v[i + 3], ny = v[i + 4], nz = v[i + 5];
            b.nor.push3(m[0] * nx + m[4] * ny + m[8] * nz, m[1] * nx + m[5] * ny + m[9] * nz, m[2] * nx + m[6] * ny + m[10] * nz);
            b.eid.push(eid);
          }
          for (let i = 0; i < ix.length; i++) b.idx.push(base + ix[i]);
          geom.delete?.();
        }
        count++;
        if (total && index % 50 === 0) post({ id, type: 'progress', pct: 10 + Math.round((85 * index) / total), stage: 'geometry' });
      });
      const out: any[] = [];
      const transfer: Transferable[] = [];
      for (const b of buckets.values()) {
        const pos = b.pos.out(), nor = b.nor.out();
        const idx32 = b.idx.out();
        const idx = pos.length / 3 > 65535 ? idx32 : Uint16Array.from(idx32);
        const eid = b.eid.out();
        out.push({ pos, nor, idx, eid, color: b.color, type: b.type });
        transfer.push(pos.buffer, nor.buffer, idx.buffer, eid.buffer);
      }
      let schema = '';
      try { schema = a.GetModelSchema(modelID); } catch {}
      post({ id, type: 'model', buckets: out, elements, count, schema }, transfer);
    } else if (msg.type === 'props') {
      const eid = msg.eid as number;
      const line: any = a.GetLine(modelID, eid, true);
      const flat: Record<string, string> = {};
      const val = (v: any) => (v && typeof v === 'object' && 'value' in v ? v.value : v);
      for (const k of Object.keys(line ?? {})) {
        const v = val(line[k]);
        if (v === null || v === undefined || typeof v === 'object' || k === 'type') continue;
        flat[k] = String(v);
      }
      const psets: Record<string, Record<string, string>> = {};
      try {
        const sets: any[] = await (a as any).properties.getPropertySets(modelID, eid, true);
        for (const s of sets ?? []) {
          const name = val(s.Name) ?? 'Pset';
          const rec: Record<string, string> = {};
          for (const p of s.HasProperties ?? s.Quantities ?? []) {
            const pn = val(p?.Name);
            const pv = val(p?.NominalValue) ?? val(p?.LengthValue) ?? val(p?.AreaValue) ?? val(p?.VolumeValue) ?? val(p?.CountValue);
            if (pn !== undefined && pv !== undefined) rec[String(pn)] = String(pv);
          }
          psets[String(name)] = rec;
        }
      } catch {}
      post({ id, type: 'props', attrs: flat, psets });
    }
  } catch (e: any) {
    post({ id, type: 'error', message: e?.message ?? String(e) });
  }
};
