// Branje PDF in slik; vse teče v brskalniku, datoteke ne zapustijo naprave.
import { binarize, removeRules, skewAngle } from './core/image';
import { parseWords, type ParseResult, type Word } from './core/parser';

export interface Imported {
  pages: Blob[];
  pageSizes: { width: number; height: number }[];
  results: ParseResult[];
  usedOcr: boolean;
}

const asset = (path: string) => new URL(`vendor/${path}`, document.baseURI).href;

const toBlob = (c: HTMLCanvasElement) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Slike ni mogoče pripraviti.'))), 'image/jpeg', 0.9));

function canvas(width: number, height: number) {
  const c = document.createElement('canvas');
  [c.width, c.height] = [width, height];
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  return [c, ctx] as const;
}

function grayOf(c: HTMLCanvasElement) {
  const data = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
  const gray = new Uint8ClampedArray(c.width * c.height);
  for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  return gray;
}

/** Poravna nagnjen posnetek; poravnana slika se tudi prikaže ob tabeli. */
function deskew(source: HTMLCanvasElement): HTMLCanvasElement {
  const angle = skewAngle(binarize(grayOf(source), source.width, source.height), source.width, source.height);
  if (Math.abs(angle) < 0.2) return source;
  const [c, ctx] = canvas(source.width, source.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((-angle * Math.PI) / 180);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, -c.width / 2, -c.height / 2);
  return c;
}

function prepareForOcr(source: HTMLCanvasElement): HTMLCanvasElement {
  const { width: w, height: h } = source;
  const ink = removeRules(binarize(grayOf(source), w, h), w, h);
  const [c, ctx] = canvas(w, h);
  const img = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < ink.length; i++) if (ink[i]) img.data.fill(0, i * 4, i * 4 + 3);
  ctx.putImageData(img, 0, 0);
  return c;
}

async function ocrEngine(onProgress: (msg: string) => void) {
  const { createWorker, PSM } = await import('tesseract.js');
  const worker = await createWorker('slv', 1, {
    workerPath: asset('tesseract/worker.min.js'),
    corePath: asset('tesseract/core'),
    langPath: asset('tesseract/lang'),
    workerBlobURL: false,
    logger: (m) => m.status === 'recognizing text' && onProgress(`Prepoznavam besedilo … ${Math.round(m.progress * 100)} %`),
  });
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: '1' });
  return worker;
}

type Worker = Awaited<ReturnType<typeof ocrEngine>>;

async function ocrWords(worker: Worker, source: HTMLCanvasElement): Promise<Word[]> {
  const { data } = await worker.recognize(prepareForOcr(source), {}, { blocks: true });
  return (data.blocks ?? []).flatMap((b) =>
    b.paragraphs.flatMap((p) =>
      p.lines.flatMap((l) => l.words.map((w) => ({ text: w.text, conf: w.confidence, x0: w.bbox.x0, x1: w.bbox.x1, y0: w.bbox.y0, y1: w.bbox.y1 }))),
    ),
  );
}

export async function importFile(file: File, onProgress: (msg: string) => void): Promise<Imported> {
  const out: Imported = { pages: [], pageSizes: [], results: [], usedOcr: false };
  let worker: Worker | undefined;
  const add = async (c: HTMLCanvasElement, words: Word[] | null) => {
    if (!words) {
      c = deskew(c);
      onProgress('Pripravljam prepoznavanje …');
      worker ??= await ocrEngine(onProgress);
      words = await ocrWords(worker, c);
      out.usedOcr = true;
    }
    out.pages.push(await toBlob(c));
    out.pageSizes.push({ width: c.width, height: c.height });
    out.results.push(parseWords(words));
  };

  try {
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      const pdfjs = await import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = asset('pdfjs/pdf.worker.min.mjs');
      const task = pdfjs.getDocument({
        data: await file.arrayBuffer(),
        cMapUrl: asset('pdfjs/cmaps/'),
        standardFontDataUrl: asset('pdfjs/standard_fonts/'),
        wasmUrl: asset('pdfjs/wasm/'),
      });
      const pdf = await task.promise;
      if (pdf.numPages > 10) throw new Error('PDF ima več kot 10 strani. Naložite samo strani s seznamom.');
      for (let n = 1; n <= pdf.numPages; n++) {
        onProgress(`Berem stran ${n} od ${pdf.numPages} …`);
        const page = await pdf.getPage(n);
        const viewport = page.getViewport({ scale: 2200 / page.getViewport({ scale: 1 }).width });
        const [c, ctx] = canvas(Math.round(viewport.width), Math.round(viewport.height));
        await page.render({ canvas: c, canvasContext: ctx, viewport }).promise;
        const words: Word[] = [];
        for (const item of (await page.getTextContent()).items) {
          if (!('str' in item) || !item.str.trim()) continue;
          const t = pdfjs.Util.transform(viewport.transform, item.transform);
          const h = Math.hypot(t[2], t[3]);
          const unit = (item.width * viewport.scale) / item.str.length;
          for (const m of item.str.matchAll(/\S+/g))
            words.push({ text: m[0], conf: 100, x0: t[4] + m.index * unit, x1: t[4] + (m.index + m[0].length) * unit, y0: t[5] - h * 0.85, y1: t[5] + h * 0.15 });
        }
        // Skeniran PDF nima besedilnega sloja.
        await add(c, words.length > 10 ? words : null);
      }
      await task.destroy();
    } else {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
        throw new Error('Te datoteke ne znam odpreti. Uporabite PDF, JPG ali PNG.');
      });
      const scale = Math.min(Math.max(1, 2200 / bitmap.width), 3000 / Math.max(bitmap.width, bitmap.height));
      const [c, ctx] = canvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, c.width, c.height);
      await add(c, null);
    }
  } finally {
    await worker?.terminate();
  }
  return out;
}
