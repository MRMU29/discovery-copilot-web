import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { OpenAICompatibleProvider, type AdapterDeps } from '@/ai/providers/openai-compatible'
import { buildExtractSourcePrompt } from '@/ai/prompts/builders'
import { parseRelayResult } from '@/ai/relay/parse'
import type { ProviderConfig } from '@/ai/types'
import { db, resetDb } from '@/db/db'
import { CAPS } from '@/lib/limits'
import { setLocale, translate } from '@/lib/i18n'
import { en } from '@/lib/i18n/dictionaries/en'
import type { OstNode } from '@/schemas/entities'
import { createAssumption } from '@/services/assumptions'
import { createExperiment } from '@/services/experiments'
import { createOstNode } from '@/services/ost'
import { createProject } from '@/services/projects'
import {
  addResearchSource,
  applyResearchSummary,
  experimentOwner,
} from '@/services/research'
import {
  applyExtractedAssumptions,
  extractSourceCandidates,
  extractSourceResultSchema,
  loadExtractContext,
  type ExtractedAssumption,
  type ExtractedOpportunity,
} from '@/services/source-extract'
import {
  applyExtractedOpportunities,
  applySourceExtraction,
} from '@/pages/project/experiments/source-extract-apply'

beforeEach(async () => {
  await resetDb()
})

interface ScriptedResponse {
  status: number
  body: unknown
}

function mockFetch(responses: ScriptedResponse[]) {
  const calls: { url: string; init?: RequestInit }[] = []
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init })
    if (init?.signal?.aborted) throw new DOMException('aborted', 'AbortError')
    const next = responses.shift()
    if (!next) throw new Error('no scripted response left')
    return new Response(JSON.stringify(next.body), {
      status: next.status,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as typeof fetch
  return { fetchImpl, calls }
}

const config: ProviderConfig = {
  id: 'prov-extract',
  label: 'DeepSeek',
  kind: 'openai-compatible',
  baseUrl: 'https://api.test/v1',
  model: 'deepseek-chat',
  createdAt: '2026-10-03T00:00:00.000Z',
}

function makeProvider(fetchImpl: typeof fetch) {
  return new OpenAICompatibleProvider(config, {
    fetchImpl,
    getApiKey: () => 'test-key',
  } satisfies AdapterDeps)
}

const okChat = (content: string) => ({
  status: 200,
  body: {
    choices: [{ message: { content } }],
    usage: { prompt_tokens: 150, completion_tokens: 180 },
  },
})

const validPayload = {
  opportunities: [
    { title: '想喂鲜食但没时间每周备餐' },
    { title: '希望能按周把配好的鲜食送到家' },
  ],
  assumptions: [
    {
      statement: '养宠家庭愿意为按周配送的鲜食支付每月 300 元',
      type: 'value' as const,
      impact: 4,
      risk: 4,
    },
    {
      statement: '用户能在 3 分钟内在网页端完成一次订阅',
      type: 'usability' as const,
      impact: 3,
      risk: 2,
    },
  ],
}

const SOURCE_INPUT = {
  title: '访谈 07：价格敏感',
  url: 'https://example.com/interview-07',
  excerpt: '超过 330 我就不会续了，要是能按周把配好的鲜食送到家，我肯定订。',
}

async function seedProject() {
  const project = await createProject({ name: '鲜食订阅', description: '面向城市养宠家庭的鲜食订阅服务' })
  const outcome = await createOstNode(project.id, {
    type: 'outcome',
    parentId: null,
    title: '养宠家庭吃得省心',
    position: { x: 120, y: 120 },
  })
  const existingOpportunity = await createOstNode(project.id, {
    type: 'opportunity',
    parentId: outcome.id,
    title: '想喂鲜食但没时间每周备餐',
    position: { x: 120, y: 256 },
  })
  const existingAssumption = await createAssumption(project.id, {
    statement: '用户愿意为按周配送付费',
    type: 'value',
    impact: 4,
    risk: 3,
    confidence: null,
  })
  const experiment = await createExperiment(project.id, {
    hypothesis: '若提供周配订阅，则多数用户愿意下单',
    method: '假门测试',
  })
  const withSource = await addResearchSource(experimentOwner(experiment), SOURCE_INPUT)
  const summarized = await applyResearchSummary(experimentOwner(withSource), withSource.sources[0]!.id, {
    summary: '对按周配送到家有兴趣，但对价格敏感。',
    points: [{ text: '可接受价格有上限', quote: '超过 330 我就不会续了' }],
  })
  return {
    project,
    outcome,
    existingOpportunity,
    existingAssumption,
    experiment: summarized,
    source: summarized.sources[0]!,
  }
}

describe('extractSourceResultSchema', () => {
  it('accepts the two-group payload and drops any confidence/evidence fields', () => {
    const parsed = extractSourceResultSchema.parse({
      ...validPayload,
      assumptions: [
        {
          ...validPayload.assumptions[0],
          confidence: 0.9,
          evidenceType: 'quote',
          evidenceStrength: 'strong',
        },
      ],
    })
    expect(parsed.opportunities).toHaveLength(2)
    expect(parsed.assumptions).toHaveLength(1)
    expect(Object.keys(parsed.assumptions[0]!).sort()).toEqual(['impact', 'risk', 'statement', 'type'])
  })

  it('defaults missing lists to empty arrays (thin evidence is a valid answer)', () => {
    expect(extractSourceResultSchema.parse({})).toEqual({ opportunities: [], assumptions: [] })
    expect(extractSourceResultSchema.parse({ opportunities: [], assumptions: [] })).toEqual({
      opportunities: [],
      assumptions: [],
    })
  })

  it('rejects more than 5 items per list, bad types, out-of-range scores and short statements', () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ title: `机会 ${i}` }))
    expect(extractSourceResultSchema.safeParse({ opportunities: six }).success).toBe(false)
    expect(
      extractSourceResultSchema.safeParse({
        assumptions: Array.from({ length: 6 }, () => validPayload.assumptions[0]),
      }).success,
    ).toBe(false)
    expect(
      extractSourceResultSchema.safeParse({ assumptions: [{ ...validPayload.assumptions[0], type: 'foo' }] })
        .success,
    ).toBe(false)
    expect(
      extractSourceResultSchema.safeParse({ assumptions: [{ ...validPayload.assumptions[0], impact: 6 }] })
        .success,
    ).toBe(false)
    expect(
      extractSourceResultSchema.safeParse({ assumptions: [{ ...validPayload.assumptions[0], risk: 0 }] }).success,
    ).toBe(false)
    expect(
      extractSourceResultSchema.safeParse({ assumptions: [{ ...validPayload.assumptions[0], statement: '太短' }] })
        .success,
    ).toBe(false)
    expect(extractSourceResultSchema.safeParse({ opportunities: [{ title: '   ' }] }).success).toBe(false)
  })
})

