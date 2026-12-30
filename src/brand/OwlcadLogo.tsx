/**
 * OWLCAD brand mark: the letter C of CAD forged in steel. Its octagonal hollow
 * is the owl's eye socket, a lattice shaft runs deep to one pupil, and the top
 * arm carries on over the eye as the brow. Drawn from the OWLEMAR tower eye.
 * Each size uses a picture drawn for it, so the eye and the brow still read small.
 * © 2026 OWLEMAR · Mohamed Atef Emara
 */

export const OWLCAD_COLORS = {
  black: '#0B0C0D',
  base: '#0E0F10',
  charcoal: '#1F2124',
  lead: '#4A4F55',
  grey: '#8E959D',
  silver: '#C9CDD2',
  steel: '#DADDE1',
  white: '#F2F3F4',
} as const;

const BASE = import.meta.env.BASE_URL;
/** the mark's own box is 396 × 372 */
const RATIO = 372 / 396;

function markFor(size: number) {
  const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 2;
  const px = size * dpr;
  if (size < 36) return 'owlcad-mark-l3.png';
  if (px <= 150) return 'owlcad-mark-l2.png';
  if (px <= 320) return 'owlcad-mark-l1.png';
  return 'owlcad-mark-l0.png';
}

/** The mark alone, `size` wide. */
export function OwlcadOwl({ size = 24, className }: { size?: number; isDark?: boolean; className?: string }) {
  return (
    <img
      class={`owl-mark ${className ?? ''}`}
      src={`${BASE}brand/${markFor(size)}`}
      width={size}
      height={Math.round(size * RATIO)}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
}

/** "OWLCAD": OWL bright, CAD grey, the family wordmark. */
export function OwlcadWordmark({ height = 16, isDark }: { height?: number; isDark?: boolean }) {
  const dark = isDark ?? (typeof document === 'undefined' || document.documentElement.dataset.ui !== 'light');
  return (
    <img
      class="owl-word"
      src={`${BASE}brand/owlcad-word-${dark ? 'dark' : 'light'}.svg`}
      height={height}
      width={Math.round(height * (600 / 101))}
      alt="OWLCAD"
      draggable={false}
    />
  );
}

type OwlcadLogoMarkProps = { size?: number; isDark?: boolean; showWordmark?: boolean; className?: string; title?: string };

export function OwlcadLogoMark({ size = 24, isDark, showWordmark = false, className, title = 'OWLCAD' }: OwlcadLogoMarkProps) {
  return (
    <span class={`owl-lockup ${className ?? ''}`} title={title}>
      <OwlcadOwl size={size} isDark={isDark} />
      {showWordmark && <OwlcadWordmark height={Math.max(10, Math.round(size * 0.42))} isDark={isDark} />}
    </span>
  );
}

export default OwlcadLogoMark;
