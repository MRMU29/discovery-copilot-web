import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { LiquidButton } from '@/components/ui/LiquidButton'
import { Dialog } from '@/components/ui/Dialog'
import { EmptyState, PageSkeleton } from '@/components/common/states'
import { useT } from '@/lib/i18n'
import { ASSUMPTION_TYPE_META } from '@/lib/assumption-meta'
import { getProject } from '@/services/projects'
import { listAssumptionsByProject } from '@/services/assumptions'
import { listExperimentsByProject } from '@/services/experiments'
import { AIIdentifyDialog } from './assumptions/AIIdentifyDialog'
import { AssumptionCard } from './assumptions/AssumptionCard'
import { AssumptionForm } from './assumptions/AssumptionForm'
import { BatchAssumptionDialog } from './assumptions/BatchAssumptionDialog'
import { MatrixTable, PriorityMatrix } from './assumptions/PriorityMatrix'

type View = 'matrix' | 'table'

type OutcomeSummary = { supported: number; refuted: number; inconclusive: number }

export default function Assumptions({ projectId }: { projectId: string }) {
  const t = useT()
  const assumptions = useLiveQuery(() => listAssumptionsByProject(projectId), [projectId])
  const experiments = useLiveQuery(() => listExperimentsByProject(projectId), [projectId])
  const project = useLiveQuery(async () => {
    try {
      const p = await getProject(projectId)
      return p ? { name: p.name, description: p.description } : null
    } catch {
      return null
    }
  }, [projectId])
  const [searchParams, setSearchParams] = useSearchParams()
  const [formOpenState, setFormOpenState] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [batchOpen, setBatchOpen] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  // 命令面板跨项目搜索跳进来时带 ?focus=<id>：初始高亮直接由参数派生。
  const [highlightId, setHighlightId] = useState<string | null>(() => searchParams.get('focus'))
  const [notice, setNotice] = useState<string | null>(null)

  const view: View = searchParams.get('view') === 'table' ? 'table' : 'matrix'
  const setView = (next: View) =>
    setSearchParams(next === 'table' ? { view: 'table' } : {}, { replace: true })

  // 只滚一次，不改状态：高亮已经由 highlightId 的初值给出。
  // 依赖 assumptions：列表异步加载，首次渲染时卡片还不存在，等数据到了再滚。
  const focusId = searchParams.get('focus')
  const scrolledToFocus = useRef(false)
  useEffect(() => {
    if (!focusId || scrolledToFocus.current) return
    const el = document.getElementById(`assumption-${focusId}`)
    if (!el) return
    el.scrollIntoView({ block: 'center' })
    scrolledToFocus.current = true
    // 两个查询都到位后卡片才会渲染，所以两个都要在依赖里：
    // 只盯 assumptions 时，experiments 后到时 effect 不会再跑。
  }, [focusId, assumptions, experiments])

  // Cross-page entry from the command palette: /assumptions?new=assumption.
  // Derived instead of an effect so closing the form does not fight the URL.
  const wantsNew = searchParams.get('new') === 'assumption'
  const formOpen = formOpenState || wantsNew

  function closeForm() {
    setFormOpenState(false)
    if (!searchParams.has('new')) return
    const next = new URLSearchParams(searchParams)
    next.delete('new')
    setSearchParams(next, { replace: true })
  }

  if (assumptions === undefined || experiments === undefined) return <PageSkeleton />

  // Derived, never stored: how many experiments support/refute each assumption.
  const outcomeSummary = new Map<string, OutcomeSummary>()
  for (const experiment of experiments) {
    if (!experiment.assumptionId || !experiment.outcome) continue
    const current = outcomeSummary.get(experiment.assumptionId) ?? {
      supported: 0,
      refuted: 0,
      inconclusive: 0,
    }
    current[experiment.outcome] += 1
    outcomeSummary.set(experiment.assumptionId, current)
  }

  const notArchived = assumptions.filter((a) => a.status !== 'archived')
  // 「假设墓地」：被证伪的假设不删，换成一张排除清单——杀掉猜测是进展，不是损失。
  // 列表与表格里不再重复出现（矩阵保留红点，那是「你排除过什么」的可视化），
  // 否则同一条假设会在同一屏出现两次。
  const invalidated = assumptions.filter((a) => a.status === 'invalidated')
  const live = (rows: typeof assumptions) => rows.filter((a) => a.status !== 'invalidated')
  const visible = showArchived ? live(assumptions) : live(notArchived)

  function handleSelectPoint(id: string) {
    setHighlightId(id)
    document.getElementById(`assumption-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    window.setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 2000)
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-subhead text-ink">{t('assumptions.title')}</h2>
          <p className="mt-1 text-body-sm text-ink-muted">
            {t('assumptions.desc', { count: assumptions.length })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setAiOpen(true)}>{t('assumptions.aiCta')}</Button>
          <Button variant="secondary" onClick={() => setBatchOpen(true)}>
            {t('assumptions.batch.cta')}
          </Button>
          <Button variant="secondary" onClick={() => setFormOpenState(true)}>
            {t('assumptions.add')}
          </Button>
        </div>
      </header>

      {notice && (
        <div role="status" className="rounded-lg border border-success/40 bg-surface-1 px-4 py-3 text-body-sm text-ink">
          {notice}
        </div>
      )}

      {assumptions.length === 0 ? (
        <EmptyState
          title={t('assumptions.emptyTitle')}
          description={t('assumptions.emptyDesc')}
          action={<LiquidButton onClick={() => setAiOpen(true)}>{t('assumptions.emptyCta')}</LiquidButton>}
        />
      ) : (
        <>
          <section aria-label="Priority Matrix" className="rounded-lg border border-hairline bg-surface-1 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-subhead text-ink">{t('assumptions.matrixHeading')}</h2>
              <div className="flex rounded-btn border border-hairline-strong p-0.5" role="group" aria-label={t('assumptions.viewToggle')}>
                <button
                  type="button"
                  aria-pressed={view === 'matrix'}
                  onClick={() => setView('matrix')}
                  className={`min-h-9 rounded-btn px-3 text-caption transition-[color,background-color,transform] active:scale-[0.97] ${
                    view === 'matrix' ? 'bg-accent text-white' : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {t('assumptions.viewMatrix')}
                </button>
                <button
                  type="button"
                  aria-pressed={view === 'table'}
                  onClick={() => setView('table')}
                  className={`min-h-9 rounded-btn px-3 text-caption transition-[color,background-color,transform] active:scale-[0.97] ${
                    view === 'table' ? 'bg-accent text-white' : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {t('assumptions.viewTable')}
                </button>
              </div>
            </div>
            {view === 'matrix' ? (
              <PriorityMatrix items={notArchived} onSelectPoint={handleSelectPoint} />
            ) : (
              <MatrixTable items={visible} />
            )}
          </section>

          <section aria-label={t('assumptions.listAria')} className="space-y-3">
            <label className="flex items-center gap-2 text-caption text-ink-muted">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="size-4 accent-accent"
              />
              {t('assumptions.showArchived')}
            </label>
            {visible.length === 0 ? (
              <p className="text-body-sm text-ink-faint">{t('assumptions.noneVisible')}</p>
            ) : (
              visible.map((a) => (
                <AssumptionCard
                  key={a.id}
                  assumption={a}
                  highlighted={highlightId === a.id}
                  experimentSummary={outcomeSummary.get(a.id)}
                />
              ))
            )}
          </section>

          {invalidated.length > 0 && (
            <details className="rounded-lg border border-hairline bg-surface-1 px-4 py-3">
              <summary className="min-h-11 cursor-pointer text-eyebrow text-ink-muted">
                {t('graveyard.heading', { count: invalidated.length })}
              </summary>
              <p className="mt-1 text-caption text-ink-faint">{t('graveyard.note')}</p>
              <ul className="mt-3 space-y-2">
                {invalidated.map((a) => {
                  const refuted = outcomeSummary.get(a.id)?.refuted ?? 0
                  return (
                    <li key={a.id} className="rounded-lg bg-surface-2/60 px-3 py-2">
                      <p className="text-body-sm text-ink-muted line-through">{a.statement}</p>
                      <p className="mt-1 flex flex-wrap gap-x-3 text-caption text-ink-faint">
                        <span>{t(ASSUMPTION_TYPE_META[a.type].labelKey)}</span>
                        {refuted > 0 && <span>{t('graveyard.refutedBy', { count: refuted })}</span>}
                        <span>{t('dashboard.updatedAt', { date: a.updatedAt.slice(0, 10) })}</span>
                      </p>
                    </li>
                  )
                })}
              </ul>
            </details>
          )}
        </>
      )}

      <Dialog open={formOpen} title={t('assumptions.formTitle')} onClose={closeForm}>
        <AssumptionForm
          projectId={projectId}
          onDone={closeForm}
          onCancel={closeForm}
        />
      </Dialog>

      <BatchAssumptionDialog
        open={batchOpen}
        projectId={projectId}
        existingCount={assumptions.length}
        onClose={() => setBatchOpen(false)}
        onDone={(created) => {
          setBatchOpen(false)
          setNotice(t('assumptions.batch.done', { count: created }))
        }}
      />

      {aiOpen && (
        <AIIdentifyDialog
          projectId={projectId}
          projectName={project?.name}
          projectDescription={project?.description}
          onClose={() => setAiOpen(false)}
          onApplied={(created, skipped) =>
            setNotice(
              t('assumptions.appliedNotice', {
                created,
                skipped: skipped > 0 ? t('assumptions.appliedSkipped', { skipped }) : '',
              }),
            )
          }
        />
      )}
    </div>
  )
}
