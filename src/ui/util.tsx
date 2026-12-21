import { useEffect, useRef } from 'react';
import { QUIET, rasterize, type Matrix } from '../core/qr';

export function QrCanvas({ matrix, label }: { matrix: Matrix; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => draw(ref.current!, matrix, 6), [matrix]);
  return <canvas ref={ref} className="qr" role="img" aria-label={label} />;
}

function draw(c: HTMLCanvasElement, matrix: Matrix, scale: number) {
  const r = rasterize(matrix, scale);
  c.width = c.height = (matrix.size + 2 * QUIET) * scale;
  c.getContext('2d')!.putImageData(new ImageData(r.data, r.width, r.height), 0, 0);
}

export function qrPng(matrix: Matrix): Promise<Blob> {
  const c = document.createElement('canvas');
  draw(c, matrix, 10);
  return new Promise((res) => c.toBlob((b) => res(b!), 'image/png'));
}

export function download(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const today = () => new Date().toLocaleDateString('sv-SE');
