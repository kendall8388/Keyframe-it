import { afterEach, describe, expect, it, vi } from 'vitest'
import { saveProject } from './persistence'
import { doc } from './testkit'

afterEach(() => vi.unstubAllGlobals())

describe('committed project saves', () => {
  function database() {
    const put = vi.fn()
    const tx = { objectStore: () => ({ put }), oncomplete: null as null | (() => void),
      onerror: null as null | (() => void), onabort: null as null | (() => void), error: null as Error | null }
    const close = vi.fn()
    const request = { result: { transaction: () => tx, close }, onsuccess: null as null | (() => void) }
    vi.stubGlobal('indexedDB', { open: () => { queueMicrotask(() => request.onsuccess?.()); return request } })
    const setItem = vi.fn()
    vi.stubGlobal('localStorage', { setItem })
    return { tx, put, close, setItem }
  }

  it('waits for transaction completion before reporting success', async () => {
    const db = database()
    let finished = false
    const promise = saveProject({ id: 'project', name: 'Art', doc: doc(), updatedAt: 1 }).then(() => { finished = true })
    await vi.waitFor(() => expect(db.put).toHaveBeenCalledOnce())
    expect(finished).toBe(false)
    expect(db.setItem).not.toHaveBeenCalled()
    db.tx.oncomplete?.()
    await promise
    expect(finished).toBe(true)
    expect(db.close).toHaveBeenCalledOnce()
    expect(db.setItem).toHaveBeenCalledWith('spine-studio:lastProject', 'project')
  })

  it('rejects an aborted transaction even after put was issued', async () => {
    const db = database()
    const promise = saveProject({ id: 'project', name: 'Art', doc: doc(), updatedAt: 1 })
    const failure = expect(promise).rejects.toThrow('Storage full')
    await vi.waitFor(() => expect(db.put).toHaveBeenCalledOnce())
    db.tx.error = new Error('Storage full')
    db.tx.onabort?.()
    await failure
    expect(db.close).toHaveBeenCalledOnce()
    expect(db.setItem).not.toHaveBeenCalled()
  })
})
