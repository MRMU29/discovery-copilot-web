// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { DeclarativeView } from '@/components/plugins/DeclarativeView'
import {
  interpolateWidgetRow,
  interpolateWidgetText,
  resolveWidgetNumeric,
  resolveWidgetRows,
} from '@/components/plugins/widget-text'
import type { WidgetNode } from '@/schemas/plugin'

afterEach(cleanup)

describe('DeclarativeView 与 widget-text（P3）', () => {
  it('插值只做路径取数：未知字段 → —，不执行表达式/函数/下标', () => {
    const data = { counts: { assumptions: 3, ratio: 0.5 }, list: [{ statement: 'S' }], 'a+b': 'x' }
    expect(interpolateWidgetText('{{counts.assumptions}} 个假设', data)).toBe('3 个假设')
    expect(interpolateWidgetText('{{counts.missing}}', data)).toBe('—')
    expect(interpolateWidgetText('{{counts.assumptions + 1}}', data)).toBe('—')
    expect(interpolateWidgetText('{{list[0].statement}}', data)).toBe('—')
    expect(interpolateWidgetText('{{a+b}}', data)).toBe('—')
    expect(interpolateWidgetRow('{{row.statement}} / {{row.none}}', { statement: 'S' })).toBe('S / —')
    expect(resolveWidgetRows('{{list}}', data)).toHaveLength(1)
    expect(resolveWidgetRows('list', data)).toEqual([])
    expect(resolveWidgetNumeric('{{counts.ratio}}', data)).toBe(0.5)
    expect(resolveWidgetNumeric('2', data)).toBe(2)
  })

  it('stack/metric/list/table/progress/badge/divider 渲染为纯文本节点', () => {
    const view: WidgetNode = {
      type: 'stack',
      children: [
        {
          type: 'row',
          children: [
            { type: 'metric', label: '假设', value: '{{counts.assumptions}}', hint: '共 {{counts.total}} 条' },
            { type: 'badge', label: '标注率', value: '{{coverage.ratio}}' },
          ],
        },
        { type: 'progress', label: '证据覆盖', value: '{{coverage.ratio}}', max: 1 },
        {
          type: 'list',
          items: '{{top}}',
          itemText: '{{row.statement}}（{{row.priorityScore}}）',
          empty: '暂无',
        },
        {
          type: 'table',
          rows: '{{top}}',
          columns: [
            { label: '假设', field: 'statement' },
            { label: '未知列', field: 'nope' },
          ],
        },
        { type: 'text', text: '说明 <script>alert(1)</script>' },
        { type: 'divider' },
      ],
    }
    const data = {
      counts: { assumptions: 3, total: 5 },
      coverage: { ratio: 0.5 },
      top: [{ statement: '用户愿意付费', priorityScore: 30 }],
    }
    const { container } = render(<DeclarativeView view={view} data={data} />)
    const text = container.textContent ?? ''
    expect(text).toContain('假设3共 5 条')
    expect(text).toContain('标注率0.5')
    expect(text).toContain('50%')
    expect(text).toContain('用户愿意付费（30）')
    expect(text).toContain('未知列')
    expect(text).toContain('—')
    // 文本节点渲染，不产生 script 元素
    expect(container.querySelector('script')).toBeNull()
    expect(text).toContain('<script>alert(1)</script>')
  })

  it('list 空数组显示 empty；未提供 itemText 时用 statement 回退', () => {
    const emptyView: WidgetNode = { type: 'list', items: '{{rows}}', empty: '暂无数据' }
    const { container, rerender } = render(<DeclarativeView view={emptyView} data={{ rows: [] }} />)
    expect(container.textContent).toBe('暂无数据')
    rerender(<DeclarativeView view={{ type: 'list', items: '{{rows}}' }} data={{ rows: [{ statement: 'S1' }] }} />)
    expect(container.textContent).toContain('S1')
  })
})
