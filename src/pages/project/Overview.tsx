import { Link } from 'react-router-dom'
import { useProjectOverview } from '@/app/hooks/useProjectWorkspace'
import { EmptyState, PageSkeleton } from '@/components/common/states'
import { NextActions } from '@/components/project/NextActions'
import { PluginWidgets } from '@/components/plugins/PluginWidgets'
import { projectPath } from '@/lib/routes'
import { buildNextActions } from '@/lib/next-actions'
import { selectPriorityAssumptions, selectRecentDecisions } from '@/lib/overview-focus'
import { STATUS_META } from '@/lib/assumption-meta'
import { useT } from '@/lib/i18n'

export default function Overview({ projectId }: { projectId: string }) {
  const t = useT()
  const data = useProjectOverview(projectId)

  if (data === undefined) return <PageSkeleton />

  const stats = [
    {
      label: t('overview.stat.assumptions'),
      value: data.assumptions.length,
      href: projectPath(projectId, 'assumptions'),
    },
    {
      label: t('overview.stat.experiments'),
      value: data.experiments.length,
      href: projectPath(projectId, 'experiments'),
    },
    { label: t('overview.stat.ost'), value: data.ost, href: projectPath(projectId, 'ost') },
    { label: t('overview.stat.reports'), value: data.reports, href: projectPath(projectId, 'report') },
  ]

  const actions = buildNextActions(data)
  const priorityAssumptions = selectPriorityAssumptions(data.assumptions)
  const recentDecisions = selectRecentDecisions(data.decisions)

  const primaryCta = (href: string, label: string) => (
    <Link
      to={href}
      className="inline-flex min-h-11 max-w-full items-center justify-center break-words rounded-btn bg-accent px-4 py-2.5 text-center text-button text-white shadow-xs hover:bg-accent-hover"
    >
      {label}
    </Link>
  )

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((s) => (
          <Link
            key={s.label}
            to={s.href}
            className="rounded-lg border border-hairline bg-surface-1 p-4 shadow-card transition-all hover:-translate-y-0.5 hover:border-hairline-strong hover:shadow-pop sm:p-5"
          >
            <p className="text-eyebrow text-ink-muted">{s.label}</p>
            <p className="mt-2 text-headline tabular-nums text-ink sm:text-display-md">{s.value}</p>
          </Link>
        ))}
      </div>

      <section aria-labelledby="health-heading" className="rounded-lg border border-hairline bg-surface-1 p-4 shadow-card sm:p-5">
        <h2 id="health-heading" className="text-eyebrow text-ink-muted">
          {t('overview.health.title')}
        </h2>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
          {[
            {
              key: 'assumptions',
              label: t('overview.health.assumptions'),
              value: data.health.assumptionsWithEvidence,
              total: data.health.assumptionsTotal,
            },
            {
              key: 'thresholds',
              label: t('overview.health.thresholds'),
              value: data.health.experimentsWithThreshold,
              total: data.health.experimentsTotal,
            },
            {
              key: 'contested',
              label: t('overview.health.contested'),
              value: data.health.contestedOpportunities,
              total: data.health.opportunitiesTotal,
            },
            {
              key: 'decisions',
              label: t('overview.health.decisions'),
              value: data.health.decisionsWithEvidence,
              total: data.health.decisionsTotal,
            },
          ].map((item) => (
            <div key={item.key} className="min-w-0">
              <dt className="text-caption text-ink-muted">{item.label}</dt>
              <dd className="mt-0.5 text-subhead tabular-nums text-ink">
                {item.value}
                <span className="text-caption text-ink-faint"> / {item.total}</span>
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {/*
        三个状态，顺序有含义：还没有假设 → 先录入；有假设 → 给出按优先分排序的动作；
        全部有结论 → 收尾（报告 / 继续验证）。原来的「假设→实验→OST」线性判断
        只看数量，实验全做完也不会变，所以换成按条目的真实状态推荐。
      */}
      {data.assumptions.length === 0 ? (
        <EmptyState
          title={t('overview.start.title')}
          description={t('overview.start.desc')}
          action={primaryCta(projectPath(projectId, 'assumptions'), t('overview.start.cta'))}
        />
      ) : actions.length === 0 ? (
        <EmptyState
          title={t('overview.done.title')}
          description={t('next.empty')}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {primaryCta(projectPath(projectId, 'report'), t('overview.done.ctaReport'))}
              <Link
                to={projectPath(projectId, 'experiments')}
                className="inline-flex min-h-11 max-w-full items-center justify-center break-words rounded-btn border border-hairline bg-surface-1 px-4 py-2.5 text-center text-button text-ink shadow-xs hover:border-hairline-strong hover:bg-surface-2"
              >
                {t('overview.done.ctaExperiments')}
              </Link>
            </div>
          }
        />
      ) : (
        <NextActions projectId={projectId} actions={actions} />
      )}

      {priorityAssumptions.length > 0 && (
        <section
          aria-labelledby="priority-heading"
          className="rounded-lg border border-hairline bg-surface-1 p-4 shadow-card sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="priority-heading" className="text-subhead text-ink">
              {t('overview.priority.title')}
            </h2>
            <Link
              to={projectPath(projectId, 'assumptions')}
              className="inline-flex min-h-11 items-center rounded-btn px-2 text-caption text-accent-ink hover:bg-surface-2"
            >
              {t('overview.priority.viewAll')}
            </Link>
          </div>
          <ul className="mt-2 divide-y divide-hairline">
            {priorityAssumptions.map((assumption) => {
              const statusMeta = STATUS_META[assumption.status]
              return (
                <li key={assumption.id}>
                  <Link
                    to={`${projectPath(projectId, 'assumptions')}?focus=${assumption.id}`}
                    className="flex min-h-11 items-center gap-3 py-2 transition-colors hover:bg-surface-2/60"
                  >
                    <span className="line-clamp-2 min-w-0 flex-1 text-body-sm text-ink">
                      {assumption.statement}
                    </span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-caption ${statusMeta.badgeClass}`}>
                      {t(statusMeta.labelKey)}
                    </span>
                    <span className="shrink-0 text-caption tabular-nums text-ink-muted">
                      {t('assumption.priorityScore')} {assumption.priorityScore.toFixed(2)}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {recentDecisions.length > 0 && (
        <section
          aria-labelledby="recent-decisions-heading"
          className="rounded-lg border border-hairline bg-surface-1 p-4 shadow-card sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="recent-decisions-heading" className="text-subhead text-ink">
              {t('overview.decisions.title')}
            </h2>
            <Link
              to={projectPath(projectId, 'decisions')}
              className="inline-flex min-h-11 items-center rounded-btn px-2 text-caption text-accent-ink hover:bg-surface-2"
            >
              {t('overview.decisions.viewAll')}
            </Link>
          </div>
          <ul className="mt-2 divide-y divide-hairline">
            {recentDecisions.map((decision) => (
              <li key={decision.id}>
                <Link
                  to={projectPath(projectId, 'decisions')}
                  className="flex min-h-11 items-center gap-3 py-2 transition-colors hover:bg-surface-2/60"
                >
                  <span className="line-clamp-2 min-w-0 flex-1 text-body-sm text-ink">
                    {decision.statement}
                  </span>
                  <span className="shrink-0 text-caption tabular-nums text-ink-muted">
                    {decision.decidedAt.slice(0, 10)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.staleExperimentCount > 0 && (
        <section className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-surface-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-body-sm text-ink-secondary">
            {t('overview.staleExperiments', { count: data.staleExperimentCount })}
          </p>
          <Link
            to={projectPath(projectId, 'experiments')}
            className="min-h-11 shrink-0 rounded-btn border border-hairline px-3 py-2 text-center text-caption text-ink hover:border-hairline-strong"
          >
            {t('overview.done.ctaExperiments')}
          </Link>
        </section>
      )}

      <PluginWidgets slot="project.overview" projectId={projectId} />
    </div>
  )
}
