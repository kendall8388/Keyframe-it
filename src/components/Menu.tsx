import { useEffect, useRef, useState, type ReactNode } from 'react'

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

  useEffect(() => {
    if (!open) return
    const onDoc = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDoc)
    return () => document.removeEventListener('pointerdown', onDoc)
  }, [open])

  return (
    <div className="menu" ref={ref}>
      <button className={'menu-btn' + (open ? ' on' : '')} title={title} onClick={() => setOpen((o) => !o)}>
        {label}
      </button>
      {open && (
        <div className={'menu-pop ' + align} onClick={() => setOpen(false)}>
          {children}
        </div>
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
