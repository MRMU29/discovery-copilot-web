// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStorageQuota } from '@/app/hooks/useStorageQuota'
import type { QuotaReport } from '@/lib/storage-quota'

const quotaMock = vi.hoisted(() => ({
  storageEstimate: vi.fn<() => Promise<QuotaReport>>(),
}))

vi.mock('@/lib/storage-quota', () => ({
  storageEstimate: quotaMock.storageEstimate,
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

beforeEach(() => {
  quotaMock.storageEstimate.mockReset()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useStorageQuota · effect + alive 守卫', () => {
  it('初始为 null，storageEstimate resolve 后返回值', async () => {
    const pending = deferred<QuotaReport>()
    quotaMock.storageEstimate.mockReturnValueOnce(pending.promise)

    const { result } = renderHook(() => useStorageQuota())
    expect(result.current).toBeNull()
    expect(quotaMock.storageEstimate).toHaveBeenCalledTimes(1)

    const report: QuotaReport = { usage: 1024, quota: 4096, low: false }
    await act(async () => {
      pending.resolve(report)
    })
    await waitFor(() => expect(result.current).toEqual(report))
  })

  it('storageEstimate reject 时保持 null 且不抛出', async () => {
    const pending = deferred<QuotaReport>()
    quotaMock.storageEstimate.mockReturnValueOnce(pending.promise)

    const { result } = renderHook(() => useStorageQuota())
    expect(result.current).toBeNull()

    await act(async () => {
      pending.reject(new Error('storage denied'))
      await Promise.resolve()
    })
    expect(result.current).toBeNull()
  })

  it('卸载后 resolve 不再更新（alive 守卫）', async () => {
    const pending = deferred<QuotaReport>()
    quotaMock.storageEstimate.mockReturnValueOnce(pending.promise)

    const { result, unmount } = renderHook(() => useStorageQuota())
    unmount()

    await act(async () => {
      pending.resolve({ usage: 1, quota: 2, low: false })
      await Promise.resolve()
    })
    expect(result.current).toBeNull()
  })
})
