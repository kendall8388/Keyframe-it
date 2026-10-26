// Local transfers keep their files until the destination imports them successfully.
// The shared browser core also supplies transfer history to the Studio hub.
export interface HandoffFile { path: string; type: string; data: Blob }
export interface Handoff { id?: string; kind: 'sheets' | 'spine' | 'pixelforge' | 'image'; from: 'keyframe' | 'puppeteer' | 'pixelforge' | 'meshforge' | 'studio'; name: string; files: HandoffFile[]; createdAt: number }
export interface TransferMetadata { id: string; name: string; kind: Handoff['kind']; from: string; status: 'pending' | 'importing' | 'imported' | 'failed'; targetHref: string; createdAt: number; updatedAt: number; attempts: number; error: string }
interface TransferApi {
  put(h: Handoff): Promise<TransferMetadata>;
  take(kinds: string | string[], id?: string | null): Promise<Handoff | null>;
  complete(id: string, receipt?: unknown): Promise<TransferMetadata>;
  fail(id: string, error: unknown): Promise<TransferMetadata>;
}
declare global { interface Window { KeyframeTransfers?: TransferApi } }
async function transfers(): Promise<TransferApi> {
  if (!window.KeyframeTransfers) { const url = '/studio-transfers.js'; await import(/* @vite-ignore */ url); }
  if (!window.KeyframeTransfers) throw new Error('Studio transfers could not load. Please reload and try again.');
  return window.KeyframeTransfers;
}
export async function putHandoff(h: Handoff): Promise<TransferMetadata> { return (await transfers()).put(h); }
/** Read/claim a transfer. Call completeHandoff only after successful import. */
export async function takeHandoff(kind: Handoff['kind']): Promise<Handoff | null> { return (await transfers()).take(kind); }
export async function completeHandoff(h: Handoff, receipt?: unknown): Promise<void> { if (h.id) await (await transfers()).complete(h.id, receipt); }
export async function failHandoff(h: Handoff | null, error: unknown): Promise<void> { if (h?.id) await (await transfers()).fail(h.id, error); }

/** window.open before any await (a later call is a blocked pop-up), showing a note while we work. */
export function openPendingTab(message: string): Window | null {
  const w = window.open('', '_blank')
  if (!w) return null
  try {
    w.document.title = 'Opening…'
    const light = document.documentElement.dataset.theme === 'light'
    w.document.body.style.cssText = `margin:0;display:grid;place-items:center;height:100vh;background:${light ? '#e9edf2' : '#141a23'};color:${light ? '#24303d' : '#c9d4e0'};font:16px system-ui,sans-serif`
    w.document.body.textContent = message
  } catch { /* the tab still works as a target */ }
  return w
}
