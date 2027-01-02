// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDataHealth } from '@/app/hooks/useDataHealth'
import { db, resetDb } from '@/db/db'
import { DomainError } from '@/lib/errors'
import { assumptionSchema, projectSchema } from '@/schemas/entities'
import type { HealthIssue, HealthReport } from '@/services/health'

const healthCtl = vi.hoisted(() => ({
  scanOverride: null as null | (() => Promise<HealthReport>),
  repairOverride: null as null | ((issue: HealthIssue) => Promise<void>),
  actualScan: null as null | (() => Promise<HealthReport>),
  actualRepair: null as null | ((issue: HealthIssue) => Promise<void>),
  scanCalls: 0,
  repairCalls: 0,
}))

const confirmCtl = vi.hoisted(() => ({
  confirmAction: vi.fn<(options: unknown) => Promise<boolean>>(),
}))

vi.mock('@/components/ui/confirm', () => ({
  confirmAction: confirmCtl.confirmAction,
}))

vi.mock('@/services/health', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/health')>()
  healthCtl.actualScan = actual.scanDataHealth
  healthCtl.actualRepair = actual.repairHealthIssue
  return {
    ...actual,
    scanDataHealth: async (): Promise<HealthReport> => {
      healthCtl.scanCalls += 1
      return healthCtl.scanOverride ? healthCtl.scanOverride() : actual.scanDataHealth()
    },
    repairHealthIssue: async (issue: HealthIssue): Promise<void> => {
      healthCtl.repairCalls += 1
      return healthCtl.repairOverride ? healthCtl.repairOverride(issue) : actual.repairHealthIssue(issue)
    },
  }
})

function Harness() {
  const { report, scanning, repairingKey, error, notice, scan, repair } = useDataHealth()
  const firstIssue = report?.issues[0]
  return (
    <div>
      <output data-testid="scanning">{String(scanning)}</output>
      <output data-testid="report">{report ? `${report.issues.length}:${report.scannedAt}` : 'null'}</output>
      <output data-testid="repairing">{repairingKey ?? 'null'}</output>
      <output data-testid="error">{error ?? 'null'}</output>
      <output data-testid="notice">{notice ?? 'null'}</output>
      <button type="button" onClick={() => void scan()}>
        scan
      </button>
      <button
        type="button"
        disabled={!firstIssue}
        onClick={() => {
          if (firstIssue) void repair(firstIssue)
        }}
      >
        repair
      </button>
    </div>
  )
}

const TS = '2026-12-30T00:00:00.000Z'

async function seedProjectAndOrphan() {
  await db.projects.put(
    projectSchema.parse({ id: 'p1', name: '健康检查项目', createdAt: TS, updatedAt: TS }),
  )
  await db.assumptions.put(
    assumptionSchema.parse({
      id: 'orphan-1',
      projectId: 'ghost-project',
      type: 'value',
      statement: '孤儿假设',
      impact: 3,
      risk: 3,
      createdAt: TS,
      updatedAt: TS,
    }),
  )
}

