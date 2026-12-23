import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/** Writes dist/sw.js with the list of built files, so the web build works offline. */
function serviceWorker() {
  return {
    name: 'owlcad-sw',
    apply: 'build' as const,
    closeBundle() {
      const dist = 'dist';
      const files: string[] = [];
      const walk = (d: string) => {
        for (const f of readdirSync(d)) {
          const p = join(d, f);
          if (statSync(p).isDirectory()) walk(p);
          else files.push(p.slice(dist.length + 1).replace(/\\/g, '/'));
        }
      };
      walk(dist);
      const list = files.filter((f) => f !== 'sw.js').map((f) => `./${f}`);
      const sw = readFileSync('src/sw-template.js', 'utf8')
        .replace('__VERSION__', `${pkg.version}-${Date.now()}`)
        .replace('__FILES__', JSON.stringify(['./', ...list]));
      writeFileSync(join(dist, 'sw.js'), sw);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [preact(), serviceWorker()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
    assetsInlineLimit: 0,
  },
  optimizeDeps: { exclude: ['cadkit-wasm', 'web-ifc'] },
  test: { environment: 'node', testTimeout: 60000 },
} as any);
