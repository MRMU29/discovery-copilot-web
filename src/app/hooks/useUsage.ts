import { useLiveQuery } from 'dexie-react-hooks'
import { getMonthUsage, listUsageSince, usageSinceIso } from '@/services/ai-usage'

/** Usage rows for the current view window (30 days back or UTC month start). */
export function useUsageRows() {
  return useLiveQuery(() => listUsageSince(usageSinceIso()), [])
}

/** Current-UTC-month usage for the budget progress readout. */
export function useMonthUsage() {
  return useLiveQuery(() => getMonthUsage(), [])
}