describe('extractSourceCandidates (BYOK)', () => {
  it('rejects an empty excerpt before any request is sent', async () => {
    const { fetchImpl, calls } = mockFetch([])
    await expect(
      extractSourceCandidates(makeProvider(fetchImpl), {
        source: { title: '空素材', url: '', excerpt: '   ' },
      }),
    ).rejects.toMatchObject({
      name: 'DomainError',
      code: 'INVALID_INPUT',
      message: translate('research.extractNoExcerpt'),
    })
    expect(calls).toHaveLength(0)
  })

  it('localizes the empty-excerpt DomainError (no hard-coded Chinese)', async () => {
    const { fetchImpl, calls } = mockFetch([])
    await setLocale('en')
    try {
      await expect(
        extractSourceCandidates(makeProvider(fetchImpl), {
          source: { title: 'empty', url: '', excerpt: '  ' },
        }),
      ).rejects.toMatchObject({ name: 'DomainError', code: 'INVALID_INPUT', message: en['research.extractNoExcerpt'] })
    } finally {
      await setLocale('zh-Hans')
    }
    expect(calls).toHaveLength(0)
  })

  it('sends the extract-source prompt, parses a fenced reply and records the ledger row', async () => {
    const { project, source } = await seedProject()
    const { fetchImpl, calls } = mockFetch([
      okChat('```json\n' + JSON.stringify(validPayload) + '\n```'),
    ])

    const result = await extractSourceCandidates(makeProvider(fetchImpl), {
      projectId: project.id,
      projectName: project.name,
      projectDescription: project.description,
      source,
      existingOpportunityTitles: ['想喂鲜食但没时间每周备餐'],
      existingAssumptionStatements: ['用户愿意为按周配送付费'],
      promptOptions: { tone: 'direct', detail: 'brief' },
    })

    expect(result.data.opportunities).toHaveLength(2)
    expect(result.data.assumptions[0]!.type).toBe('value')
    expect(result.attempts).toBe(1)
    expect(calls).toHaveLength(1)

    // BYOK：system = 指令、user = 输入块（含原文与去重参考）。
    const body = JSON.parse(String(calls[0]!.init?.body)) as {
      messages: { role: string; content: string }[]
    }
    expect(body.messages[0]!.role).toBe('system')
    expect(body.messages[0]!.content).toContain('只依据给定素材原文')
    expect(body.messages[1]!.content).toContain(SOURCE_INPUT.excerpt)
    expect(body.messages[1]!.content).toContain('想喂鲜食但没时间每周备餐')
    expect(body.messages[1]!.content).toContain('用户愿意为按周配送付费')

    const requests = await db.ai_requests.toArray()
    expect(requests).toHaveLength(1)
    expect(requests[0]!.promptId).toBe('extract-source')
    expect(requests[0]!.promptVersion).toBe('1.0.0')
    expect(requests[0]!.promptOptions).toEqual({ tone: 'direct', detail: 'brief', language: 'zh-Hans' })
    expect(requests[0]!.kind).toBe('json')
    expect(requests[0]!.status).toBe('ok')
    expect(requests[0]!.projectId).toBe(project.id)
  })

  it('throws PARSE after two invalid outputs', async () => {
    const { fetchImpl } = mockFetch([
      okChat('不是 JSON'),
      okChat(JSON.stringify({ opportunities: Array.from({ length: 6 }, () => ({ title: 'x' })) })),
    ])
    await expect(
      extractSourceCandidates(makeProvider(fetchImpl), { source: SOURCE_INPUT }),
    ).rejects.toMatchObject({ code: 'PARSE' })
  })
})

