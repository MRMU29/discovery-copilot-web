import { afterEach, describe, expect, it } from 'vitest'
import { buildProjectBrief } from '@/lib/project-brief'
import { setLocale } from '@/lib/i18n'

const base = {
  project: { id: 'p1', name: '宠物鲜食外卖', description: '订阅制鲜食配送' },
  today: '2026-12-23',
  openAssumptions: 2,
  testingAssumptions: 1,
  runningExperiments: 3,
  activeDecisions: 4,
}

afterEach(async () => {
  await setLocale('zh-Hans')
})

describe('project-brief', () => {
  it('zh-Hans：项目名、简介、统计、日期与 id 按行输出', () => {
    expect(buildProjectBrief(base)).toBe(
      [
        '宠物鲜食外卖',
        '订阅制鲜食配送',
        '待验证假设 2 · 验证中 1 · 进行中实验 3 · 有效决策 4',
        '2026-12-23 · p1',
      ].join('\n'),
    )
  })

  it('无简介时使用本地化占位', () => {
    const out = buildProjectBrief({ ...base, project: { id: 'p1', name: '无简介项目' } })
    expect(out.split('\n')[0]).toBe('无简介项目')
    expect(out.split('\n')[1]).toBe('（暂无项目简介）')
  })

  it('切换英文文案，不写死中文', async () => {
    await setLocale('en')
    const out = buildProjectBrief(base)
    expect(out).toContain('Open assumptions 2 · Testing 1 · Running experiments 3 · Active decisions 4')
    expect(out).toMatch(/[\u4e00-\u9fff]/) // 项目名/简介来自用户数据，其余文案无中文
    const withoutUserText = buildProjectBrief({
      ...base,
      project: { id: 'p1', name: 'Project', description: 'Desc' },
    })
    expect(withoutUserText).toBe(
      ['Project', 'Desc', 'Open assumptions 2 · Testing 1 · Running experiments 3 · Active decisions 4', '2026-12-23 · p1'].join('\n'),
    )
  })
})
