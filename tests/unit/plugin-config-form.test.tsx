// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PluginConfigError, type PluginRuntimeInfo } from '@/schemas/plugin'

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
  contributions: { prompts: [], commands: [], reportTemplates: [], panelWidgets: [] },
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

  it('数字越界时把值交给内核并以结构化错误展示文案；非结构化异常保留原始消息', async () => {
    const onSaved = vi.fn()
    render(<PluginConfigForm plugin={plugin} locale="zh-Hans" onSaved={onSaved} />)
    fireEvent.change(screen.getByLabelText('阈值'), { target: { value: '99' } })
    setPluginConfig.mockRejectedValueOnce(
      new PluginConfigError('numberMax', '插件 cfg-demo 配置项 threshold 不能大于 10', {
        key: 'threshold',
        params: { key: 'threshold', max: 10 },
      }),
    )
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('threshold：不能大于 10')
    expect(setPluginConfig).toHaveBeenCalledWith('cfg-demo', {
      footer: '旧值',
      threshold: 99,
      enabledFlag: false,
      mode: 'a',
    })
    expect(screen.queryByText('配置已保存')).not.toBeInTheDocument()
    expect(onSaved).not.toHaveBeenCalled()

    setPluginConfig.mockClear()
    fireEvent.change(screen.getByLabelText('阈值'), { target: { value: '3' } })
    setPluginConfig.mockRejectedValueOnce(new Error('后端拒绝'))
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('后端拒绝')
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('空数字输入不转换成 0，原样交给内核判错', async () => {
    render(<PluginConfigForm plugin={plugin} locale="zh-Hans" />)
    fireEvent.change(screen.getByLabelText('阈值'), { target: { value: '' } })
    setPluginConfig.mockRejectedValueOnce(
      new PluginConfigError('numberType', '插件 cfg-demo 配置项 threshold 必须是数字', {
        key: 'threshold',
        params: { key: 'threshold' },
      }),
    )
    fireEvent.click(screen.getByRole('button', { name: '保存配置' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('threshold：请输入有效数字')
    expect(setPluginConfig).toHaveBeenCalledWith('cfg-demo', {
      footer: '旧值',
      threshold: '',
      enabledFlag: false,
      mode: 'a',
    })
  })
})
