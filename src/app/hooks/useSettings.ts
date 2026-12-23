import { useLiveQuery } from 'dexie-react-hooks'
import { getSettings } from '@/services/settings'

/** App settings row (theme/language/budget pointers); undefined while loading. */
export function useSettings() {
  return useLiveQuery(() => getSettings(), [])
}
