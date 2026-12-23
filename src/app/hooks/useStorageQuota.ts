import { useEffect, useState } from 'react'
import { storageEstimate, type QuotaReport } from '@/lib/storage-quota'

/**
 * Storage quota report — NOT a Dexie query: `navigator.storage.estimate()` is
 * async browser state, so this is a plain effect + state wrapper. `null` until
 * the estimate resolves (or when the API is unavailable).
 */
export function useStorageQuota(): QuotaReport | null {
  const [quota, setQuota] = useState<QuotaReport | null>(null)
  useEffect(() => {
    let alive = true
    storageEstimate()
      .then((q) => {
        if (alive) setQuota(q)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])
  return quota
}
