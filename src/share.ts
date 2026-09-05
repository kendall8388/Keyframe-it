import { parseDoc, repairDocGraph } from './io'
import type { SkeletonDoc } from './types'
export const MAX_SHARE_BYTES = 2_000_000
export const MAX_SHARE_TOKEN = 64_000
const tooLarge = 'This project is too large for a share link. Export a standalone HTML player and project JSON instead.'

// Links carry a snapshot in the fragment, not a server upload. Bound both the
// compressed input and expanded document before handing untrusted data to a renderer.
export function validateShareDoc(text: string): SkeletonDoc {
  if (new TextEncoder().encode(text).length > MAX_SHARE_BYTES) throw new Error(tooLarge)
  const value = JSON.parse(text)
  let nodes = 0
  function visit(x: unknown, depth: number) {
    if (++nodes > 150_000 || depth > 32) throw new Error('Shared project is too complex.')
    if (typeof x === 'number' && (!Number.isFinite(x) || Math.abs(x) > 1e7)) throw new Error('Invalid shared project number.')
    if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) {
      if (['__proto__', 'constructor', 'prototype'].includes(k)) throw new Error('Invalid shared project property.')
      visit(v, depth + 1)
    }
  }
  visit(value, 0)
  const doc = parseDoc(text)
  for (const [list, limit] of [[doc.bones,256],[doc.slots,512],[doc.images,64],[doc.animations,32]] as const) {
    if (!Array.isArray(list) || list.length > limit || list.some(x=>!x || typeof x !== 'object' || typeof x.id !== 'string')) throw new Error('Unsupported shared project structure.')
    if (new Set(list.map(x=>x.id)).size !== list.length) throw new Error('Duplicate shared project IDs.')
  }
  const transform = (x: any) => x && ['x','y','rotation','scaleX','scaleY'].every(k=>typeof x[k] === 'number' && Number.isFinite(x[k]))
  if (doc.bones.some(b=>!transform(b.setup) || typeof b.length !== 'number')) throw new Error('Invalid bone in shared project.')
  if (doc.slots.some(s=>!transform(s.offset))) throw new Error('Invalid part in shared project.')
  let pixels = 0
  for (const image of doc.images) {
    if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image.src)) throw new Error('Share links require embedded PNG, JPEG or WebP images.')
    if (!(image.width > 0 && image.height > 0 && image.width <= 4096 && image.height <= 4096)) throw new Error('Shared image dimensions are unsupported.')
    pixels += image.width * image.height
    // Share rendered artwork, not hidden source layers or original imports.
    delete image.editorDocument; delete image.themeBase; delete image.psdSource
  }
  if (pixels > 32e6) throw new Error('Shared images are too large.')
  for (const anim of doc.animations) {
    if (!(anim.duration > 0 && anim.duration <= 120) || !anim.tracks || typeof anim.tracks !== 'object') throw new Error('Invalid shared animation.')
    for (const track of Object.values(anim.tracks)) if (!track || !Array.isArray(track.keys) || track.keys.some(k=>!transform(k.value))) throw new Error('Invalid shared keyframe.')
  }
  return repairDocGraph(doc)
}

export async function encodeShare(doc: SkeletonDoc): Promise<string> {
  const snapshot = { ...doc, images: doc.images.map(({editorDocument: _layers, themeBase: _base, psdSource: _source, ...image})=>image) }
  const text = JSON.stringify(snapshot)
  const clean = validateShareDoc(text)
  // Compact links use preview textures. Geometry stays in original image units,
  // so downsampling changes image quality without moving any bones or vertices.
  for (const asset of clean.images) {
    const image = await new Promise<HTMLImageElement>((resolve,reject)=>{
      const image = new Image(); image.onload=()=>resolve(image); image.onerror=()=>reject(new Error('Could not prepare shared artwork.')); image.src=asset.src
    })
    if (image.naturalWidth > 4096 || image.naturalHeight > 4096) throw new Error('Shared image dimensions are unsupported.')
    const scale = Math.min(1, 512 / Math.max(image.naturalWidth,image.naturalHeight))
    const canvas = document.createElement('canvas'); canvas.width=Math.max(1,Math.round(image.naturalWidth*scale)); canvas.height=Math.max(1,Math.round(image.naturalHeight*scale))
    canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height)
    const compact = canvas.toDataURL('image/webp',.82)
    if (compact.length < asset.src.length) asset.src=compact
  }
  const bytes = new Uint8Array(await new Response(new Blob([JSON.stringify(clean)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
  let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte)
  const token = btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
  if (token.length > MAX_SHARE_TOKEN) throw new Error(tooLarge)
  return token
}

export async function decodeShare(token: string): Promise<SkeletonDoc> {
  if (!token || token.length > MAX_SHARE_TOKEN || !/^[\w-]+$/.test(token)) throw new Error('This share link is incomplete or too large.')
  const bytes = Uint8Array.from(atob(token.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const parts: Uint8Array[] = []; let length = 0
  try {
    for (;;) {
      const {value,done} = await reader.read(); if (done) break
      length += value.length
      if (length > MAX_SHARE_BYTES) throw new Error(tooLarge)
      parts.push(value)
    }
  } finally { await reader.cancel().catch(()=>{}) }
  return validateShareDoc(await new Blob(parts as BlobPart[]).text())
}
