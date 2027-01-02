import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useProject } from '@/app/hooks/useProjects'
import { useAssumptions, useExperiments } from '@/app/hooks/useProjectWorkspace'
import { Button } from '@/components/ui/Button'
import { LiquidButton } from '@/components/ui/LiquidButton'
import { Dialog } from '@/components/ui/Dialog'
import { EmptyState, PageSkeleton } from '@/components/common/states'
import { useT } from '@/lib/i18n'
import { ASSUMPTION_TYPES } from '@/schemas/entities'
import {
  EMPTY_FILTER,
  filterAssumptions,
  isFilterActive,
  shouldExpandGraveyard,
  type AssumptionFilter,
  type StatusFilter,
} from '@/lib/assumption-filter'
import { ASSUMPTION_TYPE_META } from '@/lib/assumption-meta'
import { ALL_GRAVEYARD_TYPES, filterGraveyard, type GraveyardTypeFilter } from '@/lib/graveyard'
import { EVIDENCE_STRENGTH_META, EVIDENCE_TYPE_META } from './experiments/experiment-meta'
import { strongestEvidenceByAssumption } from '@/lib/evidence-signal'
import { updateAssumption } from '@/services/assumptions'
import { AIIdentifyDialog } from './assumptions/AIIdentifyDialog'
import { AssumptionCard } from './assumptions/AssumptionCard'
import { AssumptionForm } from './assumptions/AssumptionForm'
import { BatchAssumptionDialog } from './assumptions/BatchAssumptionDialog'
import { MatrixTable, PriorityMatrix } from './assumptions/PriorityMatrix'

type View = 'matrix' | 'table'

type OutcomeSummary = { supported: number; refuted: number; inconclusive: number }

