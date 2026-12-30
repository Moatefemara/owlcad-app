/** AutoCAD-style command aliases for the 2D viewer. */
export type CmdAction =
  | { a: 'extents' } | { a: 'zoom'; f: number } | { a: 'zoomwin' }
  | { a: 'tool'; clear?: boolean; t: 'dist' | 'chain' | 'area' | 'angle' | 'coord' | 'radius' | 'calib' | 'select' | 'pen' | 'hl' | 'line' | 'rect' | 'ellipse' | 'cloud' | 'arrow' | 'note' | 'dimlin' | 'dimali' | 'dimang' | 'dimrad' | 'dimdia' | 'dimcont' | 'dimbase' | 'selbox' | 'areatap' }
  | { a: 'dimedit' } | { a: 'units'; u: string }
  | { a: 'layers' } | { a: 'layer'; op: 'on' | 'off' | 'iso'; name: string } | { a: 'alllayers'; on: boolean }
  | { a: 'find'; q: string } | { a: 'text'; on?: boolean } | { a: 'grid'; on?: boolean } | { a: 'snap'; on?: boolean }
  | { a: 'theme'; v?: 'dark' | 'charcoal' | 'light' | 'blueprint' } | { a: 'mono' } | { a: 'lw'; v: number }
  | { a: 'lwt'; on?: boolean } | { a: 'ltype'; on?: boolean } | { a: 'ltscale'; v: number } | { a: 'color'; v?: 'drawn' | 'layer' | 'mono' | 'gray' }
  | { a: 'layout'; name: string } | { a: 'model' } | { a: 'undo' } | { a: 'redo' } | { a: 'refs' } | { a: 'fill'; on?: boolean }
  | { a: 'export'; f: 'png' | 'pdf' | 'dxf' | 'csv' } | { a: 'info' } | { a: 'clear' } | { a: 'regen' } | { a: 'settings' }
  | { a: 'select' } | { a: 'qselect' } | { a: 'similar' } | { a: 'isolatesel'; on?: boolean } | { a: 'copyclip' } | { a: 'compare' }
  | { a: 'view'; name: string } | { a: 'views' } | { a: 'list' }
  | { a: 'erase' } | { a: 'xform'; t: 'xmove' | 'xcopy' | 'xrotate' } | { a: 'selall' } | { a: 'lasso' } | { a: 'hidesel' } | { a: 'unhide' }
  | { a: 'props'; on?: boolean } | { a: 'chprop' } | { a: 'undoedit' } | { a: 'dimstyle' }
  | { a: 'draw'; t: 'dline' | 'dpline' | 'dcircle' | 'darc' | 'drect' | 'dtext' | 'dleader' | 'trim' | 'offset' | 'fillet'; n?: number }
  | { a: 'xform'; t: 'xmirror' | 'xscale'; n?: number; ref?: [number, number] } | { a: 'qto' } | { a: 'dimscale'; v: number } | { a: 'dimlfac'; v: number } | { a: 'scaletext'; v: number } | { a: 'textsize'; v: number } | { a: 'clayer'; name: string } | { a: 'ortho'; on?: boolean } | { a: 'plot' }
  | { a: 'hatch' } | { a: 'hatchedit' } | { a: 'hatchdisp'; on?: boolean } | { a: 'join' } | { a: 'explode' } | { a: 'pedit' } | { a: 'loupe'; on?: boolean } | { a: 'precise'; on?: boolean };

export interface CmdDef { names: string[]; desc: { ar: string; en: string }; usage?: string }

