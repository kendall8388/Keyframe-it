import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** A toolbar dropdown: a button that opens a popup of items. Closes on outside click
 * or when an item inside is clicked (stop propagation on a row to keep it open). */
export function Menu({
  label,
  title,
  align = 'left',
  children,
}: {
  label: ReactNode
  title?: string
  align?: 'left' | 'right'
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  const [position,setPosition] = useState({left:8,top:60})
  const close = (restore = false) => {setOpen(false);if(restore) trigger.current?.focus()}
  useLayoutEffect(() => {
    if(!open || !trigger.current || !popup.current) return
    const rect = trigger.current.getBoundingClientRect(), width = popup.current.offsetWidth
    setPosition({left:Math.max(8,Math.min(align === 'right' ? rect.right-width : rect.left,window.innerWidth-width-8)),top:rect.bottom+4})
    popup.current.querySelector<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled)')?.focus()
  },[open,align])

  useEffect(() => {
    if (!open) return
    const onDoc = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !popup.current?.contains(e.target as Node)) close()
    }
    document.addEventListener('pointerdown', onDoc)
    const onResize = () => close()
    window.addEventListener('resize',onResize)
    return () => {document.removeEventListener('pointerdown', onDoc);window.removeEventListener('resize',onResize)}
  }, [open])

  return (
    <div className="menu" ref={ref}>
      <button ref={trigger} className={'menu-btn' + (open ? ' on' : '')} title={title} aria-label={title} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((o) => !o)} onKeyDown={e => {if(e.key === 'ArrowDown'){e.preventDefault();e.stopPropagation();setOpen(true)}}}>
        {label}
      </button>
      {open && createPortal(
        <div ref={popup} id={id} className="menu-pop" style={{position:'fixed',left:position.left,top:position.top,maxWidth:'calc(100vw - 16px)',maxHeight:`calc(100dvh - ${position.top + 8}px)`,overflowY:'auto'}} onClick={() => close(true)} onKeyDown={e => {
          e.stopPropagation()
          if(e.key === 'Escape'){e.preventDefault();close(true);return}
          const items = Array.from(popup.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled)') ?? []).filter(el => el.getClientRects().length)
          const index = items.indexOf(document.activeElement as HTMLElement)
          if(['ArrowDown','ArrowUp','Home','End'].includes(e.key) && !(e.target instanceof HTMLInputElement)){e.preventDefault();items[e.key === 'Home' ? 0 : e.key === 'End' ? items.length-1 : (index+(e.key === 'ArrowDown'?1:items.length-1))%items.length]?.focus()}
          if(e.key === 'Tab' && (e.shiftKey ? index === 0 : index === items.length-1)){e.preventDefault();close(true)}
        }}>
          {children}
        </div>,document.body,
      )}
    </div>
  )
}

/** A clickable row inside a Menu. */
export function MenuItem({
  onClick,
  disabled,
  title,
  children,
}: {
  onClick: () => void
  disabled?: boolean
  title?: string
  children: ReactNode
}) {
  return (
    <button className="menu-item" disabled={disabled} title={title} onClick={onClick}>
      {children}
    </button>
  )
}

export function MenuDivider() {
  return <div className="menu-divider" />
}
