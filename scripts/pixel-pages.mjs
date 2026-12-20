import { buildGallery } from './gallery.mjs'

const button=(url,label)=>`<a class="button primary" href="${url}">${label} ↗</a>`
const stage=(src,caption,pixel=true)=>`<figure class="px-stage"><img class="${pixel?'pixelated':''}" src="/${src}" alt="${caption}"><figcaption>${caption}</figcaption></figure>`
const pair=(a,b)=>`<div class="px-pair">${a}${b}</div>`
function picker(choices) {
  return `<div class="px-stage" data-picker><img src="/${choices[0][1]}" alt="${choices[0][0]}"><div class="actions">${choices.map(([label,url],i)=>`<button type="button" aria-pressed="${i===0}" data-image="/${url}">${label}</button>`).join('')}</div></div>`
}
function converter(kind,source,accept,format) {
  return `<form id="convert" data-kind="${kind}"><fieldset>
    <label>${source}<input type="file" name="source" accept="${accept}" ${kind==='sheet'?'multiple':''} required></label>
    <label>Frame width<select name="width">${[16,32,48,64,96,128].map(n=>`<option value="${n}" ${n===48?'selected':''}>${n} px</option>`).join('')}</select></label>
    <label>Look<select name="look"><option value="clean">Clean</option><option value="outlined">Outlined</option><option value="gameboy">Game Boy</option><option value="retro8">Retro 8</option><option value="pico8">PICO-8</option><option value="painterly">Painterly</option></select></label>
    <button class="button primary" type="submit">Make ${format}</button></fieldset>
    <output aria-live="polite"></output><img hidden alt="Your converted preview"><a hidden download="sprite.${kind==='sheet'?'zip':kind}">Download ${format} ↓</a>
    <p>Runs locally in your browser. Your files stay on this device.</p></form>`
}
const swatches=g=>`<div class="px-swatches" aria-label="${g.look} palette">${g.colours.map(c=>`<span style="background:${c}" title="${c}"></span>`).join('')}</div>`
const walk=(title,...steps)=>`<h2>${title}</h2><ol>${steps.map(s=>`<li>${s}</li>`).join('')}</ol>`
const before=stage('pixelforge-noir-before.webp','Noir · original illustration',false)
const after=stage('pixelforge-noir-pixel.png','Noir · converted pixel sprite')
const docs=`<p>For touch-ups, onion skins and export settings, see the <a href="/docs/pixelforge">PixelForge guide</a>.</p>`

