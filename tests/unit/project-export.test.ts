// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  assumptionSchema,
  experimentSchema,
  ostNodeSchema,
  projectSchema,
  reportSchema,
} from '@/schemas/entities'
import {
  PACKAGE_MAX_BYTES,
  buildProjectPackageDocument,
  packageFileName,
} from '@/lib/project-export'

const TS = '2026-11-25T00:00:00.000Z'

const project = projectSchema.parse({
  id: 'p1',
  name: '<script>alert(1)</script> 记账',
  description: '面向自由职业者',
  createdAt: TS,
  updatedAt: TS,
})

const assumption = assumptionSchema.parse({
  id: 'a1',
  projectId: 'p1',
  type: 'value',
  statement: '<b>愿意付费</b>',
  impact: 4,
  risk: 5,
  priorityScore: 20,
  createdAt: TS,
  updatedAt: TS,
})

const experiment = experimentSchema.parse({
  id: 'e1',
  projectId: 'p1',
  hypothesis: '若提供模板则完成率上升',
  method: '假门测试',
  status: 'completed',
  outcome: 'supported',
  evidenceType: null,
  evidenceStrength: null,
  ifSupported: null,
  ifRefuted: null,
  sources: [],
  metric: '点击率',
  actualValue: '28%',
  createdAt: TS,
  updatedAt: TS,
})

const report = reportSchema.parse({
  id: 'r1',
  projectId: 'p1',
  title: '发现报告',
  content: '## 背景\n正文 **加粗**\n\n## 结论\n下一步',
  generatedAt: TS,
  generatedSections: ['背景', '结论'],
  createdAt: TS,
  updatedAt: TS,
})

function node(id: string, x: number, y: number, parentId: string | null = null) {
  return ostNodeSchema.parse({
    id,
    projectId: 'p1',
    type: parentId ? 'solution' : 'outcome',
    parentId,
    title: `节点 ${id}`,
    position: { x, y },
    createdAt: TS,
  })
}