export const COMMANDS: CmdDef[] = [
  { names: ['ZE', 'Z E', 'ZOOM E', 'ZA', 'ZOOM A', 'ZOOM EXTENTS'], desc: { ar: 'إظهار الرسمة كلها', en: 'Zoom extents' } },
  { names: ['ZW', 'Z W', 'ZOOM W'], desc: { ar: 'تكبير منطقة', en: 'Zoom window' } },
  { names: ['Z+', 'ZI'], desc: { ar: 'تكبير', en: 'Zoom in' } },
  { names: ['Z-', 'ZO'], desc: { ar: 'تصغير', en: 'Zoom out' } },
  { names: ['DI', 'DIST', 'MEA'], desc: { ar: 'قياس مسافة', en: 'Measure distance' } },
  { names: ['AA', 'AREA'], desc: { ar: 'قياس مساحة', en: 'Measure area' } },
  { names: ['ANG', 'ANGLE'], desc: { ar: 'قياس زاوية', en: 'Measure angle' } },
  { names: ['ID'], desc: { ar: 'إحداثيات نقطة', en: 'Point coordinates' } },
  { names: ['M', 'MOVE'], desc: { ar: 'نقل المحدد', en: 'Move selection' } },
  { names: ['CO', 'COPY'], desc: { ar: 'نسخ المحدد', en: 'Copy selection' } },
  { names: ['RO', 'ROTATE'], desc: { ar: 'تدوير المحدد', en: 'Rotate selection' } },
  { names: ['E', 'ERASE'], desc: { ar: 'مسح المحدد', en: 'Erase selection' } },
  { names: ['ALL', 'SELECTALL'], desc: { ar: 'تحديد الكل', en: 'Select all' } },
  { names: ['LASSO', 'WP', 'CPOLYGON'], desc: { ar: 'تحديد بالرسم الحر', en: 'Lasso select' } },
  { names: ['HIDEOBJECTS', 'HIDE'], desc: { ar: 'إخفاء المحدد', en: 'Hide selection' } },
  { names: ['UNHIDE', 'UNHIDEOBJECTS'], desc: { ar: 'إظهار المخفي', en: 'Show hidden objects' } },
  { names: ['PR', 'PROPERTIES'], desc: { ar: 'لوحة الخصائص', en: 'Properties panel' } },
  { names: ['CHPROP'], desc: { ar: 'تغيير طبقة/لون/وزن المحدد', en: 'Change layer/colour/lineweight' } },
  { names: ['D', 'DIMSTYLE'], desc: { ar: 'ستايل الأبعاد', en: 'Dimension style' } },
  { names: ['OOPS', 'UNDOEDIT'], desc: { ar: 'تراجع عن آخر تعديل', en: 'Undo last edit' } },
  { names: ['LA', 'LAYER'], desc: { ar: 'الطبقات', en: 'Layers' } },
  { names: ['LAYOFF'], desc: { ar: 'إخفاء طبقة', en: 'Turn a layer off' }, usage: 'LAYOFF <name>' },
  { names: ['LAYON'], desc: { ar: 'إظهار طبقة', en: 'Turn a layer on' }, usage: 'LAYON <name>' },
  { names: ['LAYISO'], desc: { ar: 'عزل طبقة', en: 'Isolate a layer' }, usage: 'LAYISO <name>' },
  { names: ['LAYALL', 'LAYUNISO'], desc: { ar: 'إظهار كل الطبقات', en: 'All layers on' } },
  { names: ['FIND'], desc: { ar: 'بحث في النصوص', en: 'Find text' }, usage: 'FIND <text>' },
  { names: ['QTEXT'], desc: { ar: 'إظهار/إخفاء النصوص', en: 'Toggle text' } },
  { names: ['GRID', 'F7'], desc: { ar: 'الشبكة', en: 'Toggle grid' } },
  { names: ['OSNAP', 'OS', 'F3'], desc: { ar: 'تشغيل/إيقاف الالتقاط', en: 'Toggle snaps' } },
  { names: ['THEME', 'BG'], desc: { ar: 'تغيير الخلفية', en: 'Cycle background' } },
  { names: ['MONO'], desc: { ar: 'أبيض وأسود', en: 'Black & white' } },
  { names: ['LWT', 'LWDISPLAY'], desc: { ar: 'إظهار/إخفاء أوزان الخطوط', en: 'Toggle lineweights' } },
  { names: ['LTYPE', 'LINETYPE'], desc: { ar: 'إظهار/إخفاء الخطوط المتقطعة', en: 'Toggle linetypes' } },
  { names: ['LTSCALE', 'LTS'], desc: { ar: 'مقياس الخط المتقطع', en: 'Linetype scale' }, usage: 'LTSCALE 2' },
  { names: ['LW', 'THICK'], desc: { ar: 'سُمك الخط الأساسي', en: 'Base line width' }, usage: 'LW 1.5' },
  { names: ['COLOR', 'COL'], desc: { ar: 'وضع الألوان', en: 'Color mode' }, usage: 'COLOR LAYER' },
  { names: ['FILL'], desc: { ar: 'إظهار/إخفاء المصمت', en: 'Toggle fills' } },
  { names: ['MODEL', 'MS'], desc: { ar: 'الرجوع للموديل', en: 'Back to model' } },
  { names: ['LAYOUT', 'PS'], desc: { ar: 'فتح لوحة', en: 'Open a layout' }, usage: 'LAYOUT <name>' },
  { names: ['XREF', 'IMAGE', 'XR'], desc: { ar: 'المراجع والصور', en: 'References & images' } },
  { names: ['CHAIN', 'PATH'], desc: { ar: 'طول مسار', en: 'Path length' } },
  { names: ['RAD', 'DIMRAD'], desc: { ar: 'نصف قطر دائرة', en: 'Circle radius' } },
  { names: ['CAL', 'CALIBRATE'], desc: { ar: 'معايرة المقياس', en: 'Calibrate scale' } },
  { names: ['U', 'UNDO'], desc: { ar: 'تراجع', en: 'Undo' } },
  { names: ['REDO'], desc: { ar: 'إعادة', en: 'Redo' } },
  { names: ['HL', 'HIGHLIGHT'], desc: { ar: 'هايلايتر', en: 'Highlighter' } },
  { names: ['L', 'LINE'], desc: { ar: 'رسم خط في الرسمة', en: 'Draw lines' } },
  { names: ['PL', 'PLINE'], desc: { ar: 'رسم بولي لاين', en: 'Draw a polyline' } },
  { names: ['C', 'CIRCLE'], desc: { ar: 'رسم دايرة', en: 'Draw a circle' } },
  { names: ['A', 'ARC'], desc: { ar: 'رسم قوس من ٣ نقط', en: 'Draw a 3-point arc' } },
  { names: ['REC', 'RECTANG'], desc: { ar: 'رسم مستطيل', en: 'Draw a rectangle' } },
  { names: ['T', 'DT', 'MT', 'TEXT', 'MTEXT'], desc: { ar: 'كتابة نص في الرسمة', en: 'Write text' } },
  { names: ['TR', 'TRIM'], desc: { ar: 'قص جزء من خط', en: 'Trim' } },
  { names: ['O', 'OFFSET'], desc: { ar: 'إزاحة موازية', en: 'Offset' }, usage: 'OFFSET 50' },
  { names: ['F', 'FILLET'], desc: { ar: 'تقويس أو ضم ركنة', en: 'Fillet' }, usage: 'FILLET 0' },
  { names: ['MI', 'MIRROR'], desc: { ar: 'عكس المحدد', en: 'Mirror selection' } },
  { names: ['SC', 'SCALE'], desc: { ar: 'تكبير/تصغير المحدد بمعامل أو بالمرجع (طول قديم وطول جديد)', en: 'Scale the selection by a factor or by reference (old length, new length)' }, usage: 'SCALE 2 · SCALE R 3000 4500' },
  { names: ['J', 'JOIN'], desc: { ar: 'دمج الخطوط والأقواس والبولي لاين المتصلة في بولي لاين واحدة', en: 'Join connected lines, arcs and polylines into one polyline' } },
  { names: ['PE', 'PEDIT'], desc: { ar: 'تعديل البولي لاين: نقط، قفل وفتح، سُمك، أقواس', en: 'Edit polyline: vertices, close/open, width, arcs' } },
  { names: ['LOUPE'], desc: { ar: 'عدسة مكبرة فوق الصباع وانت بترسم', en: 'Magnifier above the finger while drawing' }, usage: 'LOUPE ON|OFF' },
  { names: ['PRECISE'], desc: { ar: 'تثبيت النقطة بزرار بدل رفع الصباع', en: 'Place points with a button instead of lifting the finger' }, usage: 'PRECISE ON|OFF' },
  { names: ['QTO', 'TLEN', 'COUNT'], desc: { ar: 'الحصر: أطوال كلية ومساحات ومحيطات وعدّ البلوكات للمحدد، حسب الطبقة', en: 'Take-off: total lengths, areas, perimeters and block counts of the selection, by layer' }, usage: 'QTO' },
  { names: ['LE', 'LEADER', 'MLEADER'], desc: { ar: 'ليدر: سهم وخط وكلام', en: 'Leader: arrow, line and text' }, usage: 'LEADER' },
  { names: ['BO', 'BOUNDARY'], desc: { ar: 'مساحة بدوسة جوه أي مكان مقفول', en: 'Area by tapping inside a closed region' }, usage: 'BO' },
  { names: ['DIMSCALE'], desc: { ar: 'مقياس الأبعاد العام: حجم النص والأسهم', en: 'Overall dimension scale: text and arrow size' }, usage: 'DIMSCALE 50' },
  { names: ['DIMLFAC'], desc: { ar: 'معامل الطول اللي بيتضرب في قيمة البعد', en: 'Length factor applied to dimension values' }, usage: 'DIMLFAC 100' },
  { names: ['SCALETEXT'], desc: { ar: 'تكبير ارتفاع النصوص المحددة مكانها', en: 'Scale the height of the selected texts in place' }, usage: 'SCALETEXT 2' },
  { names: ['TEXTSIZE'], desc: { ar: 'ارتفاع ثابت للنصوص المحددة', en: 'Set the height of the selected texts' }, usage: 'TEXTSIZE 250' },
  { names: ['H', 'HATCH', 'BH'], desc: { ar: 'تهشير جديد من الحدود المحددة', en: 'Hatch the selected closed boundaries' } },
  { names: ['HE', 'HATCHEDIT'], desc: { ar: 'تعديل التهشير: النقشة والمقياس والزاوية', en: 'Edit hatch pattern, scale, angle' } },
  { names: ['HATCHES', 'HATCHTOGGLE'], desc: { ar: 'إظهار/إخفاء كل التهشير', en: 'Show / hide all hatches' }, usage: 'HATCHES OFF' },
  { names: ['CLAYER'], desc: { ar: 'الطبقة الحالية للرسم', en: 'Current layer' }, usage: 'CLAYER <name>' },
  { names: ['ORTHO', 'F8'], desc: { ar: 'رسم أفقي/رأسي', en: 'Ortho mode' } },
  { names: ['ML', 'MREC', 'EL', 'ELLIPSE'], desc: { ar: 'ملاحظات: خط، مستطيل، دايرة', en: 'Markup line, box, ellipse' } },
  { names: ['CSV'], desc: { ar: 'تصدير القياسات', en: 'Export measurements' } },
  { names: ['DLI', 'DIMLINEAR'], desc: { ar: 'بُعد أفقي/رأسي', en: 'Linear dimension' } },
  { names: ['DAL', 'DIMALIGNED'], desc: { ar: 'بُعد مائل', en: 'Aligned dimension' } },
  { names: ['DAN', 'DIMANGULAR'], desc: { ar: 'بُعد زاوية', en: 'Angular dimension' } },
  { names: ['DRA', 'DIMRADIUS'], desc: { ar: 'بُعد نصف قطر', en: 'Radius dimension' } },
  { names: ['DDI', 'DIMDIAMETER'], desc: { ar: 'بُعد قطر', en: 'Diameter dimension' } },
  { names: ['DCO', 'DIMCONTINUE'], desc: { ar: 'أبعاد متتالية من آخر بُعد', en: 'Continue from the last dimension' } },
  { names: ['DBA', 'DIMBASELINE'], desc: { ar: 'أبعاد من خط أساس واحد', en: 'Baseline dimensions' } },
  { names: ['DED', 'DIMEDIT', 'DIMTEDIT'], desc: { ar: 'تعديل آخر بُعد', en: 'Edit the last dimension' } },
  { names: ['UNITS', 'UN'], desc: { ar: 'وحدة الرسم: UNITS M أو MM أو AUTO', en: 'Drawing unit: UNITS M, MM or AUTO' } },
  { names: ['SEL', 'SELECT', 'W'], desc: { ar: 'تحديد بمستطيل', en: 'Window / crossing select' } },
  { names: ['QS', 'QSELECT'], desc: { ar: 'تحديد سريع بالطبقة أو النوع', en: 'Quick select by layer or type' } },
  { names: ['SS', 'SELECTSIMILAR'], desc: { ar: 'تحديد المتشابه', en: 'Select similar' } },
  { names: ['ISO', 'ISOLATEOBJECTS'], desc: { ar: 'عزل المحدد', en: 'Isolate selection' } },
  { names: ['UNISO', 'UNISOLATEOBJECTS'], desc: { ar: 'إلغاء عزل المحدد', en: 'End isolation' } },
  { names: ['CC', 'COPYCLIP'], desc: { ar: 'نسخ بيانات المحدد', en: 'Copy selection info' } },
  { names: ['COMPARE', 'OVERLAY'], desc: { ar: 'مقارنة برسمة تانية', en: 'Compare with another drawing' } },
  { names: ['V', 'VIEW'], desc: { ar: 'المناظر المحفوظة', en: 'Saved views' }, usage: 'VIEW <name>' },
  { names: ['LI', 'LIST'], desc: { ar: 'خصائص المحدد', en: 'List selection' } },
  { names: ['PNG', 'JPG'], desc: { ar: 'حفظ صورة', en: 'Save image' } },
  { names: ['PLOT', 'PRINT'], desc: { ar: 'طباعة PDF بمقاس ومقياس و CTB', en: 'Plot to PDF with paper, scale and CTB' } },
  { names: ['PDF'], desc: { ar: 'حفظ PDF سريع للشاشة', en: 'Quick PDF of the screen' } },
  { names: ['DXF', 'SAVEAS', 'DXFOUT'], desc: { ar: 'حفظ نسخة DXF', en: 'Save as DXF' } },
  { names: ['INFO', 'STATUS'], desc: { ar: 'معلومات الملف', en: 'File info' } },
  { names: ['PEN', 'SKETCH'], desc: { ar: 'قلم ملاحظات', en: 'Markup pen' } },
  { names: ['REVCLOUD', 'RC'], desc: { ar: 'سحابة مراجعة', en: 'Revision cloud' } },
  { names: ['NOTE'], desc: { ar: 'ملاحظة نصية', en: 'Text note' } },
  { names: ['CLEAR'], desc: { ar: 'مسح القياسات والملاحظات', en: 'Clear measurements & markup' } },
  { names: ['RE', 'REGEN'], desc: { ar: 'إعادة الرسم', en: 'Regenerate' } },
  { names: ['OP', 'OPTIONS', 'SET'], desc: { ar: 'الإعدادات', en: 'Settings' } },
  { names: ['ESC', 'P', 'PAN'], desc: { ar: 'إلغاء الأمر / تحريك', en: 'Cancel / pan' } },
];

