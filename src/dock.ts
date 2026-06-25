// ---- Free-form dock model ----
// Each zone is a vertical stack of tab-GROUPS. A group is its own tab set. Drag a tab onto a group's
// tab bar (or another tab) to join/reorder it there; drag onto the TOP or BOTTOM of a group's body to
// split off a new group above/below. Pure, immutable operations so they're unit-testable.

export type Zone = 'left' | 'right' | 'bottom'
export type Group = { gid: string; ids: string[]; active: string }
export type Dock = { left: Group[]; right: Group[]; bottom: Group[]; known: string[] }

let gidSeq = 0
export const newGid = () => `g${Date.now().toString(36)}_${gidSeq++}`

export const flat = (gs: Group[]): string[] => gs.flatMap((g) => g.ids)
export const flatDock = (d: Dock): string[] => [...flat(d.left), ...flat(d.right), ...flat(d.bottom)]

const fixActive = (g: Group): Group => ({ ...g, active: g.ids.includes(g.active) ? g.active : g.ids[0] ?? '' })
const cloneZone = (gs: Group[]): Group[] => gs.map((g) => ({ gid: g.gid, ids: [...g.ids], active: g.active }))
const setZone = (d: Dock, zone: Zone, z: Group[]): Dock => ({ ...d, [zone]: z } as Dock)

/** Remove a panel from the dock; drop any group it empties; fix that group's active tab. */
export function pull(d: Dock, id: string): Dock {
  const f = (gs: Group[]) => gs.map((g) => fixActive({ gid: g.gid, ids: g.ids.filter((x) => x !== id), active: g.active })).filter((g) => g.ids.length)
  return { ...d, left: f(d.left), right: f(d.right), bottom: f(d.bottom) }
}

/** Append `id` as the active tab of the zone's last group (creating one if the zone is empty). */
export function moveToZoneEnd(d: Dock, zone: Zone, id: string): Dock {
  const p = pull(d, id)
  const z = cloneZone(p[zone])
  if (z.length) { z[z.length - 1].ids.push(id); z[z.length - 1].active = id }
  else z.push({ gid: newGid(), ids: [id], active: id })
  return setZone(p, zone, z)
}

/** Add `id` to group `gid` (optionally near `targetId`, before/after). Falls back to the zone end
 *  if the group vanished (e.g. it held only the dragged tab). */
export function joinGroup(d: Dock, zone: Zone, gid: string, id: string, targetId?: string, before = false): Dock {
  const p = pull(d, id)
  const z = cloneZone(p[zone])
  const g = z.find((x) => x.gid === gid)
  if (!g) return moveToZoneEnd(p, zone, id)
  let idx = targetId ? g.ids.indexOf(targetId) : g.ids.length
  if (idx < 0) idx = g.ids.length
  g.ids.splice(before ? idx : idx + 1, 0, id)
  g.active = id
  return setZone(p, zone, z)
}

/** Split a new single-tab group above/below group `gid`. */
export function splitGroup(d: Dock, zone: Zone, gid: string, where: 'above' | 'below', id: string): Dock {
  const p = pull(d, id)
  const z = cloneZone(p[zone])
  const gi = z.findIndex((x) => x.gid === gid)
  if (gi < 0) return moveToZoneEnd(p, zone, id)
  z.splice(where === 'above' ? gi : gi + 1, 0, { gid: newGid(), ids: [id], active: id })
  return setZone(p, zone, z)
}

export function activateInGroup(d: Dock, zone: Zone, gid: string, id: string): Dock {
  return setZone(d, zone, d[zone].map((g) => (g.gid === gid ? { ...g, active: id } : g)))
}
export function closeOthersInGroup(d: Dock, zone: Zone, gid: string, keepId: string): Dock {
  return setZone(d, zone, d[zone].map((g) => (g.gid === gid ? { ...g, ids: [keepId], active: keepId } : g)))
}

/** Accept either the new Group[] shape or the legacy string[]-per-zone shape; keep only known panels;
 *  auto-place panels new since the last run into their default zone. */
export function normalizeDock(raw: unknown, allIds: string[], defaultZone: Record<string, Zone>, fallback: Dock): Dock {
  const all = new Set(allIds)
  const r = raw as { left?: unknown; right?: unknown; bottom?: unknown; known?: unknown } | null
  if (!r || (!r.left && !r.right && !r.bottom)) return fallback
  const toGroups = (zoneRaw: unknown): Group[] => {
    if (!Array.isArray(zoneRaw)) return []
    if (zoneRaw.length && typeof zoneRaw[0] === 'object' && Array.isArray((zoneRaw[0] as Group).ids)) {
      return (zoneRaw as Group[])
        .map((g) => fixActive({ gid: g.gid || newGid(), ids: (g.ids || []).filter((x) => all.has(x)), active: g.active }))
        .filter((g) => g.ids.length)
    }
    const ids = (zoneRaw as string[]).filter((x) => all.has(x)) // legacy string[] zone → one group
    return ids.length ? [{ gid: newGid(), ids, active: ids[0] }] : []
  }
  const d: Dock = { left: toGroups(r.left), right: toGroups(r.right), bottom: toGroups(r.bottom), known: allIds }
  const placed = new Set(flatDock(d))
  const prevKnown = Array.isArray(r.known) ? (r.known as string[]) : allIds
  for (const p of allIds) {
    if (placed.has(p) || prevKnown.includes(p)) continue
    const z = defaultZone[p] ?? 'right'
    if (d[z].length) d[z][d[z].length - 1].ids.push(p)
    else d[z].push({ gid: newGid(), ids: [p], active: p })
  }
  return d
}
