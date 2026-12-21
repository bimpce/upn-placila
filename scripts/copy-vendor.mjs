// Vse knjižnične datoteke streže aplikacija sama (brez CDN).
import { cpSync, mkdirSync, rmSync } from 'node:fs';
const out = 'public/vendor';
rmSync(out, { recursive: true, force: true });
const copy = (from, to) => (mkdirSync(`${out}/${to}`.replace(/\/[^/]*$/, ''), { recursive: true }), cpSync(`node_modules/${from}`, `${out}/${to}`, { recursive: true }));
copy('tesseract.js/dist/worker.min.js', 'tesseract/worker.min.js');
for (const v of ['lstm', 'simd-lstm', 'relaxedsimd-lstm']) copy(`tesseract.js-core/tesseract-core-${v}.wasm.js`, `tesseract/core/tesseract-core-${v}.wasm.js`);
copy('@tesseract.js-data/slv/4.0.0_best_int/slv.traineddata.gz', 'tesseract/lang/slv.traineddata.gz');
copy('pdfjs-dist/build/pdf.worker.min.mjs', 'pdfjs/pdf.worker.min.mjs');
for (const d of ['cmaps', 'standard_fonts', 'wasm']) copy(`pdfjs-dist/${d}`, `pdfjs/${d}`);
for (const f of ['DejaVuSans.ttf', 'DejaVuSans-Bold.ttf']) copy(`dejavu-fonts-ttf/ttf/${f}`, `fonts/${f}`);
