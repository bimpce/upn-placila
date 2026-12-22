// Branje PDF in slik; vse teče v brskalniku, datoteke ne zapustijo naprave.
import { binarize, invertIfDark, removeRules, skewAngle } from './core/image';
import { correctLeadingLetter, mergeResults, type Pass } from './core/merge';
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

function resize(source: HTMLCanvasElement, width: number) {
  const [c, ctx] = canvas(width, Math.round((source.height * width) / source.width));
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return c;
}

/** Za prepoznavanje: besedilo temno na svetlem. */
function lightBackground(source: HTMLCanvasElement) {
  const gray = grayOf(source);
  if (!invertIfDark(gray)) return source;
  const [c, ctx] = canvas(source.width, source.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < gray.length; i++) img.data.fill(gray[i], i * 4, i * 4 + 3);
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Trije različni pogledi na isto sliko: sivinska večja, črno-bela brez črt, sivinska srednja. */
function variants(source: HTMLCanvasElement) {
  const medium = resize(source, Math.round(source.width * 0.69));
  return { display: medium, list: [source, prepareForOcr(medium), resize(source, Math.round(source.width * 0.81))] };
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
  const { data } = await worker.recognize(source, {}, { blocks: true });
  return (data.blocks ?? []).flatMap((b) =>
    b.paragraphs.flatMap((p) =>
      p.lines.flatMap((l) => l.words.map((w) => ({ text: w.text, conf: w.confidence, x0: w.bbox.x0, x1: w.bbox.x1, y0: w.bbox.y0, y1: w.bbox.y1 }))),
    ),
  );
}

/** Izreže besedo in jo večkrat povečano prebere posebej. */
async function reread(worker: Worker, source: HTMLCanvasElement, word: Word): Promise<string[]> {
  const { PSM } = await import('tesseract.js');
  const pad = (word.y1 - word.y0) * 0.15;
  const [w, h] = [word.x1 - word.x0 + 2 * pad, word.y1 - word.y0 + 2 * pad];
  const reads: string[] = [];
  for (const psm of [PSM.SINGLE_WORD, PSM.SINGLE_LINE]) {
    await worker.setParameters({ tessedit_pageseg_mode: psm });
    for (const height of [60, 90, 140]) {
      const width = Math.round((w * height) / h);
      const [c, ctx] = canvas(width + 60, height + 60);
      ctx.imageSmoothingQuality = 'high';
      // Ozadje v barvi izreza, da rob ne izstopa.
      ctx.drawImage(source, word.x0 - pad, word.y0 - pad, 1, 1, 0, 0, c.width, c.height);
      ctx.drawImage(source, word.x0 - pad, word.y0 - pad, w, h, 30, 30, width, height);
      reads.push((await worker.recognize(c)).data.text.trim());
    }
  }
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
  return reads;
}

export async function importFile(file: File, onProgress: (msg: string) => void): Promise<Imported> {
  const out: Imported = { pages: [], pageSizes: [], results: [], usedOcr: false };
  let worker: Worker | undefined;
  let reading = 1;
  const add = async (c: HTMLCanvasElement, words: Word[] | null) => {
    let display = c;
    let result: ParseResult;
    if (words) result = parseWords(words);
    else {
      onProgress('Pripravljam prepoznavanje …');
      worker ??= await ocrEngine((msg) => onProgress(`${msg} (branje ${reading} od 3)`));
      const straight = deskew(lightBackground(c));
      const v = variants(straight);
      // Ob tabeli pokažemo izvirne barve; nagnjen posnetek pa poravnan.
      display = resize(straight === c ? c : straight, v.display.width);
      const passes: Pass[] = [];
      let fullWords: Word[] = [];
      for (const [i, image] of v.list.entries()) {
        reading = i + 1;
        const found = await ocrWords(worker, image);
        if (i === 0) fullWords = found;
        passes.push({ result: parseWords(found), height: image.height });
      }
      result = mergeResults(passes);
      // Številko pogodbe v namenu preberemo še posebej.
      for (const row of result.rows) {
        for (const code of row.purpose?.match(/(?<![\p{L}\p{N}])\d{6,}(?![\p{L}\p{N}])/gu) ?? []) {
          // Prvo branje je besedo morda prebralo drugače (s črko), zato iščemo po preostalih številkah.
          const word = fullWords.find((w) => w.text.includes(code.slice(1)));
          if (!word) continue;
          const earlier = passes.flatMap((q) => q.result.rows.flatMap((r) => r.purpose?.split(' ') ?? []));
          // Odloča povečani izrez; branja cele slike štejejo le kot dodaten glas za črko.
          const reads = [...(await reread(worker, v.list[0], word)), ...earlier.filter((r) => /^[A-Z]/.test(r))];
          row.purpose = row.purpose!.replace(code, correctLeadingLetter(code, reads));
        }
      }
      // Okvirji vrstic morajo biti v točkah prikazane slike.
      const base = passes.reduce((a, b) => (b.result.rows.length > a.result.rows.length ? b : a));
      const k = display.height / base.height;
      result.rows = result.rows.map((r) => ({ ...r, y0: r.y0 * k, y1: r.y1 * k }));
      out.usedOcr = true;
    }
    out.pages.push(await toBlob(display));
    out.pageSizes.push({ width: display.width, height: display.height });
    out.results.push(result);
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
        const viewport = page.getViewport({ scale: 3200 / page.getViewport({ scale: 1 }).width });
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
      const scale = Math.min(Math.max(1, 3200 / bitmap.width), 4000 / Math.max(bitmap.width, bitmap.height));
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