export async function pixelPages() {
  const gallery=await buildGallery()
  const pages=[]
  function add(path,title,description,body,category='PixelForge · quick tools'){
    pages.push({path,title,description,body,category})
  }
  add('/image-to-pixel-art','Image to pixel art converter','Turn a photo, illustration or render into a pixel art PNG. Choose the width and palette, then download a transparent sprite for free.',
    pair(before+after,converter('png','Choose a PNG, JPEG or WebP','image/png,image/jpeg,image/webp','PNG'))+
    walk('Keep the silhouette readable','Start at 48 pixels wide. Look at the hands and face at actual game size. If they merge into the body, try 64 pixels.',
    'Choose Painterly for busy photos or Outlined for transparent characters. Background removal is available in the full editor.',
    'Export at native resolution. Use nearest-neighbour filtering when you enlarge the PNG in a game engine.')+
    button('/pixelforge#sample','Edit the Noir example')+docs)
  add('/gif-to-pixel-art','GIF to pixel art converter','Convert an animated GIF to pixel art with one palette for the whole loop. Download the GIF with its original frame holds.',
    pair(stage('pixelforge-knight.gif','Knight · one palette through the attack'),converter('gif','Choose an animated GIF','image/gif','GIF'))+
    walk('Fix flicker without speeding up the action','Pick a GIF with distinct poses. Try Clean first to see what survives at 48 px.',
    'Watch the edges of your character. If the colours crawl between frames, try a fixed palette such as Game Boy.',
    'Check the longest pause in the result. GIF stores delays in 10 ms steps. In the full editor you can adjust individual holds or export timing JSON.')+
    button('/pixelforge#knight','Edit the knight')+docs)
  add('/sprite-sheet-maker','Free sprite sheet maker','Pack numbered images or a GIF into a PNG sprite sheet and JSON. Download both in one ZIP, with each frame’s position and duration.',
    pair(`<div>${stage('sprout/sprout-pico8.gif','Sprout Bot · idle and walk')}<p>Eight 32 × 32 frames in the <a href="/gallery/sprout-pico8">original strip</a></p><img class="px-strip" src="/sprout/sprout-pico8.png" alt="Sprout idle poses followed by walk poses"></div>`,
    converter('sheet','Choose frames or a GIF','image/png,image/jpeg,image/webp,image/gif','PNG + JSON'))+
    walk('From frames to a working sheet','Use the same canvas and foot position for each pose. Files are sorted naturally, so walk2 comes before walk10.',
    'Choose a width. The sheet uses a common cell size. GIF frames keep their delays and still images start at 100 ms each.',
    'Unzip the result. Keep sprite.png and sprite.json together. To check the sequence, drop both into PixelForge. For named rows and alignment, start in the full editor.')+
    button('/pixelforge?starter=sprout','Try a tagged sheet')+'<p><a href="/learn/sprite-sheet-to-godot">Import a sprite sheet into Godot</a></p>')
  add('/photo-to-3d-model','Photo to 3D model with MeshForge','Generate a textured 3D model from an image, inspect the mesh, then export a GLB or render sprites. Generation uses your own paid fal.ai key.',
    pair(picker([['Orc render','studio-meshforge-orc.webp'],['Walk cycle','studio-meshforge-orc-walk.webp'],['Pixel sprite','sprite-puppeteer-orc-pixel-still.webp']]),
    `<div><h2>Choose the output you need</h2><p>Switch views to compare a character render, movement and a game sprite. Keep the model for a 3D game or bake its movement into a 2D sheet.</p>${button('/meshforge','Open MeshForge')}</div>`)+
    walk('Prepare an image for reconstruction','Choose a sharp, well-lit view of a single subject. Keep hands clear of the body and avoid cropping feet or accessories.',
    'Select image input and a generation model. Check provider cost before submitting. Generation sends the image to the provider. You can also open your own existing model without generating one.',
    'Orbit the result to inspect hidden surfaces before rigging. A single photo leaves the back of the model up to the generator. Export GLB once the shape looks right.')+
    '<p><a href="/docs/meshforge">MeshForge controls</a> · <a href="/learn/model-to-game-sprites">Render a model to game sprites</a></p>','MeshForge · workflow')
  add('/sprite-animator','Free sprite animator','Turn a sprite sheet into a playable character. Preview poses, rig a sprite, test it in an arena and export animations with Sprite Puppeteer.',
    pair(picker([['Pixel idle','sprite-puppeteer-orc-pixel-idle.webp'],['HD idle','sprite-puppeteer-orc-hd-idle.webp'],['Still pose','sprite-puppeteer-orc-pixel-still.webp']]),
    `<div><h2>Try a character first</h2><p>Compare the same idle at two resolutions. Watch where the feet meet the ground. Keep that point fixed as the body moves.</p>${button('/sprite-puppeteer#knight','Play with the knight')}</div>`)+
    walk('Make a loop feel grounded','Import a sheet or rig a character in Sprite Puppeteer. Separate idle and walk into named clips.',
    'Step through the contact poses. If a foot slides while planted, align the frames in PixelForge before adjusting playback speed.',
    'Test the transition in the arena. Return to idle and check for a jump in scale or position before exporting.')+
    '<p><a href="/docs/sprite-puppeteer">Follow the Sprite Puppeteer guide</a></p>','Sprite Puppeteer · workflow')
  add('/aseprite-alternative','A free browser alternative to Aseprite','Compare PixelForge and Aseprite for converting artwork, editing frames and exporting game sprites. Try a palette swap directly in the browser.',
    pair(picker(gallery.map(g=>[g.look,g.file.slice(1)+'.gif'])),
    `<div><h2>Which fits your workflow?</h2><p>Use PixelForge for converting a render or GIF, comparing palettes across frames and exporting a sheet without installing anything.</p><p>Choose <a href="https://www.aseprite.org/">Aseprite</a> for a desktop drawing workflow with layered cels and native .aseprite projects. PixelForge imports rendered frames and sheet metadata. It cannot round-trip an editable .aseprite file.</p>${button('/pixelforge?starter=sprout','Try the same sprite')}</div>`)+
    walk('Move a project between editors','Keep the layered original in Aseprite. Export a PNG sheet and JSON with tags and durations.',
    'Open both files together in PixelForge. Check that idle and walk play separately before choosing a palette.',
    'Export a new sheet and JSON. Keep the original files for future layer edits.')+docs,'Pixel art · tool comparison')
  add('/gallery','Free pixel art sprite gallery','Download Sprout Bot in four styles. Each CC0 pack includes idle and walk animations, a PNG sheet, timing JSON, palette, source files and conversion settings.',
    `<div class="px-cards">${gallery.map(g=>`<div class="px-card"><a href="${g.path}"><img class="pixelated" src="${g.file}.gif" alt="">${g.title}</a>${swatches(g)}<p>32 × 32 · ${g.used} colours used · 8 frames</p></div>`).join('')}</div>
    <p>These are four conversions of one original Studio character. You can use them in personal and commercial games. No account or attribution required. <a href="/pixel-art-benchmarks">Compare the files</a> or browse <a href="/examples">editable skeletal animation projects</a>.</p>`,'Studio gallery · CC0')
  for(const g of gallery) add(g.path,g.title+' sprite pack',`Free ${g.look} sprite sheet with eight 32 × 32 poses, idle and walk clips, ${g.used} visible colours and variable timing. Remix in PixelForge or download the source.`,
    pair(stage(g.file.slice(1)+'.gif',g.title+' · full loop')+swatches(g),
    `<div><h2>Remix this sprite</h2><p>${g.note}</p><div class="actions">${button('/pixelforge?starter=sprout&amp;look='+g.id,'Remix in Studio')}<a class="button" download href="${g.file}.zip">Project ZIP ↓</a></div><p>${['png','json','gif','hex'].map((ext,i)=>`<a download href="${g.file}.${ext}">${['PNG sheet','Timing JSON','Animated GIF','HEX palette'][i]}</a>`).join(' · ')}</p></div>`)+
    `<h2>Idle, then walk</h2><img class="px-strip" src="${g.file}.png" alt="${g.look} sprite strip showing idle frames 1–4 and walk frames 5–8"><p>Idle holds for 220, 140, 220 and 140 ms. Each step of the walk lasts 100 ms. Drop the PNG and JSON together into PixelForge to restore both clips.</p><p>Keyframe.it original · <a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0</a> · <a href="/pixel-art-benchmarks">Compare all four conversions</a></p>`,'Studio gallery · CC0')
  add('/pixel-art-benchmarks','Pixel art conversion benchmarks','Compare four PixelForge presets on the same eight frames. See visible colour counts, silhouette coverage and actual GIF download sizes.',
    `<div class="px-board"><table><thead><tr><th>Look</th><th>Colours used</th><th>Opaque pixels</th><th>GIF bytes</th></tr></thead><tbody>${gallery.map(g=>`<tr><td><a href="${g.path}">${g.look}</a></td><td>${g.used}</td><td>${g.painted}</td><td>${g.bytes}</td></tr>`).join('')}</tbody></table></div>`+
    pair(picker(gallery.map(g=>[g.look,g.file.slice(1)+'.gif'])),`<div><h2>What changes?</h2><p>Compare the leaf and feet. An outside outline adds solid pixels. A fixed palette may include many more colours than this small sprite actually uses. GIF size also depends on the pattern of repeated pixels.</p><p>These measurements describe this character. A detailed photo or a longer animation will give different results.</p></div>`)+
    walk('Reproduce the comparison','Open the <a href="/pixelforge?starter=sprout">Sprout Bot starter</a>. Keep the original 32 px width with no padding or trimming.',
    'Apply each look from the same default settings. Export all eight frames at 1× scale, retaining the 1,120 ms loop.',
    'The build runs the <a href="https://github.com/kendall8388/Keyframe-it/blob/main/scripts/gallery.mjs">same conversion and GIF encoder</a> for each row. It counts distinct visible RGB values and sums non-transparent pixels over all 8,192 positions.'),'PixelForge · measured examples')
  return pages.map(({path,title,description,body,category})=>({path,title,description,
    body:`<main id="main" class="pixel-page"><p class="eyebrow">${category}</p><h1>${title}</h1><p>${description}</p>${body}<nav class="px-related" aria-label="Explore Studio">${pages.filter(p=>p.path!==path&&!p.path.startsWith('/gallery/')).map(p=>`<a href="${p.path}">${p.title}</a>`).join('')}<a href="/spine-alternative">Spine alternative</a></nav></main>`}))
}
