import { availableParallelism } from 'node:os';
import sharp from 'sharp';

export const SIZE = 512;
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

sharp.concurrency(1);
sharp.cache(false);

// Одновременно декодируем не больше пары картинок: 300 отправок разом не съедят память.
let free = Math.max(1, Math.min(4, availableParallelism()));
const waiting = [];
const acquire = () => (free > 0 ? (free--, Promise.resolve()) : new Promise((r) => waiting.push(r)));
const release = () => (waiting.length ? waiting.shift()() : free++);

export function looksLikeToy(buf) {
  return Buffer.isBuffer(buf) && buf.length > 57
    && buf.subarray(0, 8).equals(SIGNATURE)
    && buf.toString('latin1', 12, 16) === 'IHDR'
    && buf.readUInt32BE(16) === SIZE && buf.readUInt32BE(20) === SIZE;
}

/** Полностью перекодирует PNG: метаданные и посторонние данные не сохраняются. null = файл битый, 'empty' = рисунка нет. */
export async function normalizePng(buf) {
  if (!looksLikeToy(buf)) return null;
  await acquire();
  try {
    const { data, info } = await sharp(buf, { limitInputPixels: SIZE * SIZE, failOn: 'error' })
      .ensureAlpha()
      .toColourspace('srgb')
      .raw({ depth: 'uchar' })
      .toBuffer({ resolveWithObject: true });
    // Почти прозрачное делаем пустым, остальное видимым: спрятать рисунок от модератора нельзя.
    let visible = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 24) data[i - 3] = data[i - 2] = data[i - 1] = data[i] = 0;
      else visible++;
    }
    if (visible < 60) return 'empty';
    return await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png({ compressionLevel: 7 }).toBuffer();
  } catch {
    return null;
  } finally {
    release();
  }
}
