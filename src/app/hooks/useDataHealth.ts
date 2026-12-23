import { useState } from 'react'
import { confirmAction } from '@/components/ui/confirm'
import { useT } from '@/lib/i18n'
import { issueKey, repairHealthIssue, scanDataHealth, type HealthIssue, type HealthReport } from '@/services/health'

/**
 * Local data self-check state machine (scan / repair), lifted out of the
 * DataBackup page. Not a live query: health checks only run on user action.
 */
export function useDataHealth() {
  const t = useT()
  const [report, setReport] = useState<HealthReport | null>(null)
  const [scanning, setScanning] = useState(false)
  const [repairingKey, setRepairingKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function scan() {
    setScanning(true)
    setError(null)
    setNotice(null)
    try {
      setReport(await scanDataHealth())
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setScanning(false)
    }
  }

  async function repair(issue: HealthIssue) {
    if (!(await confirmAction({ title: t('confirm.confirmTitle'), body: t('settings.dataBackup.healthRepairConfirm') }))) return
    const key = issueKey(issue)
    setRepairingKey(key)
    setError(null)
    setNotice(null)
    try {
      await repairHealthIssue(issue)
      // Re-scan so the list reflects reality instead of a locally patched copy.
      setReport(await scanDataHealth())
      setNotice(t('settings.dataBackup.healthRepaired'))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setRepairingKey(null)
    }
  }

  return { report, scanning, repairingKey, error, notice, scan, repair }
}
