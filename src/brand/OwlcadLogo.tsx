/**
 * OWLCAD brand mark: an owl built from drafting geometry. The eyes are CAD
 * crosshairs with pick-box pupils inside compass rings, the beak is a drafting
 * pen nib, and the owl perches on a dimension line. Black / grey / charcoal.
 */


export const OWLCAD_COLORS = {
  black: '#0B0C0D',
  base: '#0E0F10',
  charcoal: '#1F2124',
  lead: '#4A4F55',
  grey: '#8E959D',
  silver: '#C9CDD2',
  white: '#F2F3F4',
} as const;

type OwlcadLogoMarkProps = {
  size?: number;
  isDark?: boolean;
  showWordmark?: boolean;
  className?: string;
  title?: string;
};

/** The owl alone, drawn in a 512 box. Small sizes drop the fine details. */
export function OwlcadOwl({ size = 24, isDark = true }: { size?: number; isDark?: boolean }) {
  const c = OWLCAD_COLORS;
  const ring = isDark ? c.silver : c.charcoal;
  const head = isDark ? '#2A2D31' : '#3A3E43';
  const detail = size >= 40;
  return (
    <svg width={size} height={size} viewBox="96 84 320 392" aria-hidden="true" >
      <path
        d="M108 168 L112 104 L170 146 L198 166 Q256 148 314 166 L342 146 L400 104 L404 168 L398 236 Q402 362 256 428 Q110 362 114 236 Z"
        fill={head}
        stroke={c.lead}
        stroke-width={4}
      />
      {[194, 318].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy={254} r={60} fill={c.black} stroke={ring} stroke-width={detail ? 9 : 16} />
          {detail && <circle cx={cx} cy={254} r={40} fill="none" stroke={c.lead} stroke-width={3} stroke-dasharray="7 6" />}
          <path
            d={`M${cx - 48} 254 H${cx - 12} M${cx + 12} 254 H${cx + 48} M${cx} 206 V242 M${cx} 266 V302`}
            stroke={c.grey}
            stroke-width={detail ? 3.5 : 8}
          />
          <rect x={cx - (detail ? 8 : 13)} y={254 - (detail ? 8 : 13)} width={detail ? 16 : 26} height={detail ? 16 : 26} fill={c.white} />
        </g>
      ))}
      <path d="M138 194 L256 238 L374 194" fill="none" stroke={ring} stroke-width={detail ? 9 : 16} />
      <path d="M238 266 L274 266 L256 322 Z" fill={ring} />
      <path d="M126 458 H386 M136 438 V468 M376 438 V468" stroke={c.grey} stroke-width={detail ? 4 : 10} fill="none" />
      {detail && (
        <path
          d="M220 426 L212 452 M230 430 V454 M240 426 L248 452 M272 426 L264 452 M282 430 V454 M292 426 L300 452"
          stroke={ring}
          stroke-width={5}
          fill="none"
        />
      )}
    </svg>
  );
}

/** "OWLCAD" set in drafting strokes, so it looks the same without any font. */
export function OwlcadWordmark({ height = 16, isDark = true }: { height?: number; isDark?: boolean }) {
  const owl = isDark ? OWLCAD_COLORS.white : OWLCAD_COLORS.black;
  const cad = OWLCAD_COLORS.grey;
  const glyphs: { d: string; x: number; color: string }[] = [
    { d: 'M42 30 A20 26 0 1 1 2 30 A20 26 0 1 1 42 30 Z', x: 0, color: owl },
    { d: 'M2 4 L12 56 L23 18 L34 56 L44 4', x: 58, color: owl },
    { d: 'M4 4 V56 H38', x: 118, color: owl },
    { d: 'M42 12 A22 26 0 1 0 42 48', x: 172, color: cad },
    { d: 'M2 56 L23 4 L44 56 M10 40 H36', x: 226, color: cad },
    { d: 'M4 4 H16 A24 26 0 0 1 16 56 H4 Z', x: 284, color: cad },
  ];
  const width = (330 / 60) * height;
  return (
    <svg width={width} height={height} viewBox="-4 0 338 60" role="img" aria-label="OWLCAD">
      {glyphs.map((g) => (
        <path
          key={g.x}
          d={g.d}
          transform={`translate(${g.x} 0)`}
          fill="none"
          stroke={g.color}
          stroke-width={8}
          stroke-linejoin="miter"
          stroke-linecap="square"
        />
      ))}
    </svg>
  );
}

/** Drop-in replacement for the old JcadLogoMark (same props). */
export function OwlcadLogoMark({ size = 24, isDark = true, showWordmark = false, className, title = 'OWLCAD' }: OwlcadLogoMarkProps) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${className ?? ''}`} title={title}>
      <OwlcadOwl size={size} isDark={isDark} />
      {showWordmark && <OwlcadWordmark height={Math.max(10, Math.round(size * 0.5))} isDark={isDark} />}
    </span>
  );
}

export default OwlcadLogoMark;
