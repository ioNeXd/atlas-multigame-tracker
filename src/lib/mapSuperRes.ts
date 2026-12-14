/**
 * Client-side HD Super-Resolution & Luminance-Preserving Unsharp Mask engine
 * for official game tactical satellite minimaps (LoL Summoner's Rift & Deadlock Midtown).
 *
 * Pipeline:
 * 1. Loads the CORS-enabled official PNG (`512x512` or `1024x1024`).
 * 2. Progressively upscales in 2x stages up to `2048x2048` using high-quality bicubic/Lanczos
 *    canvas resampling so diagonal lane borders & jungle edges avoid single-jump mushiness.
 * 3. Applies a fast luminance-only 3x3 Unsharp Mask with noise-floor threshold so edges stay
 *    razor-sharp at 1x..4x zoom without color fringing or haloing.
 * 4. Caches the resulting `blob:` URL per source URL so tab/layer switches are instant.
 */

export interface SuperResMapResult {
  url: string;
  sourceWidth: number;
  sourceHeight: number;
  outputSize: number;
  enhanced: boolean;
}

const superResCache = new Map<string, Promise<SuperResMapResult>>();

function loadCorsImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = url;
  });
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

/**
 * Progressive 2x-per-step upscaler to targetSize (capped at 2048px for snappy CPU budget).
 */
function progressiveUpscale(
  img: HTMLImageElement,
  targetSize: number
): HTMLCanvasElement {
  const srcW = Math.max(1, img.naturalWidth || img.width);
  const srcH = Math.max(1, img.naturalHeight || img.height);

  let currentW = srcW;
  let currentH = srcH;
  let currentCanvas = createCanvas(currentW, currentH);
  let ctx = currentCanvas.getContext('2d');
  if (!ctx) return currentCanvas;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, currentW, currentH);

  while (currentW < targetSize || currentH < targetSize) {
    const nextW = Math.min(targetSize, Math.round(currentW * 2));
    const nextH = Math.min(targetSize, Math.round(currentH * 2));
    const nextCanvas = createCanvas(nextW, nextH);
    const nextCtx = nextCanvas.getContext('2d');
    if (!nextCtx) break;
    nextCtx.imageSmoothingEnabled = true;
    nextCtx.imageSmoothingQuality = 'high';
    nextCtx.drawImage(currentCanvas, 0, 0, nextW, nextH);
    currentCanvas = nextCanvas;
    currentW = nextW;
    currentH = nextH;
  }

  return currentCanvas;
}

/**
 * Fast luminance-preserving 3x3 Unsharp Mask with edge threshold.
 * Sharpens fine map structure (walls, river banks, lanes, tunnels) without chromatic artifacts.
 */
function applyLuminanceUnsharpMask(
  canvas: HTMLCanvasElement,
  amount = 0.58,
  threshold = 5
): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const totalPixels = w * h;

  // Precompute Rec.709 luminance buffer for fast inner loop
  const luma = new Float32Array(totalPixels);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    luma[p] = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }

  for (let y = 1; y < h - 1; y += 1) {
    const rowOff = y * w;
    for (let x = 1; x < w - 1; x += 1) {
      const idx = rowOff + x;
      const alpha = data[idx * 4 + 3];
      if (alpha < 12) continue;

      const center = luma[idx];
      // Weighted 3x3 Gaussian-like local average (sum of weights = 16)
      const blur =
        (luma[idx - w - 1] +
          2 * luma[idx - w] +
          luma[idx - w + 1] +
          2 * luma[idx - 1] +
          4 * center +
          2 * luma[idx + 1] +
          luma[idx + w - 1] +
          2 * luma[idx + w] +
          luma[idx + w + 1]) *
        0.0625;

      const diff = center - blur;
      if (Math.abs(diff) < threshold) continue;

      const delta = diff * amount;
      const p4 = idx * 4;
      const r = data[p4] + delta;
      const g = data[p4 + 1] + delta;
      const b = data[p4 + 2] + delta;
      data[p4] = r < 0 ? 0 : r > 255 ? 255 : r;
      data[p4 + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      data[p4 + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Generates (and caches) an HD 2048x2048 sharpened version of an official satellite map PNG.
 * Falls back transparently to the original URL if running outside the browser or if canvas
 * export is blocked by CORS.
 */
export function getSuperResolvedMapUrl(
  sourceUrl: string,
  options?: { targetSize?: number; sharpenAmount?: number }
): Promise<SuperResMapResult> {
  const targetSize = options?.targetSize ?? 2048;
  const sharpenAmount = options?.sharpenAmount ?? 0.62;
  const cacheKey = `${sourceUrl}|${targetSize}|${sharpenAmount}`;

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve({
      url: sourceUrl,
      sourceWidth: 0,
      sourceHeight: 0,
      outputSize: 0,
      enhanced: false,
    });
  }

  const existing = superResCache.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<SuperResMapResult> => {
    try {
      const img = await loadCorsImage(sourceUrl);
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      const effectiveTarget = Math.max(srcW, srcH, targetSize);

      const canvas = progressiveUpscale(img, effectiveTarget);
      // Stronger sharpening for lower-res 512px LoL minimaps, gentler for 1024px Deadlock maps
      const adaptiveAmount = srcW <= 600 ? Math.min(0.85, sharpenAmount + 0.16) : sharpenAmount;
      applyLuminanceUnsharpMask(canvas, adaptiveAmount, 4.5);

      const blobUrl = await new Promise<string | null>((resolve) => {
        canvas.toBlob((blob) => {
          if (!blob) {
            resolve(null);
            return;
          }
          resolve(URL.createObjectURL(blob));
        }, 'image/png');
      });

      if (blobUrl) {
        return {
          url: blobUrl,
          sourceWidth: srcW,
          sourceHeight: srcH,
          outputSize: canvas.width,
          enhanced: true,
        };
      }

      return {
        url: canvas.toDataURL('image/png'),
        sourceWidth: srcW,
        sourceHeight: srcH,
        outputSize: canvas.width,
        enhanced: true,
      };
    } catch {
      return {
        url: sourceUrl,
        sourceWidth: 0,
        sourceHeight: 0,
        outputSize: 0,
        enhanced: false,
      };
    }
  })();

  superResCache.set(cacheKey, task);
  return task;
}
