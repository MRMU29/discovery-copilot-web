import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resetDb } from '@/db/db'
import { DomainError, describeError } from '@/lib/errors'
import { setLocale, translate } from '@/lib/i18n'
import { createProvider } from '@/ai'
import { resolveOpportunityParent } from '@/pages/project/experiments/source-extract-apply'
import { validatePluginPackage } from '@/plugins/validate'
import { createDecision } from '@/services/decisions'
import { runWidgetQuery } from '@/services/plugin-metrics'
import { renameProject } from '@/services/projects'
import { createReport, deleteReport, getReport, updateReport } from '@/services/reports'
import { updateSettings } from '@/services/settings'

async function capture(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (err) {
    return err
  }
  throw new Error('expected rejection')
}

function expectKeyed(err: unknown, key: string, params?: Record<string, string | number>): DomainError {
  expect(err).toBeInstanceOf(DomainError)
  const domain = err as DomainError
  expect(domain.key).toBe(key)
  if (params) expect(domain.params).toEqual(params)
  return domain
}

beforeEach(async () => {
  await resetDb()
  await setLocale('zh-Hans')
})

afterEach(async () => {
  await setLocale('zh-Hans')
})

describe('DomainError i18n keys at service boundaries (batch D)', () => {
  it('reports service: NOT_FOUND fallback stays Chinese, en UI says English', async () => {
    const projectMissing = expectKeyed(
      await capture(createReport('no-project', { title: 'x' })),
      'errors.project.notFoundOrTrashed',
      { id: 'no-project' },
    )
    expect(projectMissing.message).toBe('项目不存在或已在回收站: no-project')

    await setLocale('en')
    expect(describeError(projectMissing)).toBe('Project not found or in the recycle bin: no-project')

    for (const promise of [
      getReport('missing'),
      updateReport('missing', { title: 'x' }),
      deleteReport('missing'),
    ]) {
      const missing = expectKeyed(await capture(promise), 'errors.report.notFound', { id: 'missing' })
      expect(missing.message).toBe('报告不存在: missing')
      expect(describeError(missing)).toBe('Report not found: missing')
      expect(translate(missing.key!, missing.params)).toBe('Report not found: missing')
    }
  })

  it('settings service: secret rejection and validation failure carry keys/params', async () => {
    const secret = expectKeyed(
      await capture(updateSettings({ apiKey: 'fake-key-not-real' })),
      'errors.settings.secretFieldRejected',
      { key: 'apiKey' },
    )
    expect(secret.message).toBe('设置不允许携带疑似密钥字段: apiKey')

    const invalid = expectKeyed(
      await capture(updateSettings({ language: 'xx' })),
      'errors.settings.validationFailed',
    )
    expect(invalid.params?.paths).toContain('language')

    await setLocale('en')
    expect(describeError(secret)).toBe('Settings must not contain a secret-like field: apiKey')
    expect(describeError(invalid)).toBe(`Settings validation failed: ${String(invalid.params?.paths)}`)
  })

  it('plugin-metrics: project-only query fails with a keyed DomainError', async () => {
    const err = expectKeyed(
      await capture(runWidgetQuery('project.counts', {}, { kind: 'dashboard' })),
      'errors.pluginMetrics.projectScopeOnly',
    )
    expect(err.message).toBe('该查询只支持项目作用域')
    await setLocale('en')
    expect(describeError(err)).toBe('This query only supports project scope')
  })

  it('decisions / projects validation errors carry keys', async () => {
    const decision = expectKeyed(
      await capture(createDecision('no-project', { statement: 'x' })),
      'errors.project.notFoundOrTrashed',
      { id: 'no-project' },
    )
    expect(decision.message).toBe('项目不存在或已在回收站: no-project')

    const project = expectKeyed(
      await capture(renameProject('missing-id', '   ')),
      'errors.project.nameRequired',
    )
    expect(project.message).toBe('项目名称不能为空')
    const missingProject = expectKeyed(
      await capture(renameProject('missing-id', '新名字')),
      'errors.project.notFound',
      { id: 'missing-id' },
    )
    expect(missingProject.message).toBe('项目不存在: missing-id')
    await setLocale('en')
    expect(describeError(project)).toBe('Project name cannot be empty')
    expect(describeError(missingProject)).toBe('Project not found: missing-id')
  })

  it('plugins / AI errors follow the active locale', async () => {
    await setLocale('en')

    const plugin = validatePluginPackage(
      JSON.stringify({
        id: 'test-plugin',
        name: 'Test',
        version: '1.0.0',
        apiVersion: 1,
        capabilities: ['unknown-cap'],
      }),
      { appVersion: '0.3.0', bundledIds: [], installed: [] },
    )
    expect(plugin.problems.map((problem) => problem.message)).toContain(
      'Unknown capability declaration: unknown-cap',
    )

    expect(() =>
      createProvider({ kind: 'bogus' } as never, { getApiKey: () => null }),
    ).toThrow('Unknown Provider type: bogus')
  })

  it('source-extract-apply carries i18n keys while keeping the Chinese fallback', async () => {
    let caught: unknown
    try {
      resolveOpportunityParent([], null, 1)
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(DomainError)
    const err = caught as DomainError
    expect(err.key).toBe('errors.ost.opportunityParentRequired')
    expect(err.message).toBe('机会节点必须有父节点：请先选择目标结果（outcome）')

    await setLocale('en')
    expect(describeError(err)).toBe(
      'An opportunity node must have a parent: choose a target outcome first',
    )
  })
})
