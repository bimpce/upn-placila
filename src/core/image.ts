// Priprava posnetka za prepoznavanje: izravnava osvetlitve, nagib, odstranitev črt tabele.

/** Črno-belo glede na povprečje okolice, zato sence in neenakomerna svetloba ne motijo. 1 = črnilo. */
export function binarize(gray: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.max(12, Math.round(w / 80));
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const total = sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0];
      const mean = total / ((x1 - x0) * (y1 - y0));
      if (gray[y * w + x] < mean * 0.8) ink[y * w + x] = 1;
    }
  }
  return ink;
}

/** Nagib besedila v stopinjah (pozitivno: vrstice padajo proti desni). */
export function skewAngle(ink: Uint8Array, w: number, h: number): number {
  const points: number[] = [];
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (ink[y * w + x]) points.push(x, y);
  const score = (deg: number) => {
    const t = Math.tan((deg * Math.PI) / 180);
    const bins = new Float64Array(h + w);
    for (let i = 0; i < points.length; i += 2) bins[Math.round(points[i + 1] - points[i] * t + w / 2)]++;
    return bins.reduce((s, v) => s + v * v, 0);
  };
  let best = 0, bestScore = score(0);
  const search = (from: number, to: number, step: number) => {
    for (let a = from; a <= to + 1e-9; a += step) {
      const s = score(a);
      if (s > bestScore) [best, bestScore] = [a, s];
    }
  };
  search(-8, 8, 0.5);
  search(best - 0.4, best + 0.4, 0.1);
  return Math.round(best * 10) / 10;
}

/** Izbriše dolge vodoravne in navpične črte (tudi z drobnimi prekinitvami). */
export function removeRules(ink: Uint8Array, w: number, h: number): Uint8Array {
  const erase = new Uint8Array(w * h);
  const sweep = (outer: number, inner: number, at: (o: number, i: number) => number, minRun: number) => {
    for (let o = 0; o < outer; o++) {
      let start = -1, last = -1;
      for (let i = 0; i <= inner; i++) {
        const dark = i < inner && ink[at(o, i)];
        if (dark) {
          if (start < 0) start = i;
          last = i;
        } else if (start >= 0 && (i - last > 2 || i === inner)) {
          if (last - start + 1 >= minRun)
            // Skupaj s po eno sosednjo vrstico na vsaki strani (rob črte).
            for (let n = Math.max(0, o - 1); n <= Math.min(outer - 1, o + 1); n++)
              for (let k = start; k <= last; k++) erase[at(n, k)] = 1;
          start = -1;
        }
      }
    }
  };
  sweep(h, w, (y, x) => y * w + x, Math.max(80, w / 15));
  sweep(w, h, (x, y) => y * w + x, Math.max(60, h / 20));
  return ink.map((v, i) => (erase[i] ? 0 : v));
}

/** Temno ozadje s svetlim besedilom (posnetek zaslona v temnem načinu) obrne. */
export function invertIfDark(gray: Uint8ClampedArray): boolean {
  let dark = 0;
  for (const v of gray) if (v < 110) dark++;
  if (dark <= gray.length / 2) return false;
  for (let i = 0; i < gray.length; i++) gray[i] = 255 - gray[i];
  return true;
}