export default function Assumptions({ projectId }: { projectId: string }) {
  const t = useT()
  const assumptions = useAssumptions(projectId)
  const experiments = useExperiments(projectId)
  const project = useProject(projectId)
  const [searchParams, setSearchParams] = useSearchParams()
  const [formOpenState, setFormOpenState] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [batchOpen, setBatchOpen] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  // 命令面板跨项目搜索跳进来时带 ?focus=<id>：初始高亮直接由参数派生。
  const [highlightId, setHighlightId] = useState<string | null>(() => searchParams.get('focus'))
  const [notice, setNotice] = useState<string | null>(null)
  const graveyardRef = useRef<HTMLDetailsElement>(null)
  const [graveJump, setGraveJump] = useState(0)
  const [filter, setFilter] = useState<AssumptionFilter>(EMPTY_FILTER)
  // 墓地自己的类型筛选：与上方 live 列表的筛选互相独立，不改 filter。
  const [graveType, setGraveType] = useState<GraveyardTypeFilter>(ALL_GRAVEYARD_TYPES)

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

  // 标为「已证伪」后那条会立刻从列表消失，而墓地在页面底部、默认还是闭合的——
  // 不提示的话第一反应是「我误删了」。这里展开它并滚过去。用计数器触发，
  // 首次进入页面不会自己滚（那时 graveJump 还是 0）。
  useEffect(() => {
    if (graveJump === 0 || !assumptions) return
    const el = graveyardRef.current
    if (!el) return
    el.open = true
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [graveJump, assumptions])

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

  // 按「已排除」筛选时自动展开墓地：否则列表空了、墓地还收着，
  // 看起来像「没有结果」——其实结果就在下面那行折叠标题里。
  // 必须在 early return 之前调用：Hook 顺序不能随数据是否就绪而变化。
  const invalidatedCount = assumptions?.filter((a) => a.status === 'invalidated').length ?? 0
  const expandGrave = shouldExpandGraveyard(filter, invalidatedCount)
  useEffect(() => {
    if (expandGrave && graveyardRef.current) graveyardRef.current.open = true
  }, [expandGrave])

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

  const strongestEvidence = strongestEvidenceByAssumption(experiments)
  const notArchived = assumptions.filter((a) => a.status !== 'archived')
  // 「假设墓地」：被证伪的假设不删，换成一张排除清单——杀掉猜测是进展，不是损失。
  // 列表与表格里不再重复出现（矩阵保留红点，那是「你排除过什么」的可视化），
  // 否则同一条假设会在同一屏出现两次。
  const invalidated = assumptions.filter((a) => a.status === 'invalidated')
  const graveItems = filterGraveyard(invalidated, graveType)
  const live = (rows: typeof assumptions) => rows.filter((a) => a.status !== 'invalidated')
  // 筛选在「不含已证伪」的基线上做：证伪的条目属于墓地，不属于列表。
  const filtered = filterAssumptions(live(notArchived), filter)
  const visible = showArchived ? filtered : filtered.filter((a) => a.status !== 'archived')
  const filterActive = isFilterActive(filter)

  /** 误触恢复：改回「待验证」，并回到列表里高亮那一条。 */
  async function handleRestore(id: string) {
    try {
      await updateAssumption(id, { status: 'open' }, { changedBy: 'user' })
      setHighlightId(id)
      window.setTimeout(() => {
        document.getElementById(`assumption-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }, 80)
      window.setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 2400)
    } catch {
      // 恢复失败不改变界面：条目仍在墓地，用户可以再试一次。
    }
  }

  function handleInvalidated() {
    // 不额外弹横幅：紧接着就会滚到墓地，横幅会被顶出视口，等于没提示。
    // 「展开 + 滚过去」本身就是最强的反馈——用户直接看到条目在里面、还带着理由。
    setGraveJump((n) => n + 1)
  }

  function handleSelectPoint(id: string) {
    // 矩阵仍保留已排除假设的红点（「你排除过什么」），但它们已经不在列表里，
    // 直接找卡片会找不到——把人送到墓地，而不是点了没反应。
    if (assumptions?.some((a) => a.id === id && a.status === 'invalidated')) {
      setGraveJump((n) => n + 1)
      return
    }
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
          <section aria-label="Priority Matrix" className="rounded-lg border border-hairline bg-surface-1 p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-subhead text-ink">{t('assumptions.matrixHeading')}</h2>
              <div className="flex rounded-btn border border-hairline-strong p-0.5" role="group" aria-label={t('assumptions.viewToggle')}>
                <button
                  type="button"
                  aria-pressed={view === 'matrix'}
                  onClick={() => setView('matrix')}
                  className={`min-h-11 rounded-btn px-3 text-caption transition-[color,background-color,transform] active:scale-[0.97] md:min-h-9 ${
                    view === 'matrix' ? 'bg-accent text-white' : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {t('assumptions.viewMatrix')}
                </button>
                <button
                  type="button"
                  aria-pressed={view === 'table'}
                  onClick={() => setView('table')}
                  className={`min-h-11 rounded-btn px-3 text-caption transition-[color,background-color,transform] active:scale-[0.97] md:min-h-9 ${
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
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <label className="flex min-w-0 flex-1 items-center gap-2 sm:min-w-48">
                <span className="sr-only">{t('assumptions.filter.searchAria')}</span>
                <input
                  type="search"
                  value={filter.query}
                  onChange={(e) => setFilter((cur) => ({ ...cur, query: e.target.value }))}
                  placeholder={t('assumptions.filter.searchPlaceholder')}
                  className="min-h-11 w-full rounded-btn border border-hairline-strong bg-surface-1 px-3 text-body-sm text-ink placeholder:text-ink-faint focus:border-accent-focus focus:outline-none md:min-h-10"
                />
              </label>
              <label className="flex items-center gap-2 text-caption text-ink-muted">
                {t('assumptions.filter.statusLabel')}
                <select
                  value={filter.status}
                  onChange={(e) => setFilter((cur) => ({ ...cur, status: e.target.value as StatusFilter }))}
                  className="min-h-11 rounded-btn border border-hairline-strong bg-surface-1 px-2 text-caption text-ink focus:border-accent-focus focus:outline-none md:min-h-10"
                >
                  {(['all', 'unverified', 'verified', 'invalidated'] as StatusFilter[]).map((value) => (
                    <option key={value} value={value}>
                      {t(`assumptions.filter.status.${value}`)}
                    </option>
                  ))}
                </select>
              </label>
              {filterActive && (
                <button
                  type="button"
                  onClick={() => setFilter(EMPTY_FILTER)}
                  className="min-h-11 rounded-btn px-2 text-caption text-accent-ink hover:bg-accent-soft md:min-h-10"
                >
                  {t('assumptions.filter.clear')}
                </button>
              )}
            </div>

            {/* 类型是多选：8 个类别用 chip 比下拉更省一次点击，也能看出「选了几个」。 */}
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('assumptions.filter.typeAria')}>
              {ASSUMPTION_TYPES.map((type) => {
                const on = filter.types.has(type)
                return (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setFilter((cur) => {
                        const next = new Set(cur.types)
                        if (on) next.delete(type)
                        else next.add(type)
                        return { ...cur, types: next }
                      })
                    }
                    className={`min-h-11 rounded-full border px-2.5 text-caption transition-colors md:min-h-9 ${
                      on
                        ? 'border-accent-ink bg-accent text-white'
                        : 'border-hairline-strong bg-surface-1 text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {t(ASSUMPTION_TYPE_META[type].labelKey)}
                  </button>
                )
              })}
            </div>

            {filterActive && (
              <p role="status" className="text-caption text-ink-muted">
                {t('assumptions.filter.summary', { shown: visible.length, total: live(notArchived).length })}
              </p>
            )}

            <label className="flex min-h-11 items-center gap-2 text-caption text-ink-muted">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="size-4 accent-accent"
              />
              {t('assumptions.showArchived')}
            </label>
            {visible.length === 0 ? (
              <p className="text-body-sm text-ink-faint">
                {/* 矩阵里还留着红点（那是「你排除过什么」），所以这里不能说「没有可显示的假设」。 */}
                {filterActive
                  ? t('assumptions.filter.noneMatch')
                  : invalidated.length > 0
                    ? t('assumptions.noneVisibleRuledOut')
                    : t('assumptions.noneVisible')}
              </p>
            ) : (
              visible.map((a) => (
                <AssumptionCard
                  key={a.id}
                  assumption={a}
                  highlighted={highlightId === a.id}
                  experimentSummary={outcomeSummary.get(a.id)}
                  strongestEvidence={strongestEvidence.get(a.id)}
                  onInvalidated={handleInvalidated}
                />
              ))
            )}
          </section>

          {invalidated.length > 0 && (
            <details
              ref={graveyardRef}
              id="graveyard"
              className="scroll-mt-6 rounded-lg border border-hairline bg-surface-1 px-4 py-3 sm:px-5"
            >
              <summary className="min-h-11 cursor-pointer text-eyebrow text-ink-muted">
                {t('graveyard.heading', { count: invalidated.length })}
              </summary>
              <p className="mt-1 text-caption text-ink-faint">{t('graveyard.note')}</p>
              {/* 墓地的类型筛选只作用于下面的已排除列表；上方 live 列表有自己的筛选。 */}
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                <label className="flex min-h-11 items-center gap-2 text-caption text-ink-muted">
                  <span>{t('graveyard.filterLabel')}</span>
                  <select
                    value={graveType}
                    onChange={(e) => setGraveType(e.target.value as GraveyardTypeFilter)}
                    className="min-h-11 rounded-btn border border-hairline-strong bg-surface-1 px-2 text-caption text-ink focus:border-accent-focus focus:outline-none md:min-h-10"
                  >
                    <option value={ALL_GRAVEYARD_TYPES}>{t('graveyard.filterAll')}</option>
                    {ASSUMPTION_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {t(ASSUMPTION_TYPE_META[type].labelKey)}
                      </option>
                    ))}
                  </select>
                </label>
                {graveType !== ALL_GRAVEYARD_TYPES && (
                  <span role="status" className="text-caption tabular-nums text-ink-faint">
                    {t('graveyard.filterSummary', { shown: graveItems.length, total: invalidated.length })}
                  </span>
                )}
              </div>
              {graveItems.length === 0 ? (
                <p className="mt-3 text-caption text-ink-faint">{t('graveyard.filterNone')}</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {graveItems.map((a) => {
                    // 「为什么不做了」不再靠再写一句话：理由就在实验结论里，直接摊开。
                    // 只有被手动改状态、没有任何实验的假设才会是空列表。
                    const refuting = experiments.filter(
                      (e) => e.assumptionId === a.id && e.outcome === 'refuted',
                    )
                    return (
                      <li
                        key={a.id}
                        id={`grave-${a.id}`}
                        className="rounded-lg border border-hairline bg-surface-2/40 px-3 py-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="min-w-0 flex-1 text-body-sm text-ink-muted line-through">{a.statement}</p>
                          {/* 误触恢复：状态改回「待验证」，条目回到列表并高亮。 */}
                          <button
                            type="button"
                            onClick={() => void handleRestore(a.id)}
                            aria-label={t('graveyard.restoreAria', { statement: a.statement.slice(0, 30) })}
                            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-btn px-2 text-caption text-accent-ink hover:bg-accent-soft md:min-h-8"
                          >
                            {t('graveyard.restore')}
                          </button>
                        </div>
                        <p className="mt-1 flex flex-wrap gap-x-3 text-caption text-ink-faint">
                          <span>{t(ASSUMPTION_TYPE_META[a.type].labelKey)}</span>
                          <span>{t('dashboard.updatedAt', { date: a.updatedAt.slice(0, 10) })}</span>
                        </p>
                        <div className="mt-2 border-t border-hairline pt-2">
                          <p className="text-caption text-ink-faint">{t('graveyard.refutingHeading')}</p>
                          {refuting.length === 0 ? (
                            <p className="mt-1 text-caption text-ink-faint">{t('graveyard.noExperiment')}</p>
                          ) : (
                            <ul className="mt-1 space-y-1.5">
                              {refuting.map((e) => (
                                <li key={e.id} className="text-caption text-ink-muted">
                                  <p>{t('graveyard.methodLine', { method: e.method })}</p>
                                  {e.result ? (
                                    <p className="mt-0.5">{t('graveyard.resultLine', { result: e.result })}</p>
                                  ) : (
                                    // 表单允许只选结论不写实测值；留白会让人以为界面漏了东西。
                                    <p className="mt-0.5 text-ink-faint">{t('graveyard.noResult')}</p>
                                  )}
                                  {(e.evidenceType || e.evidenceStrength) && (
                                    <p className="mt-1 flex flex-wrap gap-1">
                                      {e.evidenceType && (
                                        <span className="rounded-full border border-hairline bg-surface-3 px-1.5 text-ink-secondary">
                                          {t(EVIDENCE_TYPE_META[e.evidenceType])}
                                        </span>
                                      )}
                                      {e.evidenceStrength && (
                                        <span
                                          className={`rounded-full px-1.5 ${EVIDENCE_STRENGTH_META[e.evidenceStrength].badgeClass}`}
                                        >
                                          {t(EVIDENCE_STRENGTH_META[e.evidenceStrength].labelKey)}
                                        </span>
                                      )}
                                    </p>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </details>
          )}
        </>
      )}

      <Dialog open={formOpen} title={t('assumptions.formTitle')} onClose={closeForm}>
        <AssumptionForm
          projectId={projectId}
          // 新建同类假设时的温和提示数据：父级把已证伪列表传进去，表单不直接读库。
          invalidatedAssumptions={invalidated}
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
