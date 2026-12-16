import type { Worker } from 'tesseract.js';

export type OcrStage = 'load' | 'read';
type Progress = (stage: OcrStage, progress: number) => void;

const at = (p: string) => new URL(`${import.meta.env.BASE_URL}${p}`, location.href).href;
let ready: Promise<Worker> | null = null;
let report: Progress = () => {};

/**
 * One Tesseract worker, created on first use and kept: the engine (~4 MB) and the Chinese + English
 * models (~5 MB) download once, then the browser cache and Tesseract's IndexedDB copy serve them.
 * Everything runs in a Web Worker on this device; the photo is never uploaded.
 */
function worker(): Promise<Worker> {
  ready ??= import('tesseract.js')
    .then(({ createWorker }) => createWorker(['chi_sim', 'eng'], 1 /* LSTM only */, {
      workerPath: at('ocr/worker.min.js'),
      corePath: at('ocr/core'),
      langPath: at('ocr/lang'),
      workerBlobURL: false,
      logger: (m) => report(m.status === 'recognizing text' ? 'read' : 'load', m.progress ?? 0),
    }))
    .catch((e) => { ready = null; throw e; });
  return ready;
}

/** Shrink big phone photos (12 MP is slow and no more legible) and drop colour before reading. */
async function prepare(file: Blob): Promise<HTMLCanvasElement> {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, 2200 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  const g = c.getContext('2d')!;
  g.filter = 'grayscale(1) contrast(1.15)';
  g.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return c;
}

export async function readLabel(file: Blob, onProgress: Progress): Promise<string> {
  report = onProgress;
  const [w, image] = await Promise.all([worker(), prepare(file)]);
  const { data } = await w.recognize(image);
  return data.text;
}