describe('relay path equivalence', () => {
  it('prompt bundle → pasted snake_case reply → parseRelayResult → apply', async () => {
    const { project, outcome, source } = await seedProject()
    const bundle = buildExtractSourcePrompt({
      projectName: project.name,
      source,
      existingOpportunityTitles: ['想喂鲜食但没时间每周备餐'],
      existingAssumptionStatements: ['用户愿意为按周配送付费'],
    })
    expect(bundle.relayText).toContain(SOURCE_INPUT.excerpt)

    const relayed = [
      '这是从素材提炼的结果：',
      '```json',
      JSON.stringify({
        Opportunities: [{ Title: '希望能按周把配好的鲜食送到家' }],
        assumptions: [{ Statement: validPayload.assumptions[0]!.statement, Type: 'value', Impact: 4, Risk: 4 }],
      }),
      '```',
    ].join('\n')
    const parsed = parseRelayResult(relayed, extractSourceResultSchema)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.data.opportunities[0]!.title).toBe('希望能按周把配好的鲜食送到家')

    const applied = await applySourceExtraction({
      projectId: project.id,
      source,
      parentId: outcome.id,
      nodes: await db.ost_nodes.toArray(),
      opportunities: parsed.data.opportunities,
      assumptions: parsed.data.assumptions,
    })
    expect(applied).toEqual({ opportunities: 1, assumptions: 1 })
    // Relay 路径不产生 AI 请求账本（纯本地）。
    expect(await db.ai_requests.count()).toBe(0)
  })
})

