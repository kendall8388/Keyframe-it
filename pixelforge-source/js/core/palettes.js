// Built-in palettes. Fixed palettes are well-known community and hardware palettes (credited
// below); "auto" palettes are made from the picture itself (quantize.js).
import { parseHex } from './color.js';

const P = (id, name, by, hex, note = '') => ({ id, name, by, note, colors: hex.trim().split(/\s+/).map(parseHex) });

export const PALETTES = [
  P('pico8', 'PICO-8', 'Lexaloffle', `
    000000 1d2b53 7e2553 008751 ab5236 5f574f c2c3c7 fff1e8
    ff004d ffa300 ffec27 00e436 29adff 83769c ff77a8 ffccaa`, 'The fantasy console’s 16'),
  P('sweetie16', 'Sweetie 16', 'GrafxKid', `
    1a1c2c 5d275d b13e53 ef7d57 ffcd75 a7f070 38b764 257179
    29366f 3b5dc9 41a6f6 73eff7 f4f4f4 94b0c2 566c86 333c57`),
  P('endesga32', 'Endesga 32', 'Endesga', `
    be4a2f d77643 ead4aa e4a672 b86f50 733e39 3e2731 a22633
    e43b44 f77622 feae34 fee761 63c74d 3e8948 265c42 193c3e
    124e89 0099db 2ce8f5 ffffff c0cbdc 8b9bb4 5a6988 3a4466
    262b44 181425 ff0044 68386c b55088 f6757a e8b796 c28569`),
  P('endesga16', 'Endesga 16', 'Endesga', `
    e4a672 b86f50 743f39 3f2832 9e2835 e53b44 fb922b ffe762
    63c64d 327345 193d3f 4f6781 afbfd2 ffffff 2ce8f4 0484d1`),
  P('slso8', 'SLSO8', 'Luis Miguel Maldonado', `0d2b45 203c56 544e68 8d697a d08159 ffaa5e ffd4a3 ffecd6`, 'Warm sunset 8'),
  P('ammo8', 'Ammo-8', 'rsvp', `040c06 112318 1e3a29 305d42 4d8061 89a257 bedc7f eeffcc`, 'Green 8'),
  P('oil6', 'Oil 6', 'GrafxKid', `fbf5ef f2d3ab c69fa5 8b6d9c 494d7e 272744`),
  P('twilight5', 'Twilight 5', 'Star', `fbbbad ee8695 4a7a96 333f58 292831`),
  P('hollow', 'Hollow', 'Poltergasm', `0f0f1b 565a75 c6b7be fafbf6`),
  P('gameboy', 'Game Boy', 'Nintendo (DMG)', `0f380f 306230 8bac0f 9bbc0f`, 'Four greens'),
  P('c64', 'Commodore 64', 'Pepto', `
    000000 ffffff 68372b 70a4b2 6f3d86 588d43 352879 b8c76f
    6f4f25 433900 9a6759 444444 6c6c6c 9ad284 6c5eb5 959595`),
  P('cga', 'CGA (mode 4)', 'IBM', `000000 55ffff ff55ff ffffff`),
  P('grey4', 'Greys 4', '', `000000 555555 aaaaaa ffffff`),
  P('grey8', 'Greys 8', '', `000000 242424 494949 6d6d6d 929292 b6b6b6 dbdbdb ffffff`),
  P('1bit', '1-bit', '', `000000 ffffff`, 'Black and white'),
];

export const paletteById = (id) => PALETTES.find((p) => p.id === id) || null;

/** Read a palette file: .hex (one colour per line), .gpl (GIMP), .txt (Paint.NET, AARRGGBB), or
 * any text with hex colours in it. Returns [[r,g,b], …] (duplicates removed). */
export function parsePaletteText(text) {
  const out = [], seen = new Set();
  const add = (c) => { if (!c) return; const k = c.join(','); if (!seen.has(k)) { seen.add(k); out.push(c); } };
  const lines = String(text).split(/\r?\n/);
  if (/^GIMP Palette/i.test(lines[0] || '')) {
    for (const l of lines.slice(1)) {
      const m = /^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})/.exec(l);
      if (m) add([+m[1], +m[2], +m[3]].map((v) => Math.min(255, v)));
    }
    return out;
  }
  for (const l of lines) {
    if (/^\s*;/.test(l)) continue;  // Paint.NET comments
    const m = l.match(/#?\b([0-9a-f]{8}|[0-9a-f]{6})\b/i);
    if (!m) continue;
    add(parseHex(m[1].length === 8 ? m[1].slice(2) : m[1]));
  }
  return out;
}

/** A palette from an image: each distinct opaque colour, in reading order (a palette strip or a
 * swatch grid). Gives up past 256 colours: that's a picture, not a palette. */
export function paletteFromPixels(data) {
  const out = [], seen = new Set();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const k = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    if (seen.has(k)) continue;
    seen.add(k); out.push([data[i], data[i + 1], data[i + 2]]);
    if (out.length > 256) return null;
  }
  return out;
}

export const toHexFile = (colors) => colors.map((c) => c.map((v) => v.toString(16).padStart(2, '0')).join('')).join('\n') + '\n';
export const toGpl = (colors, name = 'PixelForge') =>
  `GIMP Palette\nName: ${name}\nColumns: ${Math.min(16, colors.length)}\n#\n` +
  colors.map((c, i) => `${String(c[0]).padStart(3)} ${String(c[1]).padStart(3)} ${String(c[2]).padStart(3)}\tcolor ${i + 1}`).join('\n') + '\n';
