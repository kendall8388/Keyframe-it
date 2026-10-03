// Colour maths for PixelForge. Everything that compares or averages colours works in Oklab
// (perceptually even: equal distances look equally different) or in linear light (averaging).
// 8-bit sRGB only at the edges: decoding the source and writing the result.

/** sRGB byte → linear light, as a 256-entry table */
export const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** linear light (0..1) → sRGB byte */
export function toByte(l) {
  if (l <= 0) return 0;
  if (l >= 1) return 255;
  const c = l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
  return Math.round(c * 255);
}

/** linear RGB → Oklab, written into out[o..o+2] */
export function linToLab(r, g, b, out, o = 0) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[o] = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  out[o + 1] = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  out[o + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  return out;
}

/** Oklab → linear RGB (unclamped), written into out[o..o+2] */
export function labToLin(L, a, b, out, o = 0) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  out[o] = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  out[o + 1] = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  out[o + 2] = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
  return out;
}

const tmp = new Float32Array(3);
/** sRGB bytes → Oklab */
export function rgbToLab(r, g, b, out = new Float32Array(3), o = 0) {
  return linToLab(LIN[r], LIN[g], LIN[b], out, o);
}
/** Oklab → [r, g, b] bytes (clamped into the sRGB gamut) */
export function labToRgb(L, a, b) {
  labToLin(L, a, b, tmp);
  return [toByte(tmp[0]), toByte(tmp[1]), toByte(tmp[2])];
}

/** '#rgb' / '#rrggbb' / 'rrggbb' → [r, g, b], or null */
export function parseHex(s) {
  let h = String(s || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.replace(/./g, (c) => c + c);
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const toHex = ([r, g, b]) => '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);

/** squared Oklab distance */
export const dist2 = (a, i, b, j) => {
  const d0 = a[i] - b[j], d1 = a[i + 1] - b[j + 1], d2 = a[i + 2] - b[j + 2];
  return d0 * d0 + d1 * d1 + d2 * d2;
};

/** A palette ready for matching: rgb bytes and Oklab, both flat. */
export function makePalette(colors) {
  const n = colors.length;
  const rgb = new Uint8Array(n * 3), lab = new Float32Array(n * 3);
  colors.forEach((c, i) => {
    rgb[i * 3] = c[0]; rgb[i * 3 + 1] = c[1]; rgb[i * 3 + 2] = c[2];
    rgbToLab(c[0], c[1], c[2], lab, i * 3);
  });
  return { n, rgb, lab, colors: colors.map((c) => [c[0], c[1], c[2]]) };
}

/** Index of the palette colour nearest to Oklab (L, a, b); skip = an index to leave out */
export function nearest(pal, L, a, b, skip = -1) {
  let best = 0, bd = Infinity;
  const lab = pal.lab;
  for (let i = 0, o = 0; i < pal.n; i++, o += 3) {
    if (i === skip) continue;
    const d0 = lab[o] - L, d1 = lab[o + 1] - a, d2 = lab[o + 2] - b;
    const d = d0 * d0 + d1 * d1 + d2 * d2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/** Small deterministic random numbers (so the same image and settings always give the same result) */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
