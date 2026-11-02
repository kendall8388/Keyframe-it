import { useRef, useState } from 'react'
import { useStore } from '../store'
import { Checkpoints } from './Checkpoints'

/** Open-projects strip (in the Panels/Layout row): switch between open projects, close them, or
 *  open a new one. Double-click the active tab to rename it. */
export function ProjectTabs() {
  const tabs = useStore((s) => s.openTabs)
  const activeId = useStore((s) => s.projectId)
  const switchTab = useStore((s) => s.switchTab)
  const closeTab = useStore((s) => s.closeTab)
  const newTab = useStore((s) => s.newTab)
  const closeOtherTabs = useStore((s) => s.closeOtherTabs)
  const rename = useStore((s) => s.setProjectName)
  const [closing, setClosing] = useState(false)
  const strip = useRef<HTMLDivElement>(null)

  return (
    <div className="proj-tabs" ref={strip}>
      {tabs.length > 1 && <button className="proj-tabs-tidy" disabled={closing}
        title="Save this project, then close the other tabs. Saved projects stay in Projects and Your studio."
        onClick={async () => {
          setClosing(true)
          try {
            if (await closeOtherTabs()) requestAnimationFrame(() => strip.current?.querySelector<HTMLButtonElement>('.proj-tab.on .proj-tab-select')?.focus())
          } finally { setClosing(false) }
        }}>{closing ? 'Saving…' : 'Close other tabs'}</button>}
      {tabs.map((t) => (
        <div
          key={t.id}
          className={'proj-tab' + (t.id === activeId ? ' on' : '')}
          title={t.name + (t.id === activeId ? ' — double-click to rename' : ' — click to switch')}
        >
          <button className="proj-tab-select" aria-pressed={t.id === activeId} onClick={() => t.id !== activeId && void switchTab(t.id)}
          onKeyDown={e => {if(e.key === 'F2' && t.id === activeId){e.preventDefault();const n=window.prompt('Rename project',t.name);if(n?.trim()) rename(n.trim())}}}
          onDoubleClick={() => {
            if (t.id !== activeId) return
            const n = window.prompt('Rename project', t.name)
            if (n != null) rename(n.trim() || t.name)
          }}
        >
          <span className="proj-tab-name">{t.name}</span></button>
          {tabs.length > 1 && (
            <button className="proj-tab-x" title="Close tab" aria-label={`Close project ${t.name}`} onClick={(e) => { e.stopPropagation(); void closeTab(t.id) }}>×</button>
          )}
        </div>
      ))}
      <button className="proj-tab-new" title="New project tab" onClick={() => newTab()}>＋</button>
      <Checkpoints />
    </div>
  )
}