export function parseCommand(raw: string): CmdAction | null {
  const s = raw.trim().replace(/\s+/g, ' ');
  if (!s) return null;
  const up = s.toUpperCase();
  const [head, ...rest] = up.split(' ');
  const arg = s.split(' ').slice(1).join(' ');
  const joined = up.replace(/ /g, '');
  if (['ZE', 'ZA', 'ZOOME', 'ZOOMA', 'ZOOMEXTENTS', 'ZOOMALL'].includes(joined)) return { a: 'extents' };
  if (['ZW', 'ZOOMW', 'ZOOMWINDOW'].includes(joined)) return { a: 'zoomwin' };
  if (['Z+', 'ZI', 'ZOOMIN'].includes(joined)) return { a: 'zoom', f: 2 };
  if (['Z-', 'ZO', 'ZOOMOUT'].includes(joined)) return { a: 'zoom', f: 0.5 };
  if (head === 'Z' || head === 'ZOOM') {
    const n = parseFloat(rest[0] ?? '');
    if (Number.isFinite(n) && n > 0) return { a: 'zoom', f: n };
    return { a: 'extents' };
  }
  switch (head) {
    case 'DI': case 'DIST': case 'MEA': case 'MEASUREGEOM': return { a: 'tool', t: 'dist' };
    case 'AA': case 'AREA': return { a: 'tool', t: 'area' };
    case 'ANG': case 'ANGLE': return { a: 'tool', t: 'angle' };
    case 'ID': return { a: 'tool', t: 'coord' };
    case 'LA': case 'LAYER': return { a: 'layers' };
    case 'LAYOFF': return arg ? { a: 'layer', op: 'off', name: arg } : { a: 'layers' };
    case 'LAYON': return arg ? { a: 'layer', op: 'on', name: arg } : { a: 'layers' };
    case 'LAYISO': return arg ? { a: 'layer', op: 'iso', name: arg } : { a: 'layers' };
    case 'LAYALL': case 'LAYUNISO': return { a: 'alllayers', on: true };
    case 'FIND': return { a: 'find', q: arg };
    case 'QTEXT': return { a: 'text', on: rest[0] === 'ON' ? true : rest[0] === 'OFF' ? false : undefined };
    case 'GRID': case 'F7': return { a: 'grid', on: rest[0] === 'ON' ? true : rest[0] === 'OFF' ? false : undefined };
    case 'OSNAP': case 'OS': case 'F3': return { a: 'snap', on: rest[0] === 'ON' ? true : rest[0] === 'OFF' ? false : undefined };
    case 'THEME': case 'BG': {
      const v = (rest[0] ?? '').toLowerCase();
      return { a: 'theme', v: v === 'dark' || v === 'charcoal' || v === 'light' || v === 'blueprint' ? v : undefined };
    }
    case 'MONO': return { a: 'mono' };
    case 'LW': case 'LWEIGHT': case 'THICK': { const n = parseFloat(rest[0] ?? ''); return { a: 'lw', v: Number.isFinite(n) ? n : 0 }; }
    case 'LWT': case 'LWDISPLAY': return { a: 'lwt', on: onOff(rest[0]) };
    case 'LTYPE': case 'LINETYPE': return { a: 'ltype', on: onOff(rest[0]) };
    case 'LTSCALE': case 'LTS': { const n = parseFloat(rest[0] ?? ''); return { a: 'ltscale', v: Number.isFinite(n) && n > 0 ? n : 0 }; }
    case 'COLOR': case 'COL': {
      const v = (rest[0] ?? '').toLowerCase();
      const m: Record<string, 'drawn' | 'layer' | 'mono' | 'gray'> = { drawn: 'drawn', normal: 'drawn', layer: 'layer', bylayer: 'layer', mono: 'mono', bw: 'mono', gray: 'gray', grey: 'gray' };
      return { a: 'color', v: m[v] };
    }
    case 'FILL': return { a: 'fill', on: onOff(rest[0]) };
    case 'MODEL': case 'MS': return { a: 'model' };
    case 'LAYOUT': case 'PS': return { a: 'layout', name: arg };
    case 'XREF': case 'XR': case 'IMAGE': case 'IMAGEATTACH': case 'XATTACH': return { a: 'refs' };
    case 'CHAIN': case 'PATH': return { a: 'tool', t: 'chain' };
    case 'PL': case 'PLINE': return { a: 'draw', t: 'dpline' };
    case 'A': case 'ARC': return { a: 'draw', t: 'darc' };
    case 'DT': case 'TEXT':  return { a: 'draw', t: 'dtext' };
    case 'LE': case 'LEADER': case 'QLEADER': case 'MLD': case 'MLEADER': return { a: 'draw', t: 'dleader' };
    case 'TR': case 'TRIM': return { a: 'draw', t: 'trim' };
    case 'O': case 'OFFSET': return num(rest[0]) !== undefined ? { a: 'draw', t: 'offset', n: num(rest[0]) } : { a: 'draw', t: 'offset' };
    case 'F': case 'FILLET': return num(rest[0]) !== undefined ? { a: 'draw', t: 'fillet', n: num(rest[0]) } : { a: 'draw', t: 'fillet' };
    case 'MI': case 'MIRROR': return { a: 'xform', t: 'xmirror' };
    case 'SC': case 'SCALE': {
      // SCALE 2, or SCALE R 3000 4500 (reference length, new length)
      if (/^R(EF(ERENCE)?)?$/i.test(rest[0] ?? '')) { const r = num(rest[1]), n = num(rest[2]); return r && n ? { a: 'xform', t: 'xscale', n: n / r, ref: [r, n] } : { a: 'xform', t: 'xscale', ref: [0, 0] }; }
      return num(rest[0]) !== undefined ? { a: 'xform', t: 'xscale', n: num(rest[0]) } : { a: 'xform', t: 'xscale' };
    }
    case 'J': case 'JOIN': return { a: 'join' };
    case 'X': case 'EXPLODE': return { a: 'explode' };
    case 'PE': case 'PEDIT': return { a: 'pedit' };
    case 'LOUPE': return { a: 'loupe', on: arg ? /^(ON|1|YES)$/i.test(arg) : undefined };
    case 'PRECISE': return { a: 'precise', on: arg ? /^(ON|1|YES)$/i.test(arg) : undefined };
    case 'QTO': case 'TLEN': case 'TOTAL': case 'COUNT': case 'BCOUNT': case 'QUANTITIES': return { a: 'qto' };
    case 'BO': case 'BOUNDARY': case 'AREATAP': case 'TAPAREA': return { a: 'tool', t: 'areatap' };
    case 'DIMSCALE': case 'DIMSC': { const n = parseFloat(rest[0] ?? ''); return { a: 'dimscale', v: Number.isFinite(n) && n > 0 ? n : 0 }; }
    case 'DIMLFAC': { const n = parseFloat(rest[0] ?? ''); return { a: 'dimlfac', v: Number.isFinite(n) && n > 0 ? n : 0 }; }
    case 'SCALETEXT': case 'TEXTSCALE': { const n = parseFloat(rest[0] ?? ''); return { a: 'scaletext', v: Number.isFinite(n) && n > 0 ? n : 0 }; }
    case 'TEXTSIZE': case 'TEXTHEIGHT': { const n = parseFloat(rest[0] ?? ''); return { a: 'textsize', v: Number.isFinite(n) && n > 0 ? n : 0 }; }
    case 'H': case 'HATCH': case 'BH': case 'BHATCH': return { a: 'hatch' };
    case 'HE': case 'HATCHEDIT': return { a: 'hatchedit' };
    case 'HATCHES': case 'HATCHTOGGLE': return { a: 'hatchdisp', on: onOff(rest[0]) };
    case 'CLAYER': case 'LAYMCUR': return { a: 'clayer', name: arg };
    case 'ORTHO': case 'F8': return { a: 'ortho', on: onOff(rest[0]) };
    case 'ML': return { a: 'tool', t: 'line' };
    case 'MREC': return { a: 'tool', t: 'rect' };
    case 'RAD': case 'DIMRAD': case 'RADIUS': return { a: 'tool', t: 'radius' };
    case 'CAL': case 'CALIBRATE': return { a: 'tool', t: 'calib' };
    case 'U': case 'UNDO': return { a: 'undo' };
    case 'REDO': case 'MREDO': return { a: 'redo' };
    case 'HL': case 'HIGHLIGHT': return { a: 'tool', t: 'hl' };
    case 'L': case 'LINE': return { a: 'draw', t: 'dline' };
    case 'C': case 'CIRCLE': return { a: 'draw', t: 'dcircle' };
    case 'EL': case 'ELLIPSE': return { a: 'tool', t: 'ellipse' };
    case 'CSV': return { a: 'export', f: 'csv' };
    case 'DLI': case 'DIMLINEAR': return { a: 'tool', t: 'dimlin' };
    case 'DAL': case 'DIMALIGNED': return { a: 'tool', t: 'dimali' };
    case 'DAN': case 'DIMANGULAR': return { a: 'tool', t: 'dimang' };
    case 'DRA': case 'DIMRADIUS': return { a: 'tool', t: 'dimrad' };
    case 'DDI': case 'DIMDIAMETER': return { a: 'tool', t: 'dimdia' };
    case 'DCO': case 'DIMCONTINUE': return { a: 'tool', t: 'dimcont' };
    case 'DBA': case 'DIMBASELINE': return { a: 'tool', t: 'dimbase' };
    case 'DED': case 'DIMEDIT': case 'DIMTEDIT': return { a: 'dimedit' };
    case 'UNITS': case 'UN': return { a: 'units', u: (arg || 'auto').toLowerCase() };
    case 'SEL': case 'SELECT': case 'W': case 'WINDOW': return { a: 'tool', t: 'selbox' };
    case 'QS': case 'QSELECT': case 'FILTER': return { a: 'qselect' };
    case 'SS': case 'SELECTSIMILAR': return { a: 'similar' };
    case 'ISO': case 'ISOLATEOBJECTS': return { a: 'isolatesel', on: true };
    case 'UNISO': case 'UNISOLATEOBJECTS': return { a: 'isolatesel', on: false };
    case 'CC': case 'COPYCLIP': return { a: 'copyclip' };
    case 'COPY': return { a: 'xform', t: 'xcopy' };
    case 'COMPARE': case 'OVERLAY': case 'DWGCOMPARE': return { a: 'compare' };
    case 'V': case 'VIEW': return arg ? { a: 'view', name: arg } : { a: 'views' };
    case 'PNG': case 'JPG': case 'JPGOUT': case 'PNGOUT': return { a: 'export', f: 'png' };
    case 'PDF': case 'EXPORTPDF': return { a: 'export', f: 'pdf' };
    case 'PLOT': case 'PRINT': return { a: 'plot' };
    case 'DXF': case 'SAVEAS': case 'DXFOUT': return { a: 'export', f: 'dxf' };
    case 'INFO': case 'STATUS': return { a: 'info' };
    case 'LI': case 'LIST': return { a: 'list' };
    case 'PEN': case 'SKETCH': return { a: 'tool', t: 'pen' };
    case 'REVCLOUD': case 'RC': return { a: 'tool', t: 'cloud' };
    case 'NOTE': case 'TEXTNOTE': return { a: 'tool', t: 'note' };
    case 'T': return { a: 'draw', t: 'dtext' };
    case 'MT': case 'MTEXT': return { a: 'draw', t: 'dtext', n: 1 };
    case 'REC': case 'RECTANG': return { a: 'draw', t: 'drect' };
    case 'ARROW': case 'LE': case 'LEADER': return { a: 'tool', t: 'arrow' };
    case 'CLEAR': return { a: 'clear' };
    case 'E': case 'ERASE': case 'DEL': case 'DELETE': return { a: 'erase' };
    case 'M': case 'MOVE': return { a: 'xform', t: 'xmove' };
    case 'CO': case 'CP': case 'COPYOBJ': return { a: 'xform', t: 'xcopy' };
    case 'RO': case 'ROTATE': return { a: 'xform', t: 'xrotate' };
    case 'ALL': case 'SELECTALL': case 'AI_SELALL': return { a: 'selall' };
    case 'LASSO': case 'WP': case 'CP_': case 'WPOLYGON': case 'CPOLYGON': return { a: 'lasso' };
    case 'HIDE': case 'HIDEOBJECTS': return { a: 'hidesel' };
    case 'UNHIDE': case 'SHOWALL': case 'UNHIDEOBJECTS': return { a: 'unhide' };
    case 'PR': case 'PROPS': case 'PROPERTIES': case 'CH': return { a: 'props', on: true };
    case 'PRCLOSE': case 'PROPERTIESCLOSE': return { a: 'props', on: false };
    case 'CHPROP': case 'MATCHPROP': case 'MA': return { a: 'chprop' };
    case 'OOPS': case 'UNDOEDIT': return { a: 'undoedit' };
    case 'D': case 'DST': case 'DDIM': case 'DIMSTYLE': return { a: 'dimstyle' };
    case 'RE': case 'REGEN': case 'REDRAW': case 'R': return { a: 'regen' };
    case 'OP': case 'OPTIONS': case 'SET': return { a: 'settings' };
    case 'ESC': case 'CANCEL': return { a: 'tool', t: 'select', clear: true };
    case 'P': case 'PAN': return { a: 'tool', t: 'select' };
  }
  return null;
}

function num(v?: string): number | undefined { const n = parseFloat(v ?? ''); return Number.isFinite(n) && n >= 0 ? n : undefined; }
function onOff(v?: string): boolean | undefined { return v === 'ON' ? true : v === 'OFF' ? false : undefined; }

export function suggest(raw: string): CmdDef[] {
  const s = raw.trim().toUpperCase();
  if (!s) return COMMANDS.slice(0, 8);
  return COMMANDS.filter((c) => c.names.some((n) => n.startsWith(s.split(' ')[0]))).slice(0, 8);
}
