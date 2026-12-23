// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PluginRuntimeInfo } from '@/schemas/plugin'

const getPluginConfig = vi.hoisted(() => vi.fn())
const setPluginConfig = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@/services/plugins', () => ({ getPluginConfig, setPluginConfig }))

const { PluginConfigForm } = await import('@/components/plugins/PluginConfigForm')

const plugin = {
  id: 'cfg-demo',
  version: '1.0.0',
  name: '配置演示',
  description: '',
  author: '',
  license: '',
  tier: 'builtin',
  enabled: true,
  compatible: true,
  status: 'active',
  integrity: 'builtin',
  contributionCounts: { prompts: 0, commands: 0, reportTemplates: 0, panelWidgets: 0, i18nKeys: 0 },
  manifest: {
    id: 'cfg-demo',
    name: '配置演示',
    version: '1.0.0',
    apiVersion: 1,
    minAppVersion: '0.2.8',
    enabledByDefault: true,
    description: '',
    author: '',
    license: '',
    capabilities: [],
    contributes: {},
    configSchema: {
      footer: { type: 'string', label: '页脚', description: '导出页脚', default: '默认' },
      threshold: { type: 'number', label: '阈值', default: 2, min: 0, max: 10 },
      enabledFlag: { type: 'boolean', label: '开关', default: false },
      mode: {
        type: 'enum',
        label: '模式',
        default: 'a',
        options: [
          { value: 'a', label: '模式 A' },
          { value: 'b', label: '模式 B' },
        ],
      },
    },
    settings: {},
  },
} as unknown as PluginRuntimeInfo

beforeEach(() => {
  getPluginConfig.mockReset()
  setPluginConfig.mockReset()
  getPluginConfig.mockReturnValue({ footer: '旧值', threshold: 2, enabledFlag: false, mode: 'a' })
  setPluginConfig.mockResolvedValue(undefined)
})

afterEach(cleanup)

describe('PluginConfigForm（P5）', () => {
  it('按 configSchema 渲染四类字段并保存合规值', async () => {
    const onSaved = vi.fn()
    render(<PluginConfigForm plugin={plugin} locale="zh-Hans" onSaved={onSaved} />)
    expect(screen.getByText('页脚')).toBeInTheDocument()
    expect(screen.getByText('导出页脚')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('页脚'), { target: { value: '新页脚' } })
    fireEvent.change(screen.getByLabelText('阈值'), { target: { value: '5' } })
    fireEvent.click(screen.getByLabelText('开关'))
    fireEvent.change(screen.getByLabelText('模式'), { target: { value: 'b' } })
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }))

    await waitFor(() =>
      expect(setPluginConfig).toHaveBeenCalledWith('cfg-demo', {
        footer: '新页脚',
        threshold: 5,
        enabledFlag: true,
        mode: 'b',
      }),
    )
    expect(await screen.findByText('配置已保存')).toBeInTheDocument()
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('数字越界/非法时阻止保存并显示错误；服务抛错时展示错误', async () => {
    render(<PluginConfigForm plugin={plugin} locale="zh-Hans" />)
    fireEvent.change(screen.getByLabelText('阈值'), { target: { value: '99' } })
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('不能大于 10')
    expect(setPluginConfig).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('阈值'), { target: { value: '3' } })
    setPluginConfig.mockRejectedValueOnce(new Error('后端拒绝'))
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('后端拒绝')
  })
})
