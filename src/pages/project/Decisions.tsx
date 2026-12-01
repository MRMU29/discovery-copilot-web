import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/common/states'
import { confirmAction } from '@/lib/confirm'
import { useT } from '@/lib/i18n'
import { ASSUMPTION_TYPES, type Decision } from '@/schemas/entities'
import { ASSUMPTION_TYPE_META } from '@/lib/assumption-meta'
import { filterDecisions, hasActiveFilter, parseDecisionFilter } from '@/lib/decision-filter'
import { listAssumptionsByProject } from '@/services/assumptions'
import { listDecisionsByProject, supersedeDecision } from '@/services/decisions'
import { listExperimentsByProject } from '@/services/experiments'
import { NewDecisionDialog } from './decisions/NewDecisionDialog'
import { selectInlineClass } from '@/components/ui/field'

/**
 * 决策日志（v0.2.3-C）：只追加、可标注被推翻，不提供编辑/删除。
 * 排序由 service 负责（active 在前，组内按 decidedAt 倒序），页面只管展示。
 */
export default function Decisions({ projectId }: { projectId: string }) {
  const t = useT()
  const [formOpen, setFormOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()

  // 总览「下一步」的直达入口：?assumption=<id> 打开新建决策并预勾该假设。
  const presetAssumptionId = searchParams.get('assumption')
  const decisionOpen = formOpen || presetAssumptionId !== null
  function closeDecision() {
    setFormOpen(false)
    if (!presetAssumptionId) return
    const next = new URLSearchParams(searchParams)
    next.delete('assumption')
    setSearchParams(next, { replace: true })
  }

  const data = useLiveQuery(async () => {
    const [decisions, assumptions, experiments] = await Promise.all([
      listDecisionsByProject(projectId),
      listAssumptionsByProject(projectId),
      listExperimentsByProject(projectId),
    ])
    // 时间筛选要跟「现在」比：放在查询里取，渲染阶段保持纯函数。
    return { decisions, assumptions, experiments, now: Date.now() }
  }, [projectId])

  if (data === undefined) return <PageSkeleton />

  /**
   * 筛选条件存 URL 而不是组件状态：刷新、分享链接、后退都能回到同一屏。
   * 判定在 lib/decision-filter，页面只负责把参数喂进去。
   */
  const filter = parseDecisionFilter(searchParams)
  const hasFilter = hasActiveFilter(filter)
  const filtered = filterDecisions(data.decisions, data.assumptions, filter, data.now)

  function setFilter(key: string, value: string) {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearchParams(next, { replace: true })
  }

  async function handleSupersede(decision: Decision): Promise<void> {
    if (!(await confirmAction({ title: t('confirm.confirmTitle'), body: t('decisions.supersedeConfirm') }))) return
    setError(null)
    try {
      await supersedeDecision(decision.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-subhead text-ink">{t('decisions.title')}</h2>
          <p className="mt-1 max-w-xl text-body-sm text-ink-muted">{t('decisions.desc')}</p>
        </div>
        <Button onClick={() => setFormOpen(true)}>{t('decisions.add')}</Button>
      </header>

      {error && <ErrorState message={error} />}

      {data.decisions.length === 0 ? (
        <EmptyState title={t('decisions.emptyTitle')} description={t('decisions.emptyDesc')} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {/* 三个都只写「全部」时分不清是哪一维，所以每枚前面挂一个维度的名字。 */}
            <label className="flex items-center gap-1.5 text-caption text-ink-faint">
              {t('decisions.filterStatus')}
              <select
                value={filter.status}
                onChange={(e) => setFilter('dstatus', e.target.value)}
                className={selectInlineClass}
              >
                <option value="">{t('decisions.filterAll')}</option>
                <option value="active">{t('decisions.statusActive')}</option>
                <option value="superseded">{t('decisions.statusSuperseded')}</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-caption text-ink-faint">
              {t('decisions.filterType')}
              <select
                value={filter.type}
                onChange={(e) => setFilter('dtype', e.target.value)}
                className={selectInlineClass}
              >
                <option value="">{t('decisions.filterAll')}</option>
                {ASSUMPTION_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(ASSUMPTION_TYPE_META[type].labelKey)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-caption text-ink-faint">
              {t('decisions.filterWindow')}
              <select
                value={filter.windowDays ? String(filter.windowDays) : ''}
                onChange={(e) => setFilter('dwindow', e.target.value)}
                className={selectInlineClass}
              >
                <option value="">{t('decisions.filterAll')}</option>
                <option value="30">{t('decisions.window30')}</option>
                <option value="90">{t('decisions.window90')}</option>
              </select>
            </label>
            <span className="text-caption text-ink-faint">
              {t('decisions.filterSummary', { shown: filtered.length, total: data.decisions.length })}
            </span>
            {hasFilter && (
              <button
                type="button"
                onClick={() => setSearchParams(new URLSearchParams(), { replace: true })}
                className="min-h-9 rounded-btn px-2 text-caption text-accent-ink hover:text-accent-ink-hover"
              >
                {t('decisions.filterClear')}
              </button>
            )}
          </div>

          {filtered.length === 0 ? (
            <p className="text-body-sm text-ink-faint">{t('decisions.filterEmpty')}</p>
          ) : (
            <ul className="space-y-3">
              {filtered.map((decision) => {
                const superseded = decision.status === 'superseded'
                const links: string[] = []
                if (decision.linkedAssumptionIds.length > 0 || decision.linkedExperimentIds.length > 0) {
                  links.push(
                    t('decisions.linkedCount', {
                      assumptions: decision.linkedAssumptionIds.length,
                      experiments: decision.linkedExperimentIds.length,
                    }),
                  )
                }
                return (
                  <li
                    key={decision.id}
                    className={`rounded-lg border border-hairline bg-surface-1 p-4 shadow-card ${
                      superseded ? 'opacity-70' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p
                        className={`min-w-0 flex-1 text-card-title ${
                          superseded ? 'text-ink-muted line-through' : 'text-ink'
                        }`}
                      >
                        {decision.statement}
                      </p>
                      {!superseded && (
                        <Button variant="ghost" onClick={() => void handleSupersede(decision)}>
                          {t('decisions.supersede')}
                        </Button>
                      )}
                    </div>

                    {decision.rationale && (
                      <p className="mt-2 text-body-sm text-ink-muted">{decision.rationale}</p>
                    )}

                    <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-caption text-ink-faint">
                      <span>{t('decisions.decidedOn', { date: decision.decidedAt.slice(0, 10) })}</span>
                      {links.map((label) => (
                        <span key={label}>{label}</span>
                      ))}
                      {superseded && decision.supersededAt && (
                        <span>{t('decisions.supersededAt', { date: decision.supersededAt.slice(0, 10) })}</span>
                      )}
                    </p>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}

      {decisionOpen && (
        <NewDecisionDialog
          open
          projectId={projectId}
          assumptions={data.assumptions}
          experiments={data.experiments}
          initialAssumptionIds={presetAssumptionId ? [presetAssumptionId] : []}
          onClose={closeDecision}
        />
      )}
    </div>
  )
}
