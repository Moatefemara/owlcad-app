import { useEffect, useState } from 'preact/hooks';
import { OwlcadOwl, OwlcadWordmark } from './OwlcadLogo';

export const SLOGAN_EN = 'Your drawings. Your models. In your pocket.';
export const COPYRIGHT = '© 2026 Eng. Mohamed Atef Emara';

/** the launch screen: the owl, the slogan and the copyright, gone after a moment or on a tap */
export function Splash({ dark, version }: { dark: boolean; version: string }) {
  const [phase, setPhase] = useState<'in' | 'out' | 'gone'>(() => ((navigator as any).webdriver && !location.search.includes('splash') ? 'gone' : 'in'));
  useEffect(() => {
    const a = setTimeout(() => setPhase('out'), 1700);
    const b = setTimeout(() => setPhase('gone'), 2150);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, []);
  if (phase === 'gone') return null;
  return (
    <div class={`splash ${phase}`} data-theme={dark ? 'dark' : 'light'} onClick={() => setPhase('gone')} role="presentation">
      <div class="splash-mark"><OwlcadOwl size={132} isDark={dark} /></div>
      <div class="splash-word"><OwlcadWordmark height={26} isDark={dark} /></div>
      <p class="splash-slogan" dir="ltr">{SLOGAN_EN}</p>
      <footer class="splash-foot"><span dir="ltr">{COPYRIGHT}</span><small dir="ltr">v{version}</small></footer>
    </div>
  );
}
