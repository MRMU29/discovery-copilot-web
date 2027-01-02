// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import 'fake-indexeddb/auto'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PluginWidgets } from '@/components/plugins/PluginWidgets'
import { resetDb } from '@/db/db'
import { ensurePluginsReady } from '@/services/plugins'

vi.mock('@/app/hooks/usePluginMetrics', () => ({
  usePluginMetrics: () => ({ labeled: 2, total: 4, ratio: 0.5 }),
}))

beforeEach(async () => {
  await resetDb()
  await ensurePluginsReady()
})

afterEach(cleanup)

describe('PluginWidgets · project.overview', () => {
  it('渲染真实内置插件 evidence-coverage-widget 的证据覆盖率卡片', async () => {
    render(<PluginWidgets slot="project.overview" projectId="p1" />)
    const region = await screen.findByRole('region', { name: 'project.overview' })
    expect(within(region).getByRole('heading', { name: '证据覆盖率' })).toBeInTheDocument()
    expect(within(region).getByText('已标注证据类型或强度的实验占比')).toBeInTheDocument()
  })
})
