import { decode } from 'fast-png';

export const SAMPLE_RADIUS = 4;
const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Decodes a PNG thumbnail from a `file://` URI. */
export async function readPng(uri: string): Promise<Png> {
  const blob = await (await fetch(uri)).blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Could not read ${uri}`));
    reader.readAsDataURL(blob);
  });
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const png = decode(base64ToBytes(base64));
  return {
    width: png.width,
    height: png.height,
    channels: png.channels,
    data: png.data,
  };
}

/** Average 8-bit RGB of the square around (x, y). */
export function averageColour(png: Png, x: number, y: number): Rgb {
  let red = 0;
  let green = 0;
  let blue = 0;
  let count = 0;
  for (let dy = -SAMPLE_RADIUS; dy <= SAMPLE_RADIUS; dy++) {
    for (let dx = -SAMPLE_RADIUS; dx <= SAMPLE_RADIUS; dx++) {
      const offset = ((y + dy) * png.width + (x + dx)) * png.channels;
      red += png.data[offset]!;
      green += png.data[offset + 1]!;
      blue += png.data[offset + 2]!;
      count += 1;
    }
  }
  return [red / count, green / count, blue / count];
}

/** Standard deviation of the mean of R, G and B over the same square averageColour samples. */
export function luminanceSpread(png: Png, x: number, y: number): number {
  const values: number[] = [];
  for (let dy = -SAMPLE_RADIUS; dy <= SAMPLE_RADIUS; dy++) {
    for (let dx = -SAMPLE_RADIUS; dx <= SAMPLE_RADIUS; dx++) {
      const offset = ((y + dy) * png.width + (x + dx)) * png.channels;
      values.push(
        (png.data[offset]! + png.data[offset + 1]! + png.data[offset + 2]!) / 3
      );
    }
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function base64ToBytes(base64: string): Uint8Array {
  const digits = base64
    .replace(/[^A-Za-z0-9+/]/g, '')
    .split('')
    .map((character) => BASE64_ALPHABET.indexOf(character));
  const bytes = new Uint8Array(Math.floor((digits.length * 3) / 4));
  for (let i = 0; i < bytes.length; i++) {
    const bitOffset = i * 8;
    const digit = Math.floor(bitOffset / 6);
    const shift = bitOffset % 6;
    const pair = digits[digit]! * 64 + (digits[digit + 1] ?? 0);
    bytes[i] = Math.floor(pair / 2 ** (4 - shift)) % 256;
  }
  return bytes;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type Rgb = [number, number, number];

export type Png = {
  width: number;
  height: number;
  channels: number;
  data: ArrayLike<number>;
};