beforeEach(async () => {
  await resetDb()
  healthCtl.scanOverride = null
  healthCtl.repairOverride = null
  healthCtl.scanCalls = 0
  healthCtl.repairCalls = 0
  confirmCtl.confirmAction.mockReset()
  confirmCtl.confirmAction.mockResolvedValue(true)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useDataHealth · 本地数据自检状态机', () => {
  it('扫描成功：scanning 真→假，report 出现（真实 scanDataHealth + 孤儿行）', async () => {
    await seedProjectAndOrphan()
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    healthCtl.scanOverride = async () => {
      await gate
      return healthCtl.actualScan!()
    }

    render(<Harness />)
    expect(screen.getByTestId('scanning')).toHaveTextContent('false')
    expect(screen.getByTestId('report')).toHaveTextContent('null')

    fireEvent.click(screen.getByRole('button', { name: 'scan' }))
    expect(screen.getByTestId('scanning')).toHaveTextContent('true')
    expect(screen.getByTestId('report')).toHaveTextContent('null')

    await act(async () => {
      release()
    })
    await waitFor(() => expect(screen.getByTestId('report')).toHaveTextContent(/^1:/))
    await waitFor(() => expect(screen.getByTestId('scanning')).toHaveTextContent('false'))
    expect(healthCtl.scanCalls).toBe(1)
    expect(screen.getByTestId('error')).toHaveTextContent('null')
    expect(screen.getByTestId('notice')).toHaveTextContent('null')
  })

  it('扫描失败：error 为 describeError 文案，scanning 复位，report 保持 null', async () => {
    healthCtl.scanOverride = () =>
      Promise.reject(
        new DomainError('NOT_FOUND', 'fallback-raw', {
          key: 'errors.project.notFound',
          params: { id: 'p-err' },
        }),
      )

    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'scan' }))
    expect(screen.getByTestId('scanning')).toHaveTextContent('true')

    await waitFor(() =>
      expect(screen.getByTestId('error')).toHaveTextContent('项目不存在: p-err'),
    )
    expect(screen.getByTestId('error')).not.toHaveTextContent('fallback-raw')
    expect(screen.getByTestId('scanning')).toHaveTextContent('false')
    expect(screen.getByTestId('report')).toHaveTextContent('null')
    expect(screen.getByTestId('notice')).toHaveTextContent('null')
  })

  it('repair 确认取消：不调用修复、不改变状态', async () => {
    await seedProjectAndOrphan()
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'scan' }))
    await waitFor(() => expect(screen.getByTestId('report')).toHaveTextContent(/^1:/))
    const reportBefore = screen.getByTestId('report').textContent

    confirmCtl.confirmAction.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: 'repair' }))
    await waitFor(() => expect(confirmCtl.confirmAction).toHaveBeenCalledTimes(1))
    expect(confirmCtl.confirmAction).toHaveBeenCalledWith(expect.objectContaining({ title: '请确认' }))

    expect(healthCtl.repairCalls).toBe(0)
    expect(screen.getByTestId('repairing')).toHaveTextContent('null')
    expect(screen.getByTestId('error')).toHaveTextContent('null')
    expect(screen.getByTestId('notice')).toHaveTextContent('null')
    expect(screen.getByTestId('report').textContent).toBe(reportBefore)
    expect(await db.assumptions.get('orphan-1')).toBeTruthy()
  })

  it('repair 确认后：repairingKey 设置/复位、真实修复后自动重扫并显示 notice', async () => {
    await seedProjectAndOrphan()
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'scan' }))
    await waitFor(() => expect(screen.getByTestId('report')).toHaveTextContent(/^1:/))
    expect(healthCtl.scanCalls).toBe(1)

    let releaseRepair!: () => void
    const gate = new Promise<void>((resolve) => {
      releaseRepair = resolve
    })
    healthCtl.repairOverride = async (issue) => {
      await gate
      await healthCtl.actualRepair!(issue)
    }
    confirmCtl.confirmAction.mockResolvedValueOnce(true)

    fireEvent.click(screen.getByRole('button', { name: 'repair' }))
    await waitFor(() =>
      expect(screen.getByTestId('repairing')).toHaveTextContent('orphan|assumptions|orphan-1||'),
    )
    expect(healthCtl.repairCalls).toBe(1)
    expect(screen.getByTestId('report')).toHaveTextContent(/^1:/)

    await act(async () => {
      releaseRepair()
    })
    await waitFor(() =>
      expect(screen.getByTestId('notice')).toHaveTextContent('已修复并重新扫描。'),
    )
    await waitFor(() => expect(screen.getByTestId('repairing')).toHaveTextContent('null'))
    await waitFor(() => expect(screen.getByTestId('report')).toHaveTextContent(/^0:/))
    expect(healthCtl.scanCalls).toBe(2)
    expect(await db.assumptions.get('orphan-1')).toBeUndefined()
  })

  it('修复失败：error 显示、notice 保持 null、repairingKey 复位且不重扫', async () => {
    await seedProjectAndOrphan()
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'scan' }))
    await waitFor(() => expect(screen.getByTestId('report')).toHaveTextContent(/^1:/))

    confirmCtl.confirmAction.mockResolvedValueOnce(true)
    healthCtl.repairOverride = () =>
      Promise.reject(
        new DomainError('INVALID_INPUT', 'raw-fallback', {
          key: 'errors.health.overCapacityManual',
        }),
      )

    fireEvent.click(screen.getByRole('button', { name: 'repair' }))
    await waitFor(() =>
      expect(screen.getByTestId('error')).toHaveTextContent('超出容量只能手动清理，工具不会代删数据'),
    )
    expect(screen.getByTestId('notice')).toHaveTextContent('null')
    expect(screen.getByTestId('repairing')).toHaveTextContent('null')
    expect(healthCtl.repairCalls).toBe(1)
    expect(healthCtl.scanCalls).toBe(1)
    expect(screen.getByTestId('report')).toHaveTextContent(/^1:/)
    expect(await db.assumptions.get('orphan-1')).toBeTruthy()
  })
})
