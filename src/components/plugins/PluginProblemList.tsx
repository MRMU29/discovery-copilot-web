import { useT } from '@/lib/i18n'
import type { PluginProblem } from '@/schemas/plugin'

/** 校验问题列表：每条都同时给出机器可读的 code 与人类可读的 message。 */
export function PluginProblemList({
  problems,
  heading,
}: {
  problems: PluginProblem[]
  heading?: string
}) {
  const t = useT()
  if (problems.length === 0) {
    return <p className="text-body-sm text-ink-secondary">{t('plugins.noProblems')}</p>
  }
  return (
    <div className="space-y-2">
      <h3 className="text-eyebrow text-ink-muted">
        {heading ?? t('plugins.problemsHeading', { count: problems.length })}
      </h3>
      <ul className="space-y-2">
        {problems.map((problem, index) => (
          <li
            key={`${problem.code}-${problem.path ?? ''}-${index}`}
            className={`rounded-lg border px-3 py-2 text-caption ${
              problem.severity === 'error'
                ? 'border-danger/30 bg-surface-1'
                : 'border-hairline bg-surface-2'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`font-semibold ${problem.severity === 'error' ? 'text-danger' : 'text-ink-secondary'}`}
              >
                {problem.severity === 'error' ? t('plugins.severityError') : t('plugins.severityWarning')}
              </span>
              <code className="rounded bg-surface-3 px-1.5 py-0.5 font-mono text-caption text-ink-secondary">
                {problem.code}
              </code>
              {problem.path && <span className="text-ink-faint">{problem.path}</span>}
            </div>
            <p className="mt-1 text-ink">{problem.message}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}