describe('applyExtractedAssumptions', () => {
  it('creates assumptions with ai-suggestion audit, null confidence and cloned sources', async () => {
    const { project, source, experiment } = await seedProject()
    const picks: ExtractedAssumption[] = validPayload.assumptions

    const created = await applyExtractedAssumptions(project.id, picks, source)
    expect(created).toBe(2)

    const rows = await db.assumptions.where('projectId').equals(project.id).toArray()
    expect(rows).toHaveLength(3) // 既有 1 条 + 新建 2 条
    const newRows = rows.filter((row) => row.statement !== '用户愿意为按周配送付费')
    expect(newRows).toHaveLength(2)

    const cloneIds = new Set<string>()
    for (const row of newRows) {
      expect(row.confidence).toBeNull()
      expect(row.sources).toHaveLength(1)
      const attached = row.sources[0]!
      expect(attached.id).not.toBe(source.id)
      cloneIds.add(attached.id)
      // 克隆保留原文/摘要/要点/出处，但 addedAt 是本次写入时间（不是原素材的旧值）
      expect(attached.title).toBe(source.title)
      expect(attached.url).toBe(source.url)
      expect(attached.excerpt).toBe(source.excerpt)
      expect(attached.summary).toBe(source.summary)
      expect(attached.keyPoints).toEqual(source.keyPoints)
      expect(attached.addedAt).not.toBe(source.addedAt)

      const events = await db.score_events.where('assumptionId').equals(row.id).toArray()
      expect(events).toHaveLength(1)
      expect(events[0]!.changedBy).toBe('ai-suggestion')
      expect(events[0]!.before).toBeNull()
    }
    // 每条假设各自一份独立克隆（id 不重复）
    expect(cloneIds.size).toBe(2)

    // 原 owner 的素材原样保留（同一个 id / addedAt / 摘要，没被克隆动作改掉）
    const ownerRow = await db.experiments.get(experiment.id)
    expect(ownerRow!.sources).toHaveLength(1)
    expect(ownerRow!.sources[0]!.id).toBe(source.id)
    expect(ownerRow!.sources[0]!.addedAt).toBe(source.addedAt)
    expect(ownerRow!.sources[0]!.summary).toBe(source.summary)

    const scored = newRows.find((row) => row.statement === picks[0]!.statement)!
    expect(scored.impact).toBe(4)
    expect(scored.risk).toBe(4)
    expect(scored.priorityScore).toBe(16)
  })

  it('is a no-op for an empty pick list', async () => {
    const { project, source } = await seedProject()
    expect(await applyExtractedAssumptions(project.id, [], source)).toBe(0)
  })

  it('surfaces a DomainError (all-or-nothing) when the project would exceed the assumption cap', async () => {
    const { project, source } = await seedProject()
    const now = new Date().toISOString()
    const existing = await db.assumptions.where('projectId').equals(project.id).count()
    const seeds = Array.from({ length: CAPS.assumptions - existing - 1 }, (_, i) => ({
      id: `seed-${i}`,
      projectId: project.id,
      type: 'value' as const,
      statement: `预置假设 ${i}`,
      impact: 1,
      risk: 1,
      confidence: null,
      priorityScore: 1,
      status: 'open' as const,
      sources: [],
      createdAt: now,
      updatedAt: now,
    }))
    await db.assumptions.bulkPut(seeds)

    await expect(
      applyExtractedAssumptions(
        project.id,
        [
          { statement: '第一条新假设不会被写入', type: 'value', impact: 3, risk: 3 },
          { statement: '第二条新假设会超限', type: 'usability', impact: 2, risk: 2 },
        ],
        source,
      ),
    ).rejects.toMatchObject({ code: 'CAPACITY_LIMIT' })
    expect(await db.assumptions.where('projectId').equals(project.id).count()).toBe(CAPS.assumptions - 1)
  })
})

