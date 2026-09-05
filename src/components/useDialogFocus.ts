import { useEffect, useRef, type RefObject } from 'react'
export function useDialogFocus(ref: RefObject<HTMLElement>, open: boolean) {
  const wasOpen = useRef(false)
  const restoreTo = useRef<HTMLElement | null>(null)
  // Capture before React commits an autofocus input, including a lazily mounted dialog.
  if (open && !wasOpen.current) restoreTo.current = document.activeElement as HTMLElement | null
  wasOpen.current = open
  useEffect(() => {
    if (!open) return
    const previous = restoreTo.current
    const dialog = ref.current
    if (!dialog) return
    const items = () => Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href],summary,[tabindex="0"]')).filter(e => e.tabIndex >= 0 && e.getClientRects().length > 0)
    if (!dialog.contains(document.activeElement)) (dialog.querySelector<HTMLElement>('[autofocus]') ?? items()[0] ?? dialog).focus()
    function trap(e: KeyboardEvent) {
      if (e.key !== 'Tab') return
      const list = items(), first = list[0], last = list[list.length-1]
      if (!first) {e.preventDefault();dialog?.focus()}
      else if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog || !dialog?.contains(document.activeElement))) {e.preventDefault();last.focus()}
      else if (!e.shiftKey && document.activeElement === last) {e.preventDefault();first.focus()}
    }
    dialog.addEventListener('keydown',trap)
    return () => {dialog.removeEventListener('keydown',trap);if (previous?.isConnected) previous.focus()}
  },[open,ref])
}
