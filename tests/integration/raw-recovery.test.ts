import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, resetDb } from '@/db/db'
import {
  buildRawRecoveryDump,
  downloadRawRecoveryDump,
  rawRecoveryFileName,
} from '@/services/backup/raw-recovery'

const downloadFileMock = vi.hoisted(() => vi.fn())

vi.mock('@/lib/download', () => ({ downloadFile: downloadFileMock }))

beforeEach(async () => {
  await resetDb()
  downloadFileMock.mockClear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('raw recovery dump (M6 escape hatch)', () => {
  it('bypasses schema validation and includes a corrupt row without throwing', async () => {
    const badRow = {
      id: 'bad-assumption',
      projectId: 'p-bad',
      type: 'value',
      statement: '',
      impact: 9,
      risk: 3,
      status: 'open',
      createdAt: '2027-01-02T00:00:00.000Z',
      updatedAt: '2027-01-02T00:00:00.000Z',
    }
    await db.assumptions.put(badRow as never)

    const dump = await buildRawRecoveryDump()
    expect(dump.format).toBe('discovery-copilot-raw-recovery')
    expect(dump.formatVersion).toBe(1)
    expect(dump.exportedAt).toBeTruthy()
    expect(dump.tables.assumptions).toEqual([badRow])
    expect(dump.tables.decisions).toEqual([])
    expect(dump.errors).toEqual({})
  })

  it('records a single-table read failure and still returns the other tables', async () => {
    await db.decisions.put({ id: 'd1', projectId: 'p1', statement: 'ok' } as never)
    const assumptionsTable = db.tables.find((table) => table.name === 'assumptions')!
    const spy = vi.spyOn(assumptionsTable, 'toArray').mockRejectedValueOnce(new Error('read boom'))

    const dump = await buildRawRecoveryDump()
    expect(dump.errors).toEqual({ assumptions: 'read boom' })
    expect(dump.tables.assumptions).toEqual([])
    expect(dump.tables.decisions).toHaveLength(1)
    spy.mockRestore()
  })

  it('builds a date-stamped filename and downloads UTF-8 JSON through lib/download', async () => {
    expect(rawRecoveryFileName(new Date('2027-01-02T03:04:05.000Z'))).toBe(
      'discovery-copilot-raw-recovery-20270102.json',
    )
    const dump = await downloadRawRecoveryDump()
    expect(downloadFileMock).toHaveBeenCalledTimes(1)
    const [filename, content, mime] = downloadFileMock.mock.calls[0] as [string, string, string]
    expect(filename).toBe(rawRecoveryFileName(new Date(dump.exportedAt)))
    expect(filename).toMatch(/^discovery-copilot-raw-recovery-\d{8}\.json$/)
    expect(mime).toBe('application/json')
    expect(JSON.parse(content)).toMatchObject({
      format: 'discovery-copilot-raw-recovery',
      formatVersion: 1,
      exportedAt: dump.exportedAt,
    })
  })
})
