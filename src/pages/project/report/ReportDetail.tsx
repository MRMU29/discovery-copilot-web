import { describeError as describeDomainError } from '@/lib/errors'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { downloadDataUrl } from '@/lib/download'
import { clearReportDraft, loadReportDraft, saveReportDraft } from '@/lib/report-draft'
import { renderMarkdown } from '@/lib/markdown'
import { reportFileName, reportMetaLine } from '@/lib/report-export'
import type { Report } from '@/schemas/entities'
import { deleteReport, updateReport } from '@/services/reports'
import { exportReportText, type ReportTextExportTokens } from '@/services/report-export'
import { confirmAction } from '@/components/ui/confirm'
import { useT } from '@/lib/i18n'

interface ReportDetailProps {
  report: Report
  projectName?: string
  onBack: () => void
  /** 打开 AI 重写对话框（覆盖更新本报告，应用前仍走审核）。 */
  onAiRewrite: () => void
}

/**
 * Report reading surface: toolbar + document card. The card is also the PNG
 * capture target and the visual contract the HTML export mirrors (AC-13:
 * HTML = fidelity path, PNG = best-effort).
 */
export function ReportDetail({ report, projectName, onBack, onAiRewrite }: ReportDetailProps) {
  const t = useT()
  const docRef = useRef<HTMLDivElement>(null)
  const draftTimerRef = useRef<number | null>(null)
  const [editing, setEditing] = useState(false)
  const [editTitle, setEditTitle] = useState(report.title)
  const [editContent, setEditContent] = useState(report.content)
  const [saving, setSaving] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [watermark, setWatermark] = useState(true)
  const [redact, setRedact] = useState(false)
  const [toc, setToc] = useState(false)
  const [busyExport, setBusyExport] = useState<'html' | 'png' | 'md' | 'json' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  function resetEditState() {
    setEditTitle(report.title)
    setEditContent(report.content)
  }

  // 编辑中草稿自动落 localStorage（debounce 800ms）——刷新/误关不丢改动。
  useEffect(() => {
    if (!editing) return
    if (draftTimerRef.current !== null) window.clearTimeout(draftTimerRef.current)
    draftTimerRef.current = window.setTimeout(() => {
      saveReportDraft(report.id, { title: editTitle, content: editContent })
    }, 800)
    return () => {
      if (draftTimerRef.current !== null) window.clearTimeout(draftTimerRef.current)
    }
  }, [editing, editTitle, editContent, report.id])

  function startEditing() {
    const draft = loadReportDraft(report.id)
    if (draft) {
      setEditTitle(draft.title)
      setEditContent(draft.content)
      setNotice(t('report.draftRestored'))
    } else {
      resetEditState()
    }
    setEditing(true)
  }

  async function handleSave() {
    setSaving(true)
    setError(null)
    try {
      await updateReport(report.id, {
        title: editTitle.trim() || report.title,
        content: editContent,
      })
      clearReportDraft(report.id)
      setEditing(false)
      setNotice(t('report.savedNotice'))
    } catch (err) {
      setError(describeDomainError(err, t))
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!(await confirmAction({ title: t('confirm.deleteTitle'), body: t('report.deleteConfirm', { title: report.title }), tone: 'danger' }))) return
    try {
      await deleteReport(report.id)
      clearReportDraft(report.id)
      onBack()
    } catch (err) {
      setError(describeDomainError(err, t))
    }
  }

  function reportExportTokens(): ReportTextExportTokens {
    return {
      redact: {
        email: t('report.redact.email'),
        phone: t('report.redact.phone'),
        url: t('report.redact.url'),
      },
      tocHeading: t('report.export.tocHeading'),
      unnamedProject: t('report.unnamedProject'),
    }
  }

  /** 四种导出共用的忙态/提示/错误收口：成功后关闭导出对话框。 */
  async function runExport(
    format: NonNullable<typeof busyExport>,
    task: () => Promise<void>,
    describeError?: (err: unknown) => string,
  ) {
    setBusyExport(format)
    setError(null)
    setNotice(null)
    try {
      await task()
      setExportOpen(false)
    } catch (err) {
      setError(describeError ? describeError(err) : describeDomainError(err, t))
    } finally {
      setBusyExport(null)
    }
  }

  async function handleExportHtml() {
    await runExport('html', async () => {
      await exportReportText({
        report,
        projectName,
        format: 'html',
        switches: { watermark, redact, toc },
        tokens: reportExportTokens(),
      })
      setNotice(t('report.exportedHtml'))
    })
  }

  async function handleExportMarkdown() {
    await runExport('md', async () => {
      await exportReportText({
        report,
        projectName,
        format: 'md',
        switches: { watermark, redact, toc },
        tokens: reportExportTokens(),
      })
      setNotice(t('report.exportedMarkdown'))
    })
  }

  async function handleExportJson() {
    await runExport('json', async () => {
      await exportReportText({
        report,
        projectName,
        format: 'json',
        switches: { watermark, redact, toc },
        tokens: reportExportTokens(),
      })
      setNotice(t('report.exportedJson'))
    })
  }

  /** PNG 是 DOM 捕获旁路：不经文本导出流水线，也不受 redact/toc/watermark 开关影响。 */
  async function handleExportPng() {
    const node = docRef.current
    if (!node) return
    await runExport(
      'png',
      async () => {
        // html-to-image 只服务于点按 PNG 导出，延迟到点击时再拉取，避免进入首屏包。
        const { toPng } = await import('html-to-image')
        const dataUrl = await toPng(node, { pixelRatio: 2, cacheBust: true })
        downloadDataUrl(reportFileName(report.title, 'png'), dataUrl)
        setNotice(t('report.exportedPng'))
      },
      (err) => t('report.exportPngFailed') + (describeDomainError(err, t)),
    )
  }

  const exportSwitches = [
    {
      key: 'watermark',
      checked: watermark,
      onChange: setWatermark,
      labelKey: 'report.export.watermarkToggle',
      hintKey: 'report.export.watermarkHint',
    },
    {
      key: 'redact',
      checked: redact,
      onChange: setRedact,
      labelKey: 'report.export.redactToggle',
      hintKey: 'report.export.redactHint',
    },
    {
      key: 'toc',
      checked: toc,
      onChange: setToc,
      labelKey: 'report.export.tocToggle',
      hintKey: 'report.export.tocHint',
    },
  ] as const

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={onBack}>
          ← {t('report.backList')}
        </Button>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => setExportOpen(true)}
            disabled={busyExport !== null || editing}
          >
            {busyExport !== null ? t('report.exporting') : t('report.exportMenu')}
          </Button>
          <Button
            variant="secondary"
            onClick={onAiRewrite}
            disabled={busyExport !== null || editing}
            title={t('report.aiRewriteTitle')}
          >
            {t('report.aiRewrite')}
          </Button>
          {editing ? (
            <>
              <Button onClick={() => void handleSave()} disabled={saving || !editTitle.trim()}>
                {saving ? t('common.saving') : t('common.save')}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  clearReportDraft(report.id)
                  setEditing(false)
                  resetEditState()
                }}
              >
                {t('common.cancel')}
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              onClick={startEditing}
            >
              {t('common.edit')}
            </Button>
          )}
          <Button variant="danger" onClick={() => void handleDelete()} disabled={editing}>
            {t('common.delete')}
          </Button>
        </div>
      </div>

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

      {editing ? (
        <div className="space-y-3 rounded-lg border border-hairline bg-surface-1 p-4 sm:p-5">
          <div>
            <label htmlFor="report-edit-title" className="text-caption text-ink-muted">
              {t('report.titleLabel')}
            </label>
            <input
              id="report-edit-title"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              maxLength={200}
              className="mt-1 w-full rounded-btn border border-hairline-strong bg-surface-2 px-3 py-2 text-body text-ink focus:border-accent-focus focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="report-edit-content" className="text-caption text-ink-muted">
              {t('report.contentLabelShort')}
            </label>
            <textarea
              id="report-edit-content"
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              rows={16}
              className="mt-1 w-full rounded-btn border border-hairline-strong bg-surface-2 px-3 py-2 font-mono text-body-sm text-ink focus:border-accent-focus focus:outline-none"
            />
          </div>
        </div>
      ) : (
        <div ref={docRef} className="reading-surface overflow-hidden rounded-lg border border-hairline shadow-card">
          {/*
            阅读列：标题块 / 分隔线 / 正文同处一栏 66ch，整栏在卡片内水平居中。
            白纸与分隔线仍占满原卡片，只有文档列收窄；prose 的 px 与栏内标题块 px 同值，
            三块左缘因此对齐（窄屏下栏宽贴满，左右内边距仍然对称）。
          */}
          <div className="mx-auto max-w-[66ch]">
            <div className="px-6 pb-1 pt-7 sm:px-9">
              <p className="text-xs font-semibold uppercase tracking-wider text-reading-ink-secondary">
                Discovery Report
              </p>
              <h1 className="mt-2 text-2xl font-semibold leading-tight text-reading-ink">{report.title}</h1>
              {projectName && <p className="mt-1 text-caption text-reading-ink-secondary">{t('report.projectLabel')}{projectName}</p>}
              <p className="text-caption text-reading-ink-secondary">{reportMetaLine(report)}</p>
            </div>
            <hr className="mx-6 border-reading-border sm:mx-9" />
            <div
              className="reading-prose max-w-[66ch] overflow-x-auto px-6 py-4 pb-8 sm:px-9"
              dangerouslySetInnerHTML={{ __html: renderMarkdown(report.content) }}
            />
          </div>
        </div>
      )}

      {/*
        One entry point for all four formats (§roadmap 3.4): the toolbar used to
        grow a button per format, which does not fit a 375px screen and made the
        fidelity differences invisible. The dialog states them once.
      */}
      <Dialog
        open={exportOpen}
        title={t('report.exportDialogTitle')}
        onClose={() => setExportOpen(false)}
      >
        <div className="space-y-4">
          <p className="text-body-sm text-ink-muted">{t('report.exportDialogIntro')}</p>
          {exportSwitches.map((item) => (
            <label key={item.key} className="flex items-start gap-2 text-body-sm text-ink-secondary">
              <input
                type="checkbox"
                checked={item.checked}
                onChange={(event) => item.onChange(event.target.checked)}
                className="mt-1 size-4 accent-accent"
              />
              <span>
                {t(item.labelKey)}
                <span className="mt-0.5 block text-caption text-ink-faint">{t(item.hintKey)}</span>
              </span>
            </label>
          ))}
          <div className="grid gap-2 sm:grid-cols-2">
            <Button variant="secondary" onClick={() => void handleExportHtml()} disabled={busyExport !== null}>
              {busyExport === 'html' ? t('report.exporting') : t('report.exportHtml')}
            </Button>
            <Button variant="secondary" onClick={() => void handleExportMarkdown()} disabled={busyExport !== null}>
              {busyExport === 'md' ? t('report.exporting') : t('report.exportMarkdown')}
            </Button>
            <Button variant="secondary" onClick={() => void handleExportJson()} disabled={busyExport !== null}>
              {busyExport === 'json' ? t('report.exporting') : t('report.exportJson')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => void handleExportPng()}
              disabled={busyExport !== null}
              title={t('report.pngTitle')}
            >
              {busyExport === 'png' ? t('report.exporting') : t('report.exportPng')}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  )
}
