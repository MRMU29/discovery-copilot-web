import { describe, expect, it } from 'vitest'
import { DomainError, describeError } from '@/lib/errors'
import { setLocale } from '@/lib/i18n'
import { assumptionSchema, decisionSchema } from '@/schemas/entities'
import { readRow, readRows } from '@/services/row-codec'

const NOW = '2026-12-20T10:00:00.000Z'

function validDecision() {
  return decisionSchema.parse({
    id: 'd1',
    projectId: 'p1',
    statement: '先做假门测试',
    rationale: '成本最低',
    decidedAt: NOW,
    status: 'active',
    createdAt: NOW,
    updatedAt: NOW,
  })
}

function captureError(run: () => unknown): unknown {
  try {
    run()
  } catch (error) {
    return error
  }
  throw new Error('期望抛错，但调用成功返回')
}

describe('row-codec · 读路径统一容错（C3）', () => {
  it('正常行原样返回领域对象', () => {
    const row = validDecision()
    expect(readRow(decisionSchema, 'errors.rowCodec.corruptRow.decision', row)).toEqual(row)
    expect(readRows(decisionSchema, 'errors.rowCodec.corruptRow.decision', [row, row])).toEqual([row, row])
  })

  it('缺可选字段的旧行由 zod 默认值补齐（不开天窗也不误报损坏）', () => {
    // 旧 assumption 行：没有 confidence / status / priorityScore / sources。
    const legacy = {
      id: 'a-legacy',
      projectId: 'p1',
      type: 'value',
      statement: '旧假设',
      impact: 4,
      risk: 3,
      createdAt: NOW,
      updatedAt: NOW,
    }
    const parsed = readRow(assumptionSchema, 'errors.rowCodec.corruptRow.assumption', legacy)
    expect(parsed).toMatchObject({
      id: 'a-legacy',
      confidence: null,
      status: 'open',
      priorityScore: 0,
      sources: [],
    })
  })

  it('坏行抛 DomainError(CORRUPT_ROW)，文案含实体名与行 id，并带 i18n key/params', () => {
    const error = captureError(() =>
      readRow(decisionSchema, 'errors.rowCodec.corruptRow.decision', {
        ...validDecision(),
        id: 'd-bad',
        statement: '',
      }),
    )
    expect(error).toBeInstanceOf(DomainError)
    expect((error as DomainError).code).toBe('CORRUPT_ROW')
    expect((error as Error).message).toBe('决策数据损坏且无法规范化: d-bad')
    expect((error as DomainError).key).toBe('errors.rowCodec.corruptRow.decision')
    expect((error as DomainError).params).toEqual({ id: 'd-bad' })
  })

  it('坏行缺少 id 时占位 (unknown id)；非对象行同样走占位', () => {
    const noId = captureError(() =>
      readRow(decisionSchema, 'errors.rowCodec.corruptRow.report', { statement: '' }),
    )
    expect((noId as Error).message).toBe('报告数据损坏且无法规范化: (unknown id)')
    expect((noId as DomainError).key).toBe('errors.rowCodec.corruptRow.report')
    const notObject = captureError(() => readRow(decisionSchema, 'errors.rowCodec.corruptRow.report', null))
    expect((notObject as Error).message).toBe('报告数据损坏且无法规范化: (unknown id)')
  })

  it('readRows 逐行校验：任何一行坏掉都带该行 id 抛出', () => {
    const good = validDecision()
    const error = captureError(() =>
      readRows(decisionSchema, 'errors.rowCodec.corruptRow.decision', [
        good,
        { ...good, id: 'd-corrupt', statement: '' },
      ]),
    )
    expect((error as DomainError).code).toBe('CORRUPT_ROW')
    expect((error as Error).message).toBe('决策数据损坏且无法规范化: d-corrupt')
    expect((error as DomainError).key).toBe('errors.rowCodec.corruptRow.decision')
    expect((error as DomainError).params).toEqual({ id: 'd-corrupt' })
  })

  it('CORRUPT_ROW 的 label 走 i18n：en 下实体名与文案为英文，切回中文仍恢复', async () => {
    const error = captureError(() =>
      readRow(decisionSchema, 'errors.rowCodec.corruptRow.decision', {
        ...validDecision(),
        id: 'd-en',
        statement: '',
      }),
    )
    await setLocale('en')
    try {
      expect(describeError(error)).toBe('Decision data is corrupt and cannot be normalized: d-en')
    } finally {
      await setLocale('zh-Hans')
    }
    expect(describeError(error)).toBe('决策数据损坏且无法规范化: d-en')
  })
})
