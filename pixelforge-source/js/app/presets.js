// Looks: starting points that set several options at once. They leave the size alone
// (that depends on the picture and the game) unless they say otherwise.
export const LOOKS = [
  { id: 'clean', name: 'Clean', hint: 'Crisp edges, 16 colours of its own, no dithering. A good first try for characters and props.',
    set: { resample: 'dominant', lines: 1, prep: { smooth: 0 }, palette: { mode: 'auto', count: 16, accents: true }, dither: { style: 'none' }, cleanup: { strays: true, silhouette: true }, outline: { style: 'none' } } },
  { id: 'outlined', name: 'Outlined', hint: 'A dark one-pixel outline round the sprite, so it reads on any background.',
    set: { resample: 'dominant', lines: 1.5, palette: { mode: 'auto', count: 16, accents: true }, dither: { style: 'none' }, cleanup: { strays: true, silhouette: true }, outline: { style: 'outside', corners: false, color: null } } },
  { id: 'selout', name: 'Shaded edge', hint: 'Edges shaded from each area’s own colour, darker away from the light (“selout”). Softer than a black line.',
    set: { resample: 'dominant', lines: 1, palette: { mode: 'auto', count: 20, accents: true }, dither: { style: 'none' }, cleanup: { strays: true, silhouette: true }, outline: { style: 'selout', corners: false } } },
  { id: 'painterly', name: 'Painterly', hint: 'Smooths photos and busy renders into flat patches first. Best for photos and AI images.',
    set: { resample: 'dominant', lines: 0.5, prep: { smooth: 1, saturation: 0.1, contrast: 0.08 }, palette: { mode: 'auto', count: 24, accents: true }, dither: { style: 'bayer4', amount: 0.35, smoothOnly: true }, cleanup: { strays: true, silhouette: true }, outline: { style: 'none' } } },
  { id: 'retro8', name: 'Retro 8', hint: 'Eight colours with an ordered dither in the gradients. Steady when animated.',
    set: { resample: 'dominant', palette: { mode: 'auto', count: 8, accents: true }, dither: { style: 'bayer4', amount: 0.7, smoothOnly: false }, cleanup: { strays: true, silhouette: true }, outline: { style: 'none' } } },
  { id: 'pico8', name: 'PICO-8', hint: 'The PICO-8 palette, a light checker dither.',
    set: { palette: { mode: 'fixed', id: 'pico8' }, dither: { style: 'checker', amount: 0.45, smoothOnly: true }, cleanup: { strays: true, silhouette: true }, outline: { style: 'none' } } },
  { id: 'gameboy', name: 'Game Boy', hint: 'Four greens and a fine dither.',
    set: { palette: { mode: 'fixed', id: 'gameboy' }, prep: { contrast: 0.15 }, dither: { style: 'bayer4', amount: 0.8, smoothOnly: false }, cleanup: { strays: true, silhouette: true }, outline: { style: 'none' } } },
  { id: 'endesga', name: 'Endesga 32', hint: 'The best-fitting 16 colours out of Endesga 32, so a set of sprites shares one palette.',
    set: { palette: { mode: 'fit', id: 'endesga32', count: 16 }, dither: { style: 'none' }, cleanup: { strays: true, silhouette: true }, outline: { style: 'none' } } },
  { id: 'onebit', name: '1-bit', hint: 'Black and white with a Bayer dither: newspaper and Playdate style.',
    set: { palette: { mode: 'fixed', id: '1bit' }, prep: { contrast: 0.1 }, dither: { style: 'bayer8', amount: 1, smoothOnly: false }, cleanup: { strays: false, silhouette: true }, outline: { style: 'none' } } },
  { id: 'icon', name: 'Icon 32', hint: 'A 32 px icon: few colours, an outline, nothing fiddly.',
    set: { size: { width: 32, lock: true }, resample: 'dominant', lines: 2, palette: { mode: 'auto', count: 12, accents: true }, dither: { style: 'none' }, cleanup: { strays: true, silhouette: true }, outline: { style: 'outside', corners: false, color: null } } },
];

/** Settings with a look applied over them (deep for the setting groups) */
export function applyLook(settings, look) {
  const out = JSON.parse(JSON.stringify(settings));
  for (const [k, v] of Object.entries(look.set)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object') Object.assign(out[k], v);
    else out[k] = v;
  }
  // the look's own smoothing and colour punch; brightness, hue and gamma stay as you set them
  out.prep = { ...settings.prep, smooth: 0, saturation: 0, contrast: 0, ...(look.set.prep || {}) };
  return out;
}