describe('applyExtractedOpportunities', () => {
  const picks: ExtractedOpportunity[] = validPayload.opportunities

  it('creates opportunity nodes under the chosen outcome with non-overlapping child slots and cloned sources', async () => {
    const { project, outcome, source } = await seedProject()
    const nodes = await db.ost_nodes.where('projectId').equals(project.id).toArray()

    const result = await applyExtractedOpportunities(project.id, outcome.id, nodes, picks, source)
    expect(result.created).toBe(2)
    expect(result.nodes).toHaveLength(nodes.length + 2)

    const created: OstNode[] = result.nodes.slice(nodes.length)
    const cloneIds = new Set<string>()
    for (const node of created) {
      expect(node.type).toBe('opportunity')
      expect(node.parentId).toBe(outcome.id)
      expect(node.sources).toHaveLength(1)
      expect(node.sources[0]!.id).not.toBe(source.id)
      expect(node.sources[0]!.excerpt).toBe(source.excerpt)
      cloneIds.add(node.sources[0]!.id)
    }
    expect(cloneIds.size).toBe(2)

    // 落点是 childSlot 算的：都在父节点下方，且两个新节点互不重叠
    for (const node of created) expect(node.position.y).toBe(outcome.position.y + 96 + 40)
    expect(created[0]!.position.x).not.toBe(created[1]!.position.x)

    // 已落库，且回读到的 sources 已挂好
    const stored = await db.ost_nodes.where('projectId').equals(project.id).toArray()
    expect(stored.map((node) => node.title)).toContain(picks[0]!.title)
    expect(stored.find((node) => node.title === picks[1]!.title)!.sources[0]!.title).toBe(source.title)
  })

  it('rejects a missing parent, a non-outcome parent and capacity overflow with DomainError', async () => {
    const { project, outcome, existingOpportunity, source } = await seedProject()
    const nodes = await db.ost_nodes.where('projectId').equals(project.id).toArray()

    await expect(
      applyExtractedOpportunities(project.id, null, nodes, picks.slice(0, 1), source),
    ).rejects.toMatchObject({ code: 'PARENT_RULE' })
    await expect(
      applyExtractedOpportunities(project.id, existingOpportunity.id, nodes, picks.slice(0, 1), source),
    ).rejects.toMatchObject({ code: 'PARENT_RULE' })

    const now = new Date().toISOString()
    const full: OstNode[] = [
      outcome,
      ...Array.from({ length: CAPS.ostNodes - nodes.length + 1 }, (_, i) => ({
        ...outcome,
        id: `seed-node-${i}`,
        title: `预置节点 ${i}`,
        parentId: null,
        type: 'outcome' as const,
        sources: [],
        createdAt: now,
      })),
      ...nodes.filter((node) => node.id !== outcome.id),
    ]
    expect(full.length).toBe(CAPS.ostNodes + 1)
    await expect(
      applyExtractedOpportunities(project.id, outcome.id, full, picks, source),
    ).rejects.toMatchObject({ code: 'CAPACITY_LIMIT' })
    // 校验失败时一个节点都没写
    expect(await db.ost_nodes.where('projectId').equals(project.id).count()).toBe(nodes.length)
  })

  it('is a no-op when no opportunities are picked', async () => {
    const { project, source } = await seedProject()
    const nodes = await db.ost_nodes.where('projectId').equals(project.id).toArray()
    const result = await applyExtractedOpportunities(project.id, null, nodes, [], source)
    expect(result.created).toBe(0)
    expect(result.nodes).toHaveLength(nodes.length)
  })
})

