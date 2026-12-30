export interface CadLayer {
  name: string;
  color: [number, number, number];
  visible: boolean;
  frozen: boolean;
  segStart: number;
  segCount: number;
  triStart: number;
  triCount: number;
  textCount: number;
  /** hatch pattern lines at the end of the layer's segments, and solid hatch fill at the end of its triangles (vertices) */
  hatchSegs?: number;
  hatchTris?: number;
}

export interface CadText {
  /** anchor, relative to scene origin */
  x: number;
  y: number;
  /** cap height in drawing units */
  h: number;
  /** radians */
  rot: number;
  lines: string[];
  /** 0 left, 1 centre, 2 right */
  ha: number;
  /** 0 baseline, 1 bottom, 2 middle, 3 top */
  va: number;
  wf: number;
  boxW: number;
  color: number;
  layer: number;
  mtext: boolean;
  ls: number;
  /** index of the model entity that owns the text (-1 unknown) */
  ent?: number;
  /** drawn with the drawing's own SHX font: segments x0,y0,x1,y1… in units of h, relative to the anchor (rotation not applied) */
  shx?: Float32Array;
  /** drawn extent of those segments along the baseline, in units of h */
  shxX?: [number, number];
}

export interface CadScene {
  kind: '2d';
  name: string;
  format: string;
  version: string;
  units: string;
  metersPerUnit: number | null;
  /** unit the drawing really seems to use when it differs from the header (door swings, text sizes) */
  unitGuess?: string | null;
  origin: [number, number];
  /** x1,y1,x2,y2 per segment relative to origin, grouped by layer */
  segs: Float32Array;
  /** rgb of both ends, 6 bytes per segment */
  segColors: Uint8Array;
  /** item index per segment (0xffffffff = annotation / hatch, no snap) */
  segItems: Uint32Array;
  itemKind: Uint8Array;
  kindNames: string[];
  /** model entity index per item (the outermost insert for block content) */
  itemEnt?: Uint32Array;
  /** entities drawn only as fills/outlines (hatch, solid, dimension…): ent, minX, minY, maxX, maxY, … */
  entBoxes?: Float64Array;
  /** xy per vertex, triangles, grouped by layer */
  triPos: Float32Array;
  triColors: Uint8Array;
  texts: CadText[];
  layers: CadLayer[];
  extents: { minX: number; minY: number; maxX: number; maxY: number };
  stats: { entities: number; kinds: Record<string, number>; segments: number; triangles: number; texts: number; ms: number };
  warnings: string[];
  models: string[];
  /** raster images (frames; the picture is attached by the user) */
  images: CadImage[];
  /** external references found in the drawing */
  xrefs: CadXref[];
  /** paper-space layouts that have something to show */
  layouts: CadLayoutInfo[];
  /** model index this scene was built from */
  model: number;
  /** dimension styles of the drawing (DIMSTYLE table, or measured from its dimensions) */
  dimStyles?: import('./dimStyles').FileDimStyleRec[];
  /** text styles that hold Arabic written in an old non-Unicode font, and how they were read */
  textStyles?: CadTextStyleInfo[];
}

export interface CadTextStyleInfo {
  name: string;
  font: string;
  /** texts in this style */
  count: number;
  /** of those, read back as Arabic from an old font */
  converted: number;
  /** auto: recognised by OWLCAD; arabic / latin: chosen by the person */
  mode: 'auto' | 'arabic' | 'latin';
  backward: boolean;
}

export interface CadImage {
  path: string;
  /** lower-left corner relative to origin, then the bottom and left edge vectors */
  x: number; y: number; ux: number; uy: number; vx: number; vy: number;
  sizePx: number[] | null;
  layer: number;
}

export interface CadXref {
  name: string;
  path: string | null;
  /** absolute affine transform [a b c d e f] (x' = a x + c y + e) */
  m: number[];
  layer: string;
}

export interface CadLayoutInfo { index: number; name: string }

export interface CadViewport {
  /** sheet rectangle, absolute paper coordinates */
  cx: number; cy: number; w: number; h: number;
  /** model point at the centre and model height shown */
  vcx: number; vcy: number; vh: number;
}

export interface CadLayout {
  index: number;
  name: string;
  scene: CadScene;
  viewports: CadViewport[];
  /** sheet rectangle, absolute paper coordinates */
  sheet: { x0: number; y0: number; x1: number; y1: number };
}

export interface PickInfo {
  kind: string;
  layer: string;
  color: string;
  id: number | null;
  text?: string;
  attributes?: Record<string, string>;
  bbox?: { min: number[]; max: number[] } | null;
  length?: number;
  area?: number;
  details?: Record<string, string | number>;
}
