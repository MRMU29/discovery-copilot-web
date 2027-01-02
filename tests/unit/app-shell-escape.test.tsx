// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@testing-library/jest-dom/vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { escapeLayerDepth } from '@/lib/escape-layer'

/**
 * AppShell 的移动抽屉和命令面板（Dialog）都监听 Esc。之前各自在 window 上挂
 * keydown，抽屉开着按 Ctrl+K 打开命令面板后，一次 Esc 会把两层一起关掉。
 * 这里用真实的 AppShell 验证：第一次 Esc 只收命令面板，第二次才收抽屉。
 */

const paletteMock = vi.hoisted(() => ({
  impl: null as null | ((props: { onClose: () => void }) => unknown),
}))

vi.mock('@/components/command/CommandPalette', () => ({
  CommandPalette: (props: { onClose: () => void }) => paletteMock.impl?.(props) ?? null,
}))
vi.mock('@/app/hooks/useOnboarding', () => ({ useOnboarding: () => ({ welcome: true }) }))
vi.mock('@/app/hooks/useProjects', () => ({ useProjects: () => ({ active: [] }) }))
vi.mock('@/app/hooks/useSettings', () => ({
  useSettings: () => ({ theme: 'light', language: 'zh-Hans' }),
}))
vi.mock('@/services/projects', () => ({ purgeExpiredProjects: vi.fn(async () => undefined) }))
vi.mock('@/services/settings', () => ({ updateSettings: vi.fn(async () => undefined) }))
vi.mock('@/services/ai-usage', () => ({ pruneOldAiRequests: vi.fn(async () => undefined) }))
vi.mock('@/components/onboarding/WelcomeDialog', () => ({ WelcomeDialog: () => null }))
vi.mock('@/components/ui/ShortcutsDialog', () => ({ ShortcutsDialog: () => null }))
vi.mock('@/components/ui/ConfirmHost', () => ({ ConfirmHost: () => null }))

const { default: AppShell } = await import('@/components/layout/AppShell')
const { Dialog } = await import('@/components/ui/Dialog')

afterEach(() => {
  cleanup()
  paletteMock.impl = null
  document.body.innerHTML = ''
})

function renderShell() {
  paletteMock.impl = ({ onClose }) => (
    <Dialog open title="命令面板" onClose={onClose}>
      <input aria-label="搜索命令" />
    </Dialog>
  )
  const root = document.createElement('div')
  root.id = 'root'
  document.body.append(root)
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<AppShell />}>
          <Route index element={<p>工作台</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
    { container: root },
  )
}

describe('AppShell — 抽屉与命令面板的 Esc 竞态', () => {
  it('抽屉 + 命令面板同开：第一次 Esc 只关命令面板，第二次才关抽屉', async () => {
    renderShell()
    // 打开移动抽屉
    const menu = screen.getByRole('button', { name: '分区导航' })
    await userEvent.click(menu)
    expect(menu).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById('dc-mobile-drawer')).not.toBeNull()

    // 抽屉开着时按 Ctrl+K 打开命令面板（抽屉不是 dialog，不会拦快捷键）
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(screen.getByRole('dialog', { name: '命令面板' })).toBeInTheDocument()
    expect(document.getElementById('dc-mobile-drawer')).not.toBeNull()

    // 第一次 Esc：只收命令面板
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(document.getElementById('dc-mobile-drawer')).not.toBeNull()
    expect(menu).toHaveAttribute('aria-expanded', 'true')

    // 第二次 Esc：才轮到抽屉
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(document.getElementById('dc-mobile-drawer')).toBeNull())
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    expect(escapeLayerDepth()).toBe(0)
  })

  it('只有命令面板开着时 Esc 照常关面板；只有抽屉时 Esc 照常关抽屉', async () => {
    renderShell()
    await userEvent.keyboard('{Control>}k{/Control}')
    expect(screen.getByRole('dialog', { name: '命令面板' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    const menu = screen.getByRole('button', { name: '分区导航' })
    await userEvent.click(menu)
    expect(document.getElementById('dc-mobile-drawer')).not.toBeNull()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(document.getElementById('dc-mobile-drawer')).toBeNull())
    expect(escapeLayerDepth()).toBe(0)
  })
})
