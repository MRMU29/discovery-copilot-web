import { useMemo, useState } from 'react'
import { usePlugins } from '@/app/hooks/usePlugins'
import { useProject } from '@/app/hooks/useProjects'
import { buildReportTemplateContent, reportTemplateOptions } from '@/components/plugins/report-template-options'
import { useReports } from '@/app/hooks/useProjectWorkspace'
import { Button } from '@/components/ui/Button'
import { LiquidButton } from '@/components/ui/LiquidButton'
import { Dialog } from '@/components/ui/Dialog'
import { EmptyState, PageSkeleton } from '@/components/common/states'
import { reportMetaLine } from '@/lib/report-export'
import type { Report } from '@/schemas/entities'
import { createReport, deleteReport } from '@/services/reports'
import { confirmAction } from '@/components/ui/confirm'
import { getLocale, useT } from '@/lib/i18n'
import type { PluginLocale } from '@/schemas/plugin'
import { AIReportDialog } from './report/AIReportDialog'
import { ReportDetail } from './report/ReportDetail'
import { inputClass, textareaMonoClass } from '@/components/ui/field'

export default function Report({ projectId }: { projectId: string }) {
  const t = useT()
  const reports = useReports(projectId)
  const project = useProject(projectId)
  const pluginSnapshot = usePlugins()
  const locale = getLocale() as PluginLocale
  const templates = useMemo(() => reportTemplateOptions(pluginSnapshot, locale), [pluginSnapshot, locale])

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [aiOpen, setAiOpen] = useState(false)
  const [aiTarget, setAiTarget] = useState<Report | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newContent, setNewContent] = useState('')
  const [newTemplateRef, setNewTemplateRef] = useState('')
  const selectedTemplate = templates.find((template) => template.ref === newTemplateRef) ?? null
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (reports === undefined) return <PageSkeleton />
  const projectName = project?.name
  const selected = selectedId ? (reports.find((r) => r.id === selectedId) ?? null) : null

  // Shared by the list and detail views — the detail view early-returns.
  const aiDialog = aiOpen ? (
    <AIReportDialog
      projectId={projectId}
      projectName={projectName}
      targetReport={aiTarget ?? undefined}
      onClose={() => {
        setAiOpen(false)
        setAiTarget(null)
      }}
      onApplied={(report, mode) => {
        setSelectedId(report.id)
        setAiTarget(null)
        setNotice(mode === 'updated' ? t('report.noticeUpdated') : t('report.noticeCreated'))
      }}
    />
  ) : null

  async function handleCreate() {
    if (!newTitle.trim()) return
    setCreating(true)
    setFormError(null)
    try {
      await createReport(projectId, {
        title: newTitle.trim(),
        content: newContent,
        generatedAt: null,
        generatedSections: [],
      })
      setNewOpen(false)
      setNewTitle('')
      setNewContent('')
      setNewTemplateRef('')
      setNotice(t('report.createdNotice'))
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err))
    } finally {
      setCreating(false)
    }
  }

  async function handleDelete(report: Report) {
    if (!(await confirmAction({ title: t('confirm.deleteTitle'), body: t('report.deleteConfirm', { title: report.title }), tone: 'danger' }))) return
    try {
      await deleteReport(report.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  if (selected) {
    return (
      <>
        {aiDialog}
        {notice && (
          <div role="status" className="rounded-lg border border-success/40 bg-surface-1 px-4 py-3 text-body-sm text-ink">
            {notice}
          </div>
        )}
        <ReportDetail
          key={selected.id}
          report={selected}
          projectName={projectName}
          onBack={() => {
            setSelectedId(null)
            setNotice(null)
          }}
          onAiRewrite={() => {
            setAiTarget(selected)
            setAiOpen(true)
          }}
        />
      </>
    )
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-subhead text-ink">{t('report.title')}</h2>
          <p className="mt-1 text-body-sm text-ink-muted">
            {t('report.desc', { count: reports.length })}
          </p>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => setAiOpen(true)}>{t('report.aiCta')}</Button>
          <Button variant="secondary" onClick={() => setNewOpen(true)}>
            {t('report.newCta')}
          </Button>
        </div>
      </header>

      {notice && (
        <div role="status" className="rounded-lg border border-success/40 bg-surface-1 px-4 py-3 text-body-sm text-ink">
          {notice}
        </div>
      )}
      {error && (
        <p role="alert" className="text-body-sm text-danger">
          {error}
        </p>
      )}

      {reports.length === 0 ? (
        <EmptyState
          title={t('report.emptyTitle')}
          description={t('report.emptyDesc')}
          action={<LiquidButton onClick={() => setAiOpen(true)}>{t('report.emptyCta')}</LiquidButton>}
        />
      ) : (
        <section aria-label={t('report.listAria')} className="space-y-3">
          {reports.map((r) => (
            <div
              key={r.id}
              className="group relative rounded-lg border border-hairline bg-surface-1 p-4 transition-colors hover:border-hairline-strong hover:bg-surface-2/40 sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                {/* 整张卡片都可点：之前只有标题那几个字是热区，点空白处没反应。
                    after 铺满整张卡承担点击，删除按钮抬到上层不被盖住。 */}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(r.id)
                    setNotice(null)
                    setError(null)
                  }}
                  className="flex-1 text-left text-card-title text-ink after:absolute after:inset-0 after:content-[''] hover:text-accent-ink-hover"
                >
                  {r.title}
                </button>
                <div className="relative z-[var(--z-raised)]">
                  <Button variant="ghost" onClick={() => void handleDelete(r)}>
                    {t('common.delete')}
                  </Button>
                </div>
              </div>
              <p className="mt-1 text-caption text-ink-muted">{reportMetaLine(r)}</p>
              {r.generatedSections.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {r.generatedSections.slice(0, 5).map((s) => (
                    <span
                      key={s}
                      className="rounded-full border border-hairline bg-surface-2 px-2 py-0.5 text-caption text-ink-secondary"
                    >
                      {s}
                    </span>
                  ))}
                  {r.generatedSections.length > 5 && (
                    <span className="rounded-full border border-hairline bg-surface-2 px-2 py-0.5 text-caption text-ink-faint">
                      +{r.generatedSections.length - 5}
                    </span>
                  )}
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      <Dialog open={newOpen} title={t('report.newTitle')} onClose={() => setNewOpen(false)}>
        <div className="space-y-3">
          {templates.length > 0 && (
            <div className="space-y-2">
              <label htmlFor="new-report-template" className="text-caption text-ink-muted">
                {t('plugins.reportTemplate.label')}
              </label>
              <select
                id="new-report-template"
                value={newTemplateRef}
                onChange={(event) => {
                  const ref = event.target.value
                  setNewTemplateRef(ref)
                  const template = templates.find((item) => item.ref === ref)
                  setNewContent(template ? buildReportTemplateContent(template) : '')
                }}
                className={`${inputClass} min-h-11`}
              >
                <option value="">{t('plugins.reportTemplate.blank')}</option>
                {templates.map((template) => (
                  <option key={template.ref} value={template.ref}>
                    {template.title} · {template.pluginName}
                  </option>
                ))}
              </select>
              {selectedTemplate && (
                <div className="rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-caption">
                  <p className="text-ink-muted">{t('plugins.reportTemplate.sectionsPreview')}</p>
                  <ul className="mt-1 space-y-0.5 text-ink-secondary">
                    {selectedTemplate.sections.map((section, index) => (
                      <li key={index}>
                        <span className="font-medium">{section.heading}</span>
                        {section.hint ? ` — ${section.hint}` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          <div>
            <label htmlFor="new-report-title" className="text-caption text-ink-muted">
              {t('report.titleLabel')}
            </label>
            <input
              id="new-report-title"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              maxLength={200}
              placeholder={t('report.titlePlaceholder')}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="new-report-content" className="text-caption text-ink-muted">
              {t('report.contentLabel')}
            </label>
            <textarea
              id="new-report-content"
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              rows={8}
              placeholder={'## 背景\n…'}
              className={`${textareaMonoClass} mt-1`}
            />
          </div>
          {formError && (
            <p role="alert" className="text-body-sm text-danger">
              {formError}
            </p>
          )}
          <div className="flex gap-2">
            <Button onClick={() => void handleCreate()} disabled={creating || !newTitle.trim()}>
              {creating ? t('common.saving') : t('report.create')}
            </Button>
            <Button variant="ghost" onClick={() => setNewOpen(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      </Dialog>

      {aiDialog}
    </div>
  )
}
