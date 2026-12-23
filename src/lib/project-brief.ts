import { translate } from '@/lib/i18n'

export interface ProjectBriefInput {
  project: { id: string; name: string; description?: string }
  today: string
  openAssumptions: number
  testingAssumptions: number
  runningExperiments: number
  activeDecisions: number
}

/**
 * Plain-text project brief for the command palette's copy action. All
 * human-readable wording comes from i18n (current locale); the date is an ISO
 * `YYYY-MM-DD` token and the project id is kept as-is.
 */
export function buildProjectBrief(input: ProjectBriefInput): string {
  const { project, today, openAssumptions, testingAssumptions, runningExperiments, activeDecisions } = input
  const description = project.description?.trim() || translate('palette.briefFallbackDescription')
  const summary = translate('palette.briefSummary', {
    open: openAssumptions,
    testing: testingAssumptions,
    running: runningExperiments,
    decisions: activeDecisions,
  })
  return [project.name, description, summary, `${today} · ${project.id}`].join('\n')
}
