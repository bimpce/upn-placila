import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// Brskalniku prepove povezave kamorkoli razen na lastni strežnik in iskalnika naslovov (po soglasju).
const CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; " +
  "connect-src 'self' blob: data: https://api.gleif.org https://nominatim.openstreetmap.org; worker-src 'self' blob:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'";

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));

/** CSP in service worker za delovanje brez povezave. */
function offline(): Plugin {
  return {
    name: 'offline',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
    closeBundle() {
      const all = files('dist').filter((f) => !f.endsWith('sw.js'));
      const hash = createHash('sha256');
      all.forEach((f) => hash.update(f).update(readFileSync(f)));
      const list = ['./', ...all.map((f) => relative('dist', f).replaceAll('\\', '/'))];
      writeFileSync(
        'dist/sw.js',
        `const CACHE='upn-${hash.digest('hex').slice(0, 12)}';
const FILES=${JSON.stringify(list)};
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('upn-')&&n!==CACHE).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;
e.respondWith(caches.match(e.request,{ignoreSearch:true,ignoreVary:true}).then(r=>r||fetch(e.request)));});
`,
      );
    },
  };
}

const build = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Ljubljana' }).slice(0, 16);

export default defineConfig({ define: { __BUILD__: JSON.stringify(build) }, base: './', plugins: [react(), offline()], build: { chunkSizeWarningLimit: 1500 } });