describe('buildProjectPackageDocument', () => {
  it('escapes user text and keeps a locked-down CSP', () => {
    const html = buildProjectPackageDocument({
      project,
      assumptions: [assumption],
      experiments: [experiment],
      ostNodes: [],
      reports: [report],
    })
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; 记账')
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;b&gt;愿意付费&lt;/b&gt;')
    expect(html).toContain("default-src 'none'")
  })

  it('references nothing external (only inline styles and data: images)', () => {
    const html = buildProjectPackageDocument({
      project,
      assumptions: [assumption],
      experiments: [],
      ostNodes: [node('n1', 0, 0)],
      reports: [],
    })
    expect(html).not.toMatch(/(?:src|href)="https?:/i)
    expect(html).not.toMatch(/<script/i)
  })

  it('renders report markdown through the sanitizer', () => {
    const html = buildProjectPackageDocument({
      project,
      assumptions: [],
      experiments: [],
      ostNodes: [],
      reports: [report],
    })
    expect(html).toContain('<h2>背景</h2>')
    expect(html).toContain('<strong>加粗</strong>')
  })

  it('falls back to a grid when every OST node sits at (0,0)', () => {
    const html = buildProjectPackageDocument({
      project,
      assumptions: [],
      experiments: [],
      ostNodes: [node('n1', 0, 0), node('n2', 0, 0)],
      reports: [],
    })
    const xs = [...html.matchAll(/<rect x="(\d+)"/g)].map((m) => Number(m[1]))
    expect(xs).toHaveLength(2)
    expect(new Set(xs).size).toBe(2) // cannot overlap
  })

  it('draws one edge per parent link', () => {
    const html = buildProjectPackageDocument({
      project,
      assumptions: [],
      experiments: [],
      ostNodes: [node('n1', 0, 0), node('n2', 0, 200, 'n1')],
      reports: [],
    })
    expect((html.match(/<path d="M/g) ?? []).length).toBe(1)
  })

  it('shows empty-state copy instead of empty tables', () => {
    const html = buildProjectPackageDocument({
      project,
      assumptions: [],
      experiments: [],
      ostNodes: [],
      reports: [],
    })
    expect(html).toContain('pkg-empty')
    expect(html).not.toContain('<table class="pkg-table"')
  })
})

describe('packageFileName', () => {
  it('strips filesystem-hostile characters and keeps CJK', () => {
    expect(packageFileName('宠物/鲜食:外卖')).toBe('宠物-鲜食-外卖-package.html')
  })

  it('falls back when the name is only punctuation', () => {
    expect(packageFileName('///')).toBe('project-package.html')
  })
})

describe('PACKAGE_MAX_BYTES', () => {
  it('is the documented 2 MB ceiling', () => {
    expect(PACKAGE_MAX_BYTES).toBe(2 * 1024 * 1024)
  })
})

describe('评审包（v0.2.7）', () => {
  const input = {
    project,
    assumptions: [assumption],
    experiments: [experiment],
    ostNodes: [],
    reports: [],
  }

  it('两种模式都有稳定编号与行锚点', () => {
    for (const mode of ['standard', 'review'] as const) {
      const html = buildProjectPackageDocument(input, null, mode)
      expect(html).toContain('>A-01<')
      expect(html).toContain('>E-01<')
      expect(html).toContain('id="a-01"')
      expect(html).toContain('id="e-01"')
    }
  })

  it('只有评审模式带「怎么给反馈」和回填模板', () => {
    const standard = buildProjectPackageDocument(input, null, 'standard')
    const review = buildProjectPackageDocument(input, null, 'review')
    // 样式表里始终有 .pkg-review 规则，所以断言的是正文里的那个 section
    expect(standard).not.toContain('<section class="pkg-review">')
    expect(review).toContain('<section class="pkg-review">')
    expect(review).toContain('A-01 |  |')
    expect(review).toContain('E-01 |  |')
  })

  it('模板不会为不存在的条目编号', () => {
    const html = buildProjectPackageDocument({ ...input, assumptions: [], experiments: [] }, null, 'review')
    expect(html).toContain('<section class="pkg-review">')
    expect(html).not.toContain('A-01 |  |')
    expect(html).not.toContain('E-01 |  |')
  })

  it('文件名区分评审包', () => {
    expect(packageFileName('烟测 项目')).toBe('烟测-项目-package.html')
    expect(packageFileName('烟测 项目', 'review')).toBe('烟测-项目-review.html')
  })
})

describe('出处（v0.3.1）：假设表与 OST 机会节点随包导出', () => {
  const source = {
    id: 's1',
    title: '<img src=x onerror=alert(1)> 访谈 07',
    url: 'javascript:alert(1)',
    excerpt: '超过 330 我就不会续了。',
    summary: null,
    keyPoints: [{ text: '可接受上限约 330 元', quote: '<script>alert("q")</script> 超过 330 我就不会续了' }],
    addedAt: TS,
  }
  const sourcedAssumption = assumptionSchema.parse({
    id: 'a1',
    projectId: 'p1',
    type: 'value',
    statement: '用户愿意付费',
    impact: 4,
    risk: 5,
    priorityScore: 20,
    sources: [source],
    createdAt: TS,
    updatedAt: TS,
  })
  const opportunity = ostNodeSchema.parse({
    id: 'n1',
    projectId: 'p1',
    type: 'opportunity',
    parentId: 'o1',
    title: '养宠家庭想喂鲜食但没时间做',
    position: { x: 0, y: 0 },
    sources: [source],
    createdAt: TS,
  })

  it('没有素材时保持现状：不出现出处列，也没有 OST 出处区块', () => {
    const html = buildProjectPackageDocument({
      project,
      assumptions: [assumption],
      experiments: [],
      ostNodes: [node('n1', 0, 0)],
      reports: [],
    })
    expect(html).not.toContain('<th>出处</th>')
    expect(html).not.toContain('<ul class="pkg-sources">')
    expect(html).not.toContain('<div class="pkg-ost-sources">')
  })

  it('假设存在 sources 时增加出处列，标题与逐字引用都经 HTML 转义', () => {
    const html = buildProjectPackageDocument({
      project,
      assumptions: [sourcedAssumption],
      experiments: [],
      ostNodes: [],
      reports: [],
    })
    expect(html).toContain('<th>出处</th>')
    expect(html).toContain('<ul class="pkg-sources">')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; 访谈 07')
    expect(html).not.toContain('<img src=x')
    // 每条素材只带一段：优先取逐字引用，尖括号与引号全部转义
    expect(html).toContain('&lt;script&gt;alert(&quot;q&quot;)&lt;/script&gt; 超过 330 我就不会续了')
    expect(html).not.toContain('<script>alert("q")</script>')
  })

  it('假设没有素材而其它假设有时，空行仍占位为破折号', () => {
    const plain = assumptionSchema.parse({
      id: 'a2',
      projectId: 'p1',
      type: 'value',
      statement: '另一条假设',
      impact: 2,
      risk: 2,
      priorityScore: 4,
      createdAt: TS,
      updatedAt: TS,
    })
    const html = buildProjectPackageDocument({
      project,
      assumptions: [sourcedAssumption, plain],
      experiments: [],
      ostNodes: [],
      reports: [],
    })
    expect(html).toContain('<th>出处</th>')
    expect(html).toContain('<td>—</td>')
  })

  it('OST 机会节点有素材时在画布下方附出处列表', () => {
    const html = buildProjectPackageDocument({
      project,
      assumptions: [],
      experiments: [],
      ostNodes: [opportunity],
      reports: [],
    })
    expect(html).toContain('<div class="pkg-ost-sources">')
    expect(html).toContain('养宠家庭想喂鲜食但没时间做')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; 访谈 07')
    expect(html).not.toContain('<img src=x')
  })

  it('长引用截断到 120（含省略号）再加省略号', () => {
    const longQuote = '引'.repeat(200)
    const withLong = assumptionSchema.parse({
      id: 'a3',
      projectId: 'p1',
      type: 'value',
      statement: '长引用',
      impact: 3,
      risk: 3,
      priorityScore: 9,
      sources: [{ ...source, id: 's2', title: '长访谈', keyPoints: [{ text: '要点', quote: longQuote }] }],
      createdAt: TS,
      updatedAt: TS,
    })
    const html = buildProjectPackageDocument({
      project,
      assumptions: [withLong],
      experiments: [],
      ostNodes: [],
      reports: [],
    })
    expect(html).toContain(`“${'引'.repeat(119)}…”`)
    expect(html).not.toContain('引'.repeat(120))
  })

  it('评审模式同样带出处（两种模式共用 sections）', () => {
    const html = buildProjectPackageDocument(
      { project, assumptions: [sourcedAssumption], experiments: [], ostNodes: [opportunity], reports: [] },
      null,
      'review',
    )
    expect(html).toContain('<section class="pkg-review">')
    expect(html).toContain('<th>出处</th>')
    expect(html).toContain('<div class="pkg-ost-sources">')
  })
})

describe('评审回填锚点（feat/review-feedback）', () => {
  const low = assumptionSchema.parse({
    id: 'a-low',
    projectId: 'p1',
    type: 'value',
    statement: '低优先假设',
    impact: 2,
    risk: 2,
    priorityScore: 4,
    createdAt: TS,
    updatedAt: TS,
  })
  const high = assumptionSchema.parse({
    id: 'a-high',
    projectId: 'p1',
    type: 'value',
    statement: '高优先假设',
    impact: 4,
    risk: 5,
    priorityScore: 20,
    createdAt: TS,
    updatedAt: TS,
  })
  const exp1 = experimentSchema.parse({
    id: 'e-1',
    projectId: 'p1',
    hypothesis: '第一条实验假设',
    method: '假门测试',
    status: 'planned',
    createdAt: TS,
    updatedAt: TS,
  })
  const exp2 = experimentSchema.parse({
    id: 'e-2',
    projectId: 'p1',
    hypothesis: '第二条实验假设',
    method: '访谈',
    status: 'completed',
    outcome: 'refuted',
    createdAt: TS,
    updatedAt: TS,
  })
  const unsortedInput = {
    project,
    // 故意低优先在前：模板编号与表格行必须同时按优先分排序。
    assumptions: [low, high],
    experiments: [exp1, exp2],
    ostNodes: [],
    reports: [],
  }

  function manifestOf(html: string) {
    const match = /<script type="application\/json" id="dcp-review-manifest">([\s\S]*?)<\/script>/.exec(html)
    expect(match).not.toBeNull()
    return JSON.parse(match![1].replace(/\\u003c/g, '<').replace(/\\u003e/g, '>').replace(/\\u0026/g, '&')) as {
      version: number
      assumptions: { code: string; id: string }[]
      experiments: { code: string; id: string }[]
    }
  }

  it('review 模式内嵌 manifest，编号与表格行、模板使用同一份排序', () => {
    const html = buildProjectPackageDocument(unsortedInput, null, 'review')
    const manifest = manifestOf(html)
    expect(manifest.version).toBe(1)
    expect(manifest.assumptions).toEqual([
      { code: 'A-01', id: 'a-high' },
      { code: 'A-02', id: 'a-low' },
    ])
    expect(manifest.experiments).toEqual([
      { code: 'E-01', id: 'e-1' },
      { code: 'E-02', id: 'e-2' },
    ])
    // 行锚点 a-01 里确实是高优先那条；模板 A-01 与 manifest A-01 指向同一个 id
    const rowA01 = /<tr id="a-01"[^>]*>[\s\S]*?<\/tr>/.exec(html)?.[0] ?? ''
    expect(rowA01).toContain('高优先假设')
    expect(rowA01).toContain('A-01')
    expect(/<tr id="a-02"[^>]*>[\s\S]*?<\/tr>/.exec(html)?.[0]).toContain('低优先假设')
    expect(html).toContain('A-01 |  |')
    expect(html).toContain('A-02 |  |')
    expect(html).toContain('E-01 |  |')
  })

  it('standard 模式不包含 manifest', () => {
    const html = buildProjectPackageDocument(unsortedInput, null, 'standard')
    expect(html).not.toContain('dcp-review-manifest')
    expect(html).not.toMatch(/<script/i)
  })

  it('manifest 不产生 </script> 注入', () => {
    const evil = assumptionSchema.parse({
      id: 'x</script><script>alert(1)</script>',
      projectId: 'p1',
      type: 'value',
      statement: '恶意 id',
      impact: 3,
      risk: 3,
      priorityScore: 10,
      createdAt: TS,
      updatedAt: TS,
    })
    const html = buildProjectPackageDocument(
      { project, assumptions: [evil], experiments: [], ostNodes: [], reports: [] },
      null,
      'review',
    )
    expect(html).not.toContain('</script><script>alert(1)')
    expect(html.match(/<\/script>/g)).toHaveLength(1)
    expect(html).toContain('\\u003c/script\\u003e')
    expect(manifestOf(html).assumptions[0].id).toBe('x</script><script>alert(1)</script>')
  })
})
