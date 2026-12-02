import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { reportsRepo } from '@/db/repositories'
import { EmptyState, PageSkeleton } from '@/components/common/states'
import { NextActions } from '@/components/project/NextActions'
import { projectPath } from '@/app/nav'
import { buildNextActions } from '@/lib/next-actions'
import { staleDays } from '@/lib/staleness'
import { useT } from '@/lib/i18n'
import { listAssumptionsByProject } from '@/services/assumptions'
import { listDecisionsByProject } from '@/services/decisions'
import { listExperimentsByProject } from '@/services/experiments'
import { listOstNodesByProject } from '@/services/ost'
import { discoveryHealth } from '@/lib/discovery-health'

export default function Overview({ projectId }: { projectId: string }) {
  const t = useT()
  const data = useLiveQuery(async () => {
    const [assumptions, experiments, decisions, nodes, reports] = await Promise.all([
      listAssumptionsByProject(projectId),
      listExperimentsByProject(projectId),
      listDecisionsByProject(projectId),
      // 健康度要看机会下的方案数，所以取节点本身而不是 count。
      listOstNodesByProject(projectId),
      reportsRepo.countByProject(projectId),
    ])
    const now = new Date()
    const staleExperimentCount = experiments.filter((e) => staleDays(e, now) !== null).length
    const health = discoveryHealth({ assumptions, experiments, nodes, decisions })
    return { assumptions, experiments, decisions, nodes, ost: nodes.length, reports, staleExperimentCount, health }
  }, [projectId])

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
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="health-heading" className="text-eyebrow text-ink-muted">
            {t('overview.health.title')}
          </h2>
          <p className="text-caption text-ink-faint">{t('overview.health.note')}</p>
        </div>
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
    </div>
  )
}
