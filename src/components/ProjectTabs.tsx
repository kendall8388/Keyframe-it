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
  const rename = useStore((s) => s.setProjectName)

  return (
    <div className="proj-tabs">
      {tabs.map((t) => (
        <div
          key={t.id}
          className={'proj-tab' + (t.id === activeId ? ' on' : '')}
          title={t.name + (t.id === activeId ? ' — double-click to rename' : ' — click to switch')}
          onClick={() => t.id !== activeId && void switchTab(t.id)}
          onDoubleClick={() => {
            if (t.id !== activeId) return
            const n = window.prompt('Rename project', t.name)
            if (n != null) rename(n.trim() || t.name)
          }}
        >
          <span className="proj-tab-name">{t.name}</span>
          {tabs.length > 1 && (
            <button className="proj-tab-x" title="Close tab" onClick={(e) => { e.stopPropagation(); void closeTab(t.id) }}>×</button>
          )}
        </div>
      ))}
      <button className="proj-tab-new" title="New project tab" onClick={() => newTab()}>＋</button>
      <Checkpoints />
    </div>
  )
}
