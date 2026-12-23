import { useLiveQuery } from 'dexie-react-hooks'
import { listSnapshots } from '@/services/backup/snapshot'

/** Local §7.6 snapshots, newest first; undefined while loading. */
export function useSnapshots() {
  return useLiveQuery(() => listSnapshots(), [])
}
