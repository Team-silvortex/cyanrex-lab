import { COVER_BYTES, COVER_HEIGHT, COVER_WIDTH } from "./snapshot";

export const MAX_PREVIEW_BYTES = 512 * 1024;
export const MAX_IMAGE_BYTES = 4 * 1024 ** 2;
const MAX_TEXT_BYTES = 64 * 1024 ** 2;
const MAX_SIDE = 8192;
const MAX_PIXELS = 16 * 1024 ** 2;

export function previewKind(file: File) {
  if (!Number.isSafeInteger(file.size) || file.size <= 0) return "none";
  if (file.size <= MAX_IMAGE_BYTES && /\.(?:png|jpe?g)$/i.test(file.name)) return "image";
  if (file.size <= MAX_TEXT_BYTES && /\.(?:txt|md|markdown|mdown|csv|tsv|json|log|srt)$/i.test(file.name)) return "text";
  return "none";
}

export async function readExcerpt(file: File, signal: AbortSignal) {
  signal.throwIfAborted();
  if (previewKind(file) !== "text") throw new Error("preview");
  const end = Math.min(file.size, MAX_PREVIEW_BYTES);
  const bytes = await file.slice(0, end).arrayBuffer();
  signal.throwIfAborted();
  if (bytes.byteLength !== end) throw new Error("read");
  const partial = end < file.size;
  try {
    // Leave incomplete UTF-8 at the boundary unrendered. Never interpret markup.
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: partial });
    if (text.includes("\0")) throw new Error();
    return { text, partial };
  } catch { throw new Error("preview"); }
}

function checkDimensions(width: number, height: number) {
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
    throw new Error("preview");
  }
}

/** Bound a user-picked PNG or JPEG before handing it to the local browser's decoder. */
export function inspectImage(header: Uint8Array) {
  const data = new DataView(header.buffer, header.byteOffset, header.length);
  if (header.length >= 24 && data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a &&
      data.getUint32(8) === 13 && data.getUint32(12) === 0x49484452) {
    checkDimensions(data.getUint32(16), data.getUint32(20));
    return "image/png";
  }
  if (header.length >= 2 && data.getUint16(0) === 0xffd8) {
    let i = 2;
    while (i + 4 <= header.length && header[i] === 0xff) {
      const marker = header[i + 1];
      const length = data.getUint16(i + 2);
      if (length < 2 || i + length + 2 > header.length || marker === 0xda || marker === 0xd9) break;
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        if (length < 11) break;
        checkDimensions(data.getUint16(i + 7), data.getUint16(i + 5));
        return "image/jpeg";
      }
      i += length + 2;
    }
  }
  throw new Error("preview");
}

// No image containers, URLs, EXIF or custom dimensions are ever accepted from the sender.
export function encodeCover(pixels: Uint8ClampedArray) {
  if (pixels.length !== COVER_BYTES * 2) throw new Error("preview");
  const words = new DataView(new ArrayBuffer(COVER_BYTES));
  for (let i = 0; i < pixels.length; i += 4) {
    words.setUint16(i / 2, (pixels[i] >> 3) << 11 | (pixels[i + 1] >> 2) << 5 | pixels[i + 2] >> 3);
  }
  return btoa(String.fromCharCode(...new Uint8Array(words.buffer)));
}

export function decodeCover(cover: string) {
  if (cover.length !== COVER_BYTES / 3 * 4) throw new Error("preview");
  const bytes = atob(cover);
  if (bytes.length !== COVER_BYTES) throw new Error("preview");
  const pixels = new Uint8ClampedArray(COVER_BYTES * 2);
  for (let i = 0; i < bytes.length; i += 2) {
    const rgb = (bytes.charCodeAt(i) << 8) | bytes.charCodeAt(i + 1);
    pixels[i * 2] = (rgb >> 11) * 255 / 31;
    pixels[i * 2 + 1] = ((rgb >> 5) & 63) * 255 / 63;
    pixels[i * 2 + 2] = (rgb & 31) * 255 / 31;
    pixels[i * 2 + 3] = 255;
  }
  return pixels;
}

function raster(bitmap: ImageBitmap, width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("preview");
  const scale = Math.min(width / bitmap.width, height / bitmap.height);
  const w = bitmap.width * scale, h = bitmap.height * scale;
  ctx.fillStyle = "#f3f8f7";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h);
  return ctx;
}

async function fromImage<T>(file: File, signal: AbortSignal, draw: (bitmap: ImageBitmap) => T) {
  signal.throwIfAborted();
  if (previewKind(file) !== "image") throw new Error("preview");
  const header = await file.slice(0, 65536).arrayBuffer();
  signal.throwIfAborted();
  const type = inspectImage(new Uint8Array(header));
  const source = file.slice(0, file.size, type);
  const bitmap = await createImageBitmap(source).catch(() => { throw new Error("preview"); });
  try {
    signal.throwIfAborted();
    checkDimensions(bitmap.width, bitmap.height);
    return draw(bitmap);
  } finally { bitmap.close(); }
}

export function makeCover(file: File, signal: AbortSignal) {
  return fromImage(file, signal, bitmap => {
    const ctx = raster(bitmap, COVER_WIDTH, COVER_HEIGHT);
    return encodeCover(ctx.getImageData(0, 0, COVER_WIDTH, COVER_HEIGHT).data);
  });
}

export function imagePreview(file: File, signal: AbortSignal) {
  return fromImage(file, signal, bitmap => {
    for (const side of [1440, 960, 640, 320]) {
      const ratio = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const ctx = raster(bitmap, Math.ceil(bitmap.width * ratio), Math.ceil(bitmap.height * ratio));
      const url = ctx.canvas.toDataURL("image/jpeg", 0.84);
      if (url.startsWith("data:image/jpeg;base64,") && url.length <= MAX_PREVIEW_BYTES) return url;
    }
    throw new Error("preview");
  });
}
