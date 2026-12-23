import { useLiveQuery } from 'dexie-react-hooks'
import { getOnboarding } from '@/services/onboarding'

/** Local onboarding flags; undefined while loading. */
export function useOnboarding() {
  return useLiveQuery(() => getOnboarding(), [])
}
