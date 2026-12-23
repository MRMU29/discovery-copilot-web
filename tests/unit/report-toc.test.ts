import { describe, expect, it } from 'vitest'
import { buildReportToc } from '@/lib/report-toc'

describe('report-toc', () => {
  it('按 ## / ### 生成一级与缩进二级条目', () => {
    const content = '# 标题\n\n## 背景\n正文\n### 目标\n### 约束\n## 结论\n尾段'
    const out = buildReportToc(content, '目录')
    expect(out).toBe(
      '## 目录\n\n- 背景\n  - 目标\n  - 约束\n- 结论\n\n# 标题\n\n## 背景\n正文\n### 目标\n### 约束\n## 结论\n尾段',
    )
  })

  it('忽略围栏代码块内的 ## / ### 标题', () => {
    const content = '## 真标题\n```md\n## 代码里的假标题\n### 也不算\n```\n### 子标题\n~~~\n## 另一个假标题\n~~~\n## 末标题'
    expect(buildReportToc(content, 'Contents')).toBe(
      '## Contents\n\n- 真标题\n  - 子标题\n- 末标题\n\n' + content,
    )
  })

  it('忽略空标题与四级及以上标题', () => {
    const content = '## \n#### 四级\n## 有效\n###   #'
    expect(buildReportToc(content, '目录')).toBe('## 目录\n\n- 有效\n\n' + content)
  })

  it('没有任何标题时原样返回 content', () => {
    const content = '# 只有一级\n正文\n#### 四级'
    expect(buildReportToc(content, '目录')).toBe(content)
  })

  it('不修改传入的 content，目录格式稳定', () => {
    const content = '## A\n内容'
    const snapshot = JSON.stringify(content)
    const first = buildReportToc(content, '目录')
    expect(content).toBe('## A\n内容')
    expect(JSON.stringify(content)).toBe(snapshot)
    expect(buildReportToc(content, '目录')).toBe(first)
  })
})
