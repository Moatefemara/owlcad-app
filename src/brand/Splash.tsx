import { useEffect, useState } from 'preact/hooks';
import { OwlcadOwl, OwlcadWordmark } from './OwlcadLogo';

export const SLOGAN_EN = 'Your drawings. Your models. In your pocket.';
export const BY_LINE = 'by OWLEMAR';
export const COPYRIGHT = '© 2026 OWLEMAR';
export const AUTHOR = 'Mohamed Atef Emara';

const MASK = `url(${import.meta.env.BASE_URL}brand/owlcad-mark-l1.png) center / contain no-repeat`;
const glint = { WebkitMask: MASK, mask: MASK } as any;

/** the launch screen: the mark opens like an eye, then the name, the slogan and the credits; gone after a moment or on a tap */
export function Splash({ dark, version }: { dark: boolean; version: string }) {
  const [phase, setPhase] = useState<'in' | 'out' | 'gone'>(() => ((navigator as any).webdriver && !location.search.includes('splash') ? 'gone' : 'in'));
  useEffect(() => {
    const a = setTimeout(() => setPhase('out'), 1800);
    const b = setTimeout(() => setPhase('gone'), 2250);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, []);
  if (phase === 'gone') return null;
  return (
    <div class={`splash ${phase}`} data-theme={dark ? 'dark' : 'light'} onClick={() => setPhase('gone')} role="presentation">
      <div class="splash-mark"><OwlcadOwl size={150} /><i class="splash-glint" style={glint} /></div>
      <div class="splash-word"><OwlcadWordmark height={30} isDark={dark} /></div>
      <p class="splash-by" dir="ltr">{BY_LINE}</p>
      <p class="splash-slogan" dir="ltr">{SLOGAN_EN}</p>
      <footer class="splash-foot"><span dir="ltr">{COPYRIGHT} · {AUTHOR}</span><small dir="ltr">v{version}</small></footer>
    </div>
  );
}
