import { useEffect } from 'react'
import { useStore } from '../store'

const ICON = { info: 'ℹ', warn: '⚠', error: '⚠' } as const

/** Renders the store's transient toast banners bottom-right. Non-sticky ones auto-dismiss. */
export function Toasts() {
  const toasts = useStore((s) => s.toasts)
  const dismissToast = useStore((s) => s.dismissToast)

  // auto-dismiss non-sticky toasts after a few seconds
  useEffect(() => {
    const timers = toasts
      .filter((t) => !t.sticky)
      .map((t) => window.setTimeout(() => dismissToast(t.id), 5000))
    return () => timers.forEach(clearTimeout)
  }, [toasts, dismissToast])

  if (!toasts.length) return null
  return (
    <div className="toast-stack">
      {toasts.map((t) => (
        <div key={t.id} className={'toast ' + t.kind} role="status">
          <span className="toast-icon">{ICON[t.kind]}</span>
          <span className="toast-msg">{t.message}</span>
          {t.action && (
            <button className="toast-action" onClick={() => { dismissToast(t.id); t.action!.run() }}>
              {t.action.label}
            </button>
          )}
          <button className="toast-x" title="Dismiss" onClick={() => dismissToast(t.id)}>
            ×
          </button>
        </div>
      ))}
    </div>
  )
}
