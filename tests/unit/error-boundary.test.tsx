// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from '@/components/common/ErrorBoundary'

const downloadRawRecoveryDumpMock = vi.hoisted(() => vi.fn())

vi.mock('@/services/backup/raw-recovery', () => ({
  downloadRawRecoveryDump: downloadRawRecoveryDumpMock,
}))

// React 18 requires this flag for act() outside a test renderer.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Boom(): never {
  throw new Error('boom-marker')
}

const originalConsoleError = console.error
const originalOnError = window.onerror

beforeEach(() => {
  downloadRawRecoveryDumpMock.mockReset()
  // React re-reports a caught render error through window.onerror in React 18;
  // swallow it so jsdom's virtual console does not flag the suite as failing.
  console.error = () => undefined
  window.onerror = () => true
})

afterEach(() => {
  console.error = originalConsoleError
  window.onerror = originalOnError
  document.body.innerHTML = ''
})

async function mountBoom(): Promise<{ host: HTMLDivElement; root: Root }> {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    )
  })
  return { host, root }
}

function buttonByText(host: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(host.querySelectorAll('button')).find((item) =>
    item.textContent?.includes(label),
  )
  if (!button) throw new Error(`button not found: ${label}`)
  return button
}

/** §audit P1-4: a render-time throw must not leave a blank page. */
describe('ErrorBoundary', () => {
  it('renders a recoverable fallback with reload and raw-data export controls', async () => {
    const { host, root } = await mountBoom()
    expect(host.textContent).toContain('出错了')
    expect(host.textContent).toContain('boom-marker')
    expect(host.querySelector('[role="alert"]')).not.toBeNull()
    expect(buttonByText(host, '重新加载')).toBeTruthy()
    const rawButton = buttonByText(host, '导出原始数据备份')
    expect(rawButton).toBeTruthy()
    expect(rawButton.classList.contains('min-h-11')).toBe(true)
    expect(host.textContent).toContain('不校验数据格式')

    downloadRawRecoveryDumpMock.mockResolvedValueOnce(undefined)
    await act(async () => {
      rawButton.click()
      await Promise.resolve()
    })
    expect(downloadRawRecoveryDumpMock).toHaveBeenCalledTimes(1)

    await act(async () => root.unmount())
    host.remove()
  })

  it('shows the failure reason when raw-data export throws', async () => {
    const { host, root } = await mountBoom()
    downloadRawRecoveryDumpMock.mockRejectedValueOnce(new Error('quota-full'))
    await act(async () => {
      buttonByText(host, '导出原始数据备份').click()
      await Promise.resolve()
    })
    expect(host.textContent).toContain('导出原始数据失败')
    expect(host.textContent).toContain('quota-full')

    await act(async () => root.unmount())
    host.remove()
  })
})
