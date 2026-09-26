import { afterEach, describe, expect, it, vi } from 'vitest'
import { useStore } from './store'
import { doc } from './testkit'
import { initBackup } from './backup'

vi.mock('./fileLinks', () => ({ getFileLink: vi.fn().mockResolvedValue(null), peekFileLink: vi.fn(), setFileLink: vi.fn(), forgetFileLink: vi.fn(), canWrite: vi.fn() }))

afterEach(() => vi.useRealTimers())

describe('backup reminders', () => {
  it('nudges once after sustained editing with no file copy, not on every edit', async () => {
    vi.useFakeTimers()
    useStore.setState({ doc: doc(), projectId: 'p1', projectName: 'Hero', toasts: [], welcomeOpen: false, saveOpen: false, editorSession: null })
    initBackup()
    await vi.runAllTimersAsync()
    const edit = () => useStore.setState({ doc: { ...useStore.getState().doc } })
    const reminders = () => useStore.getState().toasts.filter((t) => t.id === 'backup-reminder')
    for (let i = 0; i < 10; i++) { vi.advanceTimersByTime(3000); edit() }
    expect(useStore.getState().fileDirty).toBe(true)
    expect(reminders()).toHaveLength(0) // too early
    for (let i = 0; i < 30; i++) { vi.advanceTimersByTime(20_000); edit() }
    expect(reminders()).toHaveLength(1)
    expect(reminders()[0].action?.label).toMatch(/Save a copy/)
    useStore.getState().dismissToast('backup-reminder')
    for (let i = 0; i < 5; i++) { vi.advanceTimersByTime(3000); edit() }
    expect(reminders()).toHaveLength(0) // not again straight away
  })
})
