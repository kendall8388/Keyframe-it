import { useEffect, type RefObject } from 'react'
export function useDialogFocus(ref: RefObject<HTMLElement>, open: boolean) {
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    const dialog = ref.current
    if (!dialog) return
    const items = () => Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href],summary')).filter(e => e.getClientRects().length > 0)
    ;(items()[0] ?? dialog).focus()
    function trap(e: KeyboardEvent) {
      if (e.key !== 'Tab') return
      const list = items(), first = list[0], last = list[list.length-1]
      if (!first) {e.preventDefault();dialog?.focus()}
      else if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {e.preventDefault();last.focus()}
      else if (!e.shiftKey && document.activeElement === last) {e.preventDefault();first.focus()}
    }
    dialog.addEventListener('keydown',trap)
    return () => {dialog.removeEventListener('keydown',trap);if (previous?.isConnected) previous.focus()}
  },[open,ref])
}
