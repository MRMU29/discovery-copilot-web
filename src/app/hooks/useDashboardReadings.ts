import { useEffect, useRef } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { RETENTION_MS } from '@/lib/limits'
import { summarizePending, type PendingSummary } from '@/lib/next-actions'
import { buildPortfolioPulse, type PortfolioPulse } from '@/lib/portfolio-pulse'
import type { Assumption, Decision, Experiment, Project, Settings } from '@/schemas/entities'
import { listAllAssumptions } from '@/services/assumptions'
import { listAllDecisions } from '@/services/decisions'
import { listAllExperiments } from '@/services/experiments'
import { listAllProjects } from '@/services/projects'
import { getSettings } from '@/services/settings'

const DAY_MS = 24 * 60 * 60 * 1000

/** Nudge when the only copy has not been exported for this long. */
export const BACKUP_REMINDER_DAYS = 30

export type DeletedProjectReading = Project & { daysLeft: number }

interface DashboardCore {
  active: Project[]
  archived: Project[]
  deleted: DeletedProjectReading[]
  backupAgeDays: number | null
  backupReminder: boolean
}

export interface DashboardReadings extends DashboardCore {
  pending: PendingSummary | undefined
  pulse: PortfolioPulse | undefined
}

function deriveCore(projects: Project[], settings: Settings, now: number): DashboardCore {
  const active: Project[] = []
  const archived: Project[] = []
  const deleted: DeletedProjectReading[] = []
  for (const project of projects) {
    if (project.deletedAt != null) {
      deleted.push({
        ...project,
        daysLeft: Math.max(0, Math.ceil((Date.parse(project.deletedAt) + RETENTION_MS - now) / DAY_MS)),
      })
    } else if (project.status === 'archived') {
      archived.push(project)
    } else {
      active.push(project)
    }
  }
  // Age is derived here (not in render) so the reminder stays pure.
  const backupAgeDays = settings.lastBackupAt
    ? Math.floor((now - Date.parse(settings.lastBackupAt)) / DAY_MS)
    : null
  const hasLiveProjects = active.length + archived.length > 0
  return {
    active,
    archived,
    deleted,
    backupAgeDays,
    backupReminder:
      hasLiveProjects && (backupAgeDays === null || backupAgeDays >= BACKUP_REMINDER_DAYS),
  }
}

function deriveActivity(
  active: Project[],
  archived: Project[],
  assumptions: Assumption[],
  experiments: Experiment[],
  decisions: Decision[],
  nowMs: number,
): Pick<DashboardReadings, 'pending' | 'pulse'> {
  return {
    pending: summarizePending(
      active.map((project) => ({ id: project.id, name: project.name })),
      assumptions,
      experiments,
      decisions,
    ),
    // Same pure helper as plugin-metrics `dashboard.summary`, with the same
    // non-deleted project set (archived included).
    pulse: buildPortfolioPulse({
      projects: [...active, ...archived],
      assumptions,
      experiments,
      nowMs,
    }),
  }
}

/**
 * Dashboard home aggregate. Reads every table once across the sanctioned hooks
 * seam, derives the core project/backup readings first (so the page skeleton
 * releases as before), then derives pending + pulse progressively.
 */
export function useDashboardReadings(): DashboardReadings | undefined {
  const core = useLiveQuery(async () => {
    const [projects, settings] = await Promise.all([listAllProjects(), getSettings()])
    const now = Date.now() // impure call kept out of render (react-hooks/purity)
    return deriveCore(projects, settings, now)
  }, [])

  const coreRef = useRef<DashboardCore | undefined>(core)
  useEffect(() => {
    coreRef.current = core
  }, [core])

  // Only project id/name/status affect pending/pulse; settings or deleted-row
  // changes must not re-read the three activity tables.
  const activityKey = core
    ? JSON.stringify(
        [...core.active, ...core.archived].map((project) => [
          project.id,
          project.name,
          project.status,
        ]),
      )
    : 'loading'

  const activity = useLiveQuery(async () => {
    const current = coreRef.current
    if (!current) return undefined
    const [assumptions, experiments, decisions] = await Promise.all([
      listAllAssumptions(),
      listAllExperiments(),
      listAllDecisions(),
    ])
    return deriveActivity(
      current.active,
      current.archived,
      assumptions,
      experiments,
      decisions,
      Date.now(),
    )
  }, [activityKey])

  if (!core) return undefined
  return { ...core, pending: activity?.pending, pulse: activity?.pulse }
}