describe('applySourceExtraction (combined)', () => {
  it('applies both groups in one go and keeps the two kinds independent', async () => {
    const { project, outcome, source } = await seedProject()
    const nodes = await db.ost_nodes.where('projectId').equals(project.id).toArray()
    const result = await applySourceExtraction({
      projectId: project.id,
      source,
      parentId: outcome.id,
      nodes,
      opportunities: validPayload.opportunities,
      assumptions: validPayload.assumptions,
    })
    expect(result).toEqual({ opportunities: 2, assumptions: 2 })
    expect(await db.ost_nodes.where('projectId').equals(project.id).count()).toBe(nodes.length + 2)
    expect(await db.assumptions.where('projectId').equals(project.id).count()).toBe(3)
  })

  it('no outcome path: assumptions still apply when only assumptions are picked', async () => {
    const { project, source } = await seedProject()
    const nodes = await db.ost_nodes.where('projectId').equals(project.id).toArray()
    const result = await applySourceExtraction({
      projectId: project.id,
      source,
      parentId: null,
      nodes,
      opportunities: [],
      assumptions: validPayload.assumptions.slice(0, 1),
    })
    expect(result).toEqual({ opportunities: 0, assumptions: 1 })
    expect(await db.assumptions.where('projectId').equals(project.id).count()).toBe(2)
  })

  it('rolls back assumptions and already-created opportunities when a later createOstNode fails (M5)', async () => {
    const { project, outcome, source } = await seedProject()
    const snapshotNodes = await db.ost_nodes.where('projectId').equals(project.id).toArray()
    // 模拟另一标签页在快照之后把节点数顶到上限：调用方快照看不出来，
    // 预校验通过，第 1 条机会建完刚好触顶，第 2 条 createOstNode 报 CAPACITY_LIMIT。
    const now = new Date().toISOString()
    const filler = Array.from({ length: CAPS.ostNodes - snapshotNodes.length - 1 }, (_, i) => ({
      id: `filler-${i}`,
      projectId: project.id,
      type: 'outcome' as const,
      parentId: null,
      title: `占位结果 ${i}`,
      position: { x: 0, y: 0 },
      linkedAssumptionId: null,
      linkedExperimentId: null,
      importance: null,
      satisfaction: null,
      sources: [],
      createdAt: now,
    }))
    await db.ost_nodes.bulkPut(filler)
    const beforeNodes = await db.ost_nodes.where('projectId').equals(project.id).count()
    const beforeAssumptions = await db.assumptions.where('projectId').equals(project.id).count()
    const beforeEvents = await db.score_events.where('projectId').equals(project.id).count()

    await expect(
      applySourceExtraction({
        projectId: project.id,
        source,
        parentId: outcome.id,
        nodes: snapshotNodes,
        opportunities: validPayload.opportunities, // 2 条：第 2 条失败
        assumptions: validPayload.assumptions, // 2 条：必须一起回滚
      }),
    ).rejects.toMatchObject({ code: 'CAPACITY_LIMIT' })

    // 新建的两条假设、已建的第 1 条机会、以及新假设的审计事件全部被清掉。
    expect(await db.assumptions.where('projectId').equals(project.id).count()).toBe(beforeAssumptions)
    expect(await db.ost_nodes.where('projectId').equals(project.id).count()).toBe(beforeNodes)
    expect(await db.score_events.where('projectId').equals(project.id).count()).toBe(beforeEvents)
    const storedNodes = await db.ost_nodes.where('projectId').equals(project.id).toArray()
    // seed 里已有一条同名既有机会；回滚后不能再多出本次新建的那条
    expect(storedNodes.filter((node) => node.title === validPayload.opportunities[0]!.title)).toHaveLength(1)
    expect(storedNodes.filter((node) => node.title === validPayload.opportunities[1]!.title)).toHaveLength(0)
    const statements = (await db.assumptions.where('projectId').equals(project.id).toArray()).map(
      (row) => row.statement,
    )
    expect(statements).not.toContain(validPayload.assumptions[0]!.statement)
    expect(statements).not.toContain(validPayload.assumptions[1]!.statement)
  })

  it('refuses to write assumptions when the opportunity parent is invalid', async () => {
    const { project, source } = await seedProject()
    const nodes = await db.ost_nodes.where('projectId').equals(project.id).toArray()
    await expect(
      applySourceExtraction({
        projectId: project.id,
        source,
        parentId: null,
        nodes,
        opportunities: validPayload.opportunities,
        assumptions: validPayload.assumptions,
      }),
    ).rejects.toMatchObject({ code: 'PARENT_RULE' })
    // 机会校验先跑：假设一条都没写
    expect(await db.assumptions.where('projectId').equals(project.id).count()).toBe(1)
  })
})

describe('loadExtractContext', () => {
  it('returns project meta, all assumptions and all OST nodes', async () => {
    const { project, outcome, existingOpportunity, existingAssumption, source } = await seedProject()
    const ctx = await loadExtractContext(project.id)
    expect(ctx.projectName).toBe(project.name)
    expect(ctx.projectDescription).toBe('面向城市养宠家庭的鲜食订阅服务')
    expect(ctx.assumptions.map((a) => a.id)).toContain(existingAssumption.id)
    expect(ctx.nodes.map((n) => n.id)).toEqual(expect.arrayContaining([outcome.id, existingOpportunity.id]))
    expect(source.excerpt).toBeTruthy()
  })
})
