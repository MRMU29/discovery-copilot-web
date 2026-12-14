import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { EmptyState, PageSkeleton } from '@/components/common/states'
import type { OstNode } from '@/schemas/entities'
import { listAssumptionsByProject } from '@/services/assumptions'
import { listExperimentsByProject } from '@/services/experiments'
import { deleteOstNode, listOstNodesByProject, moveOstNode } from '@/services/ost'
import { descendantIds, ostTableRows, tidyLayout, type OstTableSort } from './ost/ost-meta'
import { confirmAction } from '@/lib/confirm'
import { useT } from '@/lib/i18n'
import { OstCanvas } from './ost/OstCanvas'
import { OstNodeForm } from './ost/OstNodeForm'

type View = 'tree' | 'table'

export default function Ost({ projectId }: { projectId: string }) {
  const t = useT()
  const nodes = useLiveQuery(() => listOstNodesByProject(projectId), [projectId])
  const assumptions = useLiveQuery(() => listAssumptionsByProject(projectId), [projectId])
  const experiments = useLiveQuery(() => listExperimentsByProject(projectId), [projectId])
  const [searchParams, setSearchParams] = useSearchParams()
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<OstNode | null>(null)
  const [cuttingId, setCuttingId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const view: View = searchParams.get('view') === 'table' ? 'table' : 'tree'
  // 排序也放 URL：和视图一样属于「我正怎么看」，刷新后应该还在。
  const sort: OstTableSort = searchParams.get('sort') === 'score' ? 'score' : 'default'
  const setView = (next: View) =>
    setSearchParams(next === 'table' ? { view: 'table' } : {}, { replace: true })

  if (nodes === undefined || assumptions === undefined || experiments === undefined) {
    return <PageSkeleton />
  }

  async function handlePosition(id: string, x: number, y: number) {
    setError(null)
    try {
      await moveOstNode(id, { position: { x, y } })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  function handleCut(id: string) {
    const turningOff = cuttingId === id
    setCuttingId(turningOff ? null : id)
    setNotice(turningOff ? null : t('ost.cutNotice'))
  }

  async function handlePasteInto(targetId: string) {
    if (!cuttingId || !nodes) return
    const cutNode = nodes.find((n) => n.id === cuttingId)
    if (!cutNode) {
      setCuttingId(null)
      return
    }
    setError(null)
    try {
      await moveOstNode(cutNode.id, { parentId: targetId })
      setNotice(t('ost.pasted', { title: cutNode.title.slice(0, 16) }))
      setCuttingId(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  async function handleDelete(node: OstNode) {
    if (!nodes) return
    const doomed = descendantIds(nodes, node.id)
    const count = doomed.size + 1
    if (!(await confirmAction({ title: t('confirm.deleteTitle'), body: t('ost.deleteConfirm', { count }), tone: 'danger' }))) return
    setError(null)
    try {
      const deleted = await deleteOstNode(node.id)
      setNotice(t('ost.deletedNotice', { count: deleted }))
      if (cuttingId && (cuttingId === node.id || doomed.has(cuttingId))) setCuttingId(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  function openCreate() {
    setEditing(null)
    setFormOpen(true)
  }

  /**
   * 整理布局：历史数据里可能有叠在一起的节点（早期连续新建都落在 120/120），
   * 一张张拖不现实。按层重排后只写真正动了的那几个。
   */
  async function handleTidy() {
    if (!nodes) return
    const placements = tidyLayout(nodes)
    const moved = placements.filter((p) => {
      const node = nodes.find((n) => n.id === p.id)
      return node && (Math.round(node.position.x) !== p.x || Math.round(node.position.y) !== p.y)
    })
    if (moved.length === 0) {
      setNotice(t('ost.tidyNothing'))
      return
    }
    setError(null)
    try {
      for (const item of moved) {
        await moveOstNode(item.id, { position: { x: item.x, y: item.y } })
      }
      setNotice(t('ost.tidyDone', { count: moved.length }))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  function openEdit(node: OstNode) {
    setEditing(node)
    setFormOpen(true)
  }

  if (nodes.length === 0) {
    return (
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-subhead text-ink">{t('ost.title')}</h2>
            <p className="mt-1 text-body-sm text-ink-muted">{t('ost.desc', { count: 0 })}</p>
          </div>
          <Button onClick={openCreate}>{t('ost.addNode')}</Button>
        </header>
        <EmptyState
          title={t('ost.emptyTitle')}
          description={t('ost.emptyDesc')}
          action={<Button onClick={openCreate}>{t('ost.emptyCta')}</Button>}
        />
        <Dialog open={formOpen} title={t('ost.formCreateTitle')} onClose={() => setFormOpen(false)}>
          <OstNodeForm
            key="create"
            projectId={projectId}
            nodes={nodes}
            assumptions={assumptions}
            experiments={experiments}
            onDone={() => setFormOpen(false)}
            onCancel={() => setFormOpen(false)}
          />
        </Dialog>
      </div>
    )
  }

  const rows = view === 'table' ? ostTableRows(nodes, assumptions, experiments, sort) : []

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-subhead text-ink">{t('ost.title')}</h2>
          <p className="mt-1 text-body-sm text-ink-muted">
            {t('ost.desc', { count: nodes.length })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={openCreate}>{t('ost.addNode')}</Button>
          {view === 'tree' && (
            <Button variant="secondary" onClick={() => void handleTidy()}>
              {t('ost.tidy')}
            </Button>
          )}
          <div className="flex rounded-btn border border-hairline-strong p-0.5" role="group" aria-label={t('ost.viewToggle')}>
            {(['tree', 'table'] as View[]).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={`min-h-9 rounded-btn px-3 text-caption ${
                  view === v ? 'bg-accent text-white' : 'text-ink-secondary hover:text-ink'
                }`}
              >
                {v === 'tree' ? t('ost.viewTree') : t('ost.viewTable')}
              </button>
            ))}
          </div>
        </div>
      </header>

      {notice && (
        <div role="status" className="rounded-lg border border-hairline bg-surface-1 px-4 py-3 text-body-sm text-ink">
          {notice}
        </div>
      )}
      {error && (
        <p role="alert" className="text-body-sm text-danger">
          {error}
        </p>
      )}

      {view === 'tree' ? (
        <>
          {cuttingId && (
            <p className="text-caption text-accent-ink" role="status">
              {t('ost.cutMode')}
            </p>
          )}
          <OstCanvas
            nodes={nodes}
            assumptions={assumptions}
            experiments={experiments}
            cuttingId={cuttingId}
            onCut={handleCut}
            onPasteInto={(id) => void handlePasteInto(id)}
            onEdit={openEdit}
            onDelete={(node) => void handleDelete(node)}
            onPosition={(id, x, y) => void handlePosition(id, x, y)}
          />
          <p className="text-caption text-ink-faint">
            {t('ost.keyboardHint')}
          </p>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <div className="flex rounded-btn border border-hairline-strong p-0.5" role="group" aria-label={t('ost.sortLabel')}>
              {(['default', 'score'] as OstTableSort[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={sort === mode}
                  onClick={() => {
                    const next = new URLSearchParams(searchParams)
                    next.set('view', 'table')
                    if (mode === 'score') next.set('sort', 'score')
                    else next.delete('sort')
                    setSearchParams(next, { replace: true })
                  }}
                  className={`min-h-9 rounded-btn px-3 text-caption ${
                    sort === mode ? 'bg-accent text-white' : 'text-ink-secondary hover:text-ink'
                  }`}
                >
                  {mode === 'score' ? t('ost.sortScore') : t('ost.sortDefault')}
                </button>
              ))}
            </div>
          </div>
          <section aria-label={t('ost.tableAria')} className="overflow-x-auto rounded-lg border border-hairline bg-surface-1">
            <table className="w-full min-w-[760px] text-left text-caption">
              <thead className="border-b border-hairline text-ink-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">{t('ost.th.type')}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t('ost.th.title')}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t('ost.th.parent')}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t('ost.th.assumption')}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t('ost.th.experiment')}</th>
                  <th scope="col" className="whitespace-nowrap px-3 py-2 text-right font-medium">{t('ost.th.score')}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t('ost.th.position')}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t('ost.th.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b border-hairline last:border-0 text-ink-secondary">
                    <td className="px-3 py-2">{t(row.typeLabel)}</td>
                    <td className="px-3 py-2 text-ink">{row.title}</td>
                    <td className="px-3 py-2">{row.parentTitle}</td>
                    <td className="max-w-48 truncate px-3 py-2" title={row.assumptionTitle}>
                      {row.assumptionTitle}
                    </td>
                    <td className="max-w-48 truncate px-3 py-2" title={row.experimentTitle}>
                      {row.experimentTitle}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink">
                      {row.score ?? '—'}
                    </td>
                    <td className="px-3 py-2 text-ink-faint">
                      ({row.x}, {row.y})
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => {
                          const node = nodes.find((n) => n.id === row.id)
                          if (node) openEdit(node)
                        }}
                        className="min-h-7 rounded-btn px-1.5 text-caption text-accent-ink hover:text-accent-ink-hover"
                      >
                        {t('common.edit')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      <Dialog
        open={formOpen}
        title={editing ? t('ost.formEditTitle') : t('ost.formCreateTitle')}
        onClose={() => setFormOpen(false)}
      >
        <OstNodeForm
          key={editing?.id ?? 'create'}
          projectId={projectId}
          nodes={nodes}
          assumptions={assumptions}
          experiments={experiments}
          initial={editing ?? undefined}
          onDone={() => setFormOpen(false)}
          onCancel={() => setFormOpen(false)}
        />
      </Dialog>
    </div>
  )
}
