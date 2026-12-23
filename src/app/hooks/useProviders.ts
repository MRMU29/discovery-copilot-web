import { useLiveQuery } from 'dexie-react-hooks'
import { listProviders } from '@/services/ai-providers'

/** Persisted AI provider rows (oldest first); undefined while loading. */
export function useProviders() {
  return useLiveQuery(() => listProviders(), [])
}
