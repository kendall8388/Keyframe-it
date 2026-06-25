import { applyToPoint, multiply, type Mat } from '../math'
import type { ClipAttachment, Slot } from '../types'

/**
 * Apply a slot's clip polygon to a canvas context. Builds the path in DEVICE pixels (so it works
 * regardless of the per-slot transforms that follow), then `ctx.clip()`s. The caller must have a
 * matching `ctx.save()` already open via this call — `setClip` does the save — and must
 * `ctx.restore()` once the clipped slots are drawn. For `inverse`, a full-canvas rectangle is
 * combined with the polygon under the even-odd rule so the INSIDE is masked out instead.
 *
 * @param worldToDevice maps world space → device pixels (the renderer's base/view matrix, incl. DPR)
 * @param boneWorld     the clip slot's bone world matrix (bone-local → world)
 * @param devW,devH     device pixel size of the canvas backing store
 */
export function setClip(
  ctx: CanvasRenderingContext2D,
  worldToDevice: Mat,
  boneWorld: Mat,
  clip: ClipAttachment,
  devW: number,
  devH: number,
): void {
  const m = multiply(worldToDevice, boneWorld) // bone-local → device
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.beginPath()
  if (clip.inverse) {
    ctx.moveTo(0, 0)
    ctx.lineTo(devW, 0)
    ctx.lineTo(devW, devH)
    ctx.lineTo(0, devH)
    ctx.closePath()
  }
  for (let i = 0; i < clip.points.length; i++) {
    const [x, y] = applyToPoint(m, clip.points[i].x, clip.points[i].y)
    if (i) ctx.lineTo(x, y)
    else ctx.moveTo(x, y)
  }
  ctx.closePath()
  ctx.clip(clip.inverse ? 'evenodd' : 'nonzero')
}

/**
 * Tracks active clips while iterating slots in draw order. A clip starts at its clipper slot and
 * ends after `endSlotId` is drawn (or at the end of the list). Stacks, so nested clips intersect.
 */
export class ClipStack {
  private open: { endSlotId: string | null }[] = []
  constructor(private ctx: CanvasRenderingContext2D) {}

  /** Begin a clip for the slots that follow `slot` (call after deciding NOT to draw the clipper). */
  begin(worldToDevice: Mat, boneWorld: Mat, clip: ClipAttachment, devW: number, devH: number): void {
    setClip(this.ctx, worldToDevice, boneWorld, clip, devW, devH)
    this.open.push({ endSlotId: clip.endSlotId ?? null })
  }

  /** Call after drawing each slot: closes any clip whose end slot was just drawn. */
  endAfter(slot: Slot): void {
    while (this.open.length && this.open[this.open.length - 1].endSlotId === slot.id) {
      this.ctx.restore()
      this.open.pop()
    }
  }

  /** Close any clips left open (e.g. an end slot that was hidden or never reached). */
  flush(): void {
    while (this.open.length) {
      this.ctx.restore()
      this.open.pop()
    }
  }
}
