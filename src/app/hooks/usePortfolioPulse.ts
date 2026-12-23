import { useLiveQuery } from 'dexie-react-hooks'
import { buildPortfolioPulse, type PortfolioPulse } from '@/lib/portfolio-pulse'
import { listAllAssumptions } from '@/services/assumptions'
import { listAllExperiments } from '@/services/experiments'
import { listActiveProjects } from '@/services/projects'

/** Cross-project discovery pulse for Dashboard; `undefined` while loading. */
export function usePortfolioPulse(): PortfolioPulse | undefined {
  return useLiveQuery(async () => {
    const [projects, assumptions, experiments] = await Promise.all([
      listActiveProjects(),
      listAllAssumptions(),
      listAllExperiments(),
    ])
    return buildPortfolioPulse({ projects, assumptions, experiments, nowMs: Date.now() })
  }, [])
}
