import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export const isNative = () => Capacitor.isNativePlatform();

interface OpenedFile { path: string; name: string; size: number; mime?: string }
interface OpenWithPlugin {
  getPendingFile(): Promise<{ file?: OpenedFile }>;
  addListener(ev: 'fileOpened', cb: (f: OpenedFile) => void): Promise<PluginListenerHandle>;
}
const OpenWith = registerPlugin<OpenWithPlugin>('OpenWith');

/** Files that Android hands us through "Open with" / "Share". */
export async function watchIncomingFiles(cb: (name: string, bytes: ArrayBuffer) => void) {
  if (!isNative()) return;
  let lastKey = '';
  const take = async (f: OpenedFile) => {
    const k = `${f.path}:${f.size}`;
    if (k === lastKey) return;
    lastKey = k;
    setTimeout(() => { if (lastKey === k) lastKey = ''; }, 3000);
    const url = Capacitor.convertFileSrc(f.path);
    const r = await fetch(url);
    const buf = await r.arrayBuffer();
    cb(f.name, buf);
  };
  try {
    await OpenWith.addListener('fileOpened', (f) => { take(f).catch(() => {}); });
    const p = await OpenWith.getPendingFile();
    if (p.file) await take(p.file);
  } catch {
    /* plugin missing on web */
  }
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode(...bytes.subarray(i, i + CH));
  return btoa(s);
}

/** Save and offer to share (Android) or download (browser). */
export async function saveFile(name: string, data: Blob | Uint8Array, mime: string): Promise<'shared' | 'downloaded'> {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type: mime });
  if (isNative()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const { Share } = await import('@capacitor/share');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const res = await Filesystem.writeFile({ path: `exports/${name}`, data: toBase64(bytes), directory: Directory.Cache, recursive: true });
    await Share.share({ title: name, files: [res.uri], dialogTitle: 'OWLCAD' });
    return 'shared';
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}

export async function setupChrome(dark: boolean) {
  if (!isNative()) return;
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light });
    await StatusBar.setBackgroundColor({ color: dark ? '#0E0F10' : '#F3F4F5' });
  } catch {}
  try {
    const { SplashScreen } = await import('@capacitor/splash-screen');
    await SplashScreen.hide();
  } catch {}
}

export async function onBackButton(cb: () => boolean) {
  if (!isNative()) return;
  const { App } = await import('@capacitor/app');
  App.addListener('backButton', () => {
    if (!cb()) App.minimizeApp();
  });
}
