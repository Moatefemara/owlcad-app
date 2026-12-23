import { render } from 'preact';
import { App } from './App';
import './styles.css';
import ar400 from '@fontsource/noto-sans-arabic/files/noto-sans-arabic-arabic-400-normal.woff2?url';
import ar700 from '@fontsource/noto-sans-arabic/files/noto-sans-arabic-arabic-700-normal.woff2?url';

// Arabic text in drawings and in the app draws with a bundled Arabic font, so it looks the same on every phone
const AR_RANGE = 'U+0600-06FF,U+0750-077F,U+0870-08FF,U+200C-200E,U+FB50-FDFF,U+FE70-FEFC';
for (const [url, weight] of [[ar400, '400'], [ar700, '700']] as const) {
  try {
    const f = new FontFace('OWLCAD Arabic', `url(${url}) format('woff2')`, { weight, unicodeRange: AR_RANGE, display: 'swap' } as any);
    document.fonts.add(f);
    f.load().then(() => window.dispatchEvent(new Event('owlcad-fonts'))).catch(() => {});
  } catch {}
}
import { isNative } from './platform/native';

render(<App />, document.getElementById('app')!);

// Offline support for the web / PWA build (the Android app has its files built in).
if (!isNative() && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  });
}
