import { describeError } from '@/lib/errors'
import { useRef, useState, type CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useDashboardReadings } from '@/app/hooks/useDashboardReadings'
import { useStorageQuota } from '@/app/hooks/useStorageQuota'
import {
  createProject,
  deleteProjectCascade,
  renameProject,
  restoreProject,
  setProjectArchived,
  softDeleteProject,
} from '@/services/projects'
import { SAMPLE_PROJECT_NAMES, loadSampleProject } from '@/services/sample-project'
import { markOnboardingDone } from '@/services/onboarding'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { ErrorState, PageSkeleton } from '@/components/common/states'
import { projectPath } from '@/lib/routes'
import { confirmAction } from '@/components/ui/confirm'
import { NEXT_ACTION_CTA_KEY, nextActionHref } from '@/lib/next-actions'
import { PortfolioReviewDialog } from '@/components/dashboard/PortfolioReviewDialog'
import { useT } from '@/lib/i18n'
import { PluginWidgets } from '@/components/plugins/PluginWidgets'
import { usePointerGlow } from '@/lib/pointer-glow'
import type { Project } from '@/schemas/entities'
import { inputClass } from '@/components/ui/field'

function formatBytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/**
 * 项目卡：指针跟随柔光 + 悬停流光描边。
 *
 * 两处光都只活在这张卡自己的层里（background-image 与 1px mask 环），
 * 不占布局、不吃点击、不改变可读性；触屏与 reduced-motion 下由 CSS 关掉。
 * 抽成组件是为了让每张卡各持一份指针状态（hooks 不能写在 map 里）。
 */
function ProjectCard({
  project,
  pendingCount,
  index,
  onRename,
  onArchive,
  onDelete,
}: {
  project: Project
  pendingCount: number
  index: number
  onRename: (project: Project) => void
  onArchive: (project: Project, archived: boolean) => void
  onDelete: (id: string) => void
}) {
  const t = useT()
  const glow = usePointerGlow<HTMLDivElement>()

  return (
    <li
      className="dc-rise flex flex-col"
      // 错峰最多排到第 8 张，再往后的一起出现，避免长列表末位等太久。
      style={{ '--dc-i': Math.min(index, 8) } as CSSProperties}
    >
      <div
        {...glow}
        className="dc-spot dc-beam-host relative flex h-full flex-col rounded-lg border border-hairline bg-surface-1 shadow-card transition-all hover:-translate-y-0.5 hover:border-hairline-strong hover:shadow-pop"
      >
        <span aria-hidden="true" className="dc-beam" />
        <Link to={projectPath(project.id)} className="block flex-1 p-4 sm:p-5">
          {/* 与描述同一把尺子：都折到 2 行。84 字项目名曾把卡片撑成 6 行，
              同一排卡片底部按钮全部错位。完整名字留在 title 里。 */}
          <p title={project.name} className="line-clamp-2 break-words text-subhead text-ink sm:text-card-title">
            {project.name}
          </p>
          {project.description && (
            <p className="mt-1.5 line-clamp-2 text-body-sm text-ink-muted">{project.description}</p>
          )}
          <p className="mt-4 flex flex-wrap items-center gap-2 text-caption text-ink-faint">
            <span>{t('dashboard.updatedAt', { date: project.updatedAt.slice(0, 10) })}</span>
            {pendingCount > 0 && (
              <span className="rounded-full border border-hairline bg-surface-2 px-1.5 text-ink-secondary">
                {t('dashboard.pendingBadge', { count: pendingCount })}
              </span>
            )}
          </p>
        </Link>
        {/*
          Actions live in their own row (not as an overlay) so each one
          keeps a 44px target and a name for screen readers, and so the
          row still fits a 375px card.
        */}
        <div className="flex flex-wrap items-center justify-end gap-1 border-t border-hairline px-2 py-1">
          <button
            type="button"
            aria-label={t('dashboard.renameAria', { name: project.name })}
            onClick={() => onRename(project)}
            className="min-h-11 rounded-btn px-2.5 text-caption text-ink-faint hover:bg-surface-2 hover:text-ink"
          >
            {t('dashboard.rename')}
          </button>
          <button
            type="button"
            aria-label={t('dashboard.archiveAria', { name: project.name })}
            onClick={() => onArchive(project, true)}
            className="min-h-11 rounded-btn px-2.5 text-caption text-ink-faint hover:bg-surface-2 hover:text-ink"
          >
            {t('dashboard.archive')}
          </button>
          <button
            type="button"
            aria-label={t('dashboard.deleteAria', { name: project.name })}
            onClick={() => onDelete(project.id)}
            className="min-h-11 rounded-btn px-2.5 text-caption text-ink-faint hover:bg-danger/10 hover:text-danger"
          >
            {t('common.delete')}
          </button>
        </div>
      </div>
    </li>
  )
}

export default function Dashboard() {
  const t = useT()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [creating, setCreating] = useState(false)
  const [loadingSample, setLoadingSample] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const quota = useStorageQuota()
  const [renameTarget, setRenameTarget] = useState<Project | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [query, setQuery] = useState('')
  const descRef = useRef<HTMLTextAreaElement>(null)

  const data = useDashboardReadings()

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || creating) return
    setCreating(true)
    setError(null)
    try {
      const project = await createProject({ name: trimmed, description: description.trim() })
      void markOnboardingDone('fieldHints').catch(() => undefined)
      setName('')
      setDescription('')
      void navigate(projectPath(project.id))
    } catch (err) {
      setError(describeError(err, t))
    } finally {
      setCreating(false)
    }
  }

  /** 用三段式骨架开头，省掉「对着空框不知道写什么」。 */
  function applyDescriptionTemplate() {
    setDescription(t('dashboard.descTemplateBody'))
    requestAnimationFrame(() => {
      const el = descRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    })
  }

  async function handleLoadSample() {
    if (loadingSample) return
    // 已有示例项目时直接跳过去，不再重复创建（避免堆积多个同名示例）。
    const existing = [...(data?.active ?? []), ...(data?.archived ?? [])].find(
      (p) => SAMPLE_PROJECT_NAMES.includes(p.name),
    )
    if (existing) {
      void navigate(projectPath(existing.id))
      return
    }
    setLoadingSample(true)
    setError(null)
    try {
      const refs = await loadSampleProject()
      void navigate(projectPath(refs.project.id))
    } catch (err) {
      setError(describeError(err, t))
    } finally {
      setLoadingSample(false)
    }
  }

  async function handleSoftDelete(id: string) {
    if (!(await confirmAction({ title: t('confirm.confirmTitle'), body: t('dashboard.confirmSoftDelete') }))) return
    setError(null)
    try {
      await softDeleteProject(id)
    } catch (err) {
      setError(describeError(err, t))
    }
  }

  async function handleHardDelete(id: string, name: string) {
    if (!(await confirmAction({ title: t('confirm.deleteTitle'), body: t('dashboard.confirmHardDelete', { name }), tone: 'danger' }))) return
    setError(null)
    try {
      await deleteProjectCascade(id)
    } catch (err) {
      setError(describeError(err, t))
    }
  }

  function openRename(project: Project) {
    setError(null)
    setRenameTarget(project)
    setRenameValue(project.name)
  }

  async function handleRename(event: React.FormEvent) {
    event.preventDefault()
    const target = renameTarget
    const trimmed = renameValue.trim()
    if (!target || !trimmed || renaming) return
    setRenaming(true)
    setError(null)
    try {
      await renameProject(target.id, trimmed)
      setRenameTarget(null)
    } catch (err) {
      setError(describeError(err, t))
    } finally {
      setRenaming(false)
    }
  }

  async function handleArchive(project: Project, archived: boolean) {
    setError(null)
    try {
      await setProjectArchived(project.id, archived)
    } catch (err) {
      setError(describeError(err, t))
    }
  }

  if (data === undefined) return <PageSkeleton />

  // 跨项目待办（v0.2.5）：与项目内「下一步」同一套判定，只是在所有项目上跑一遍。
  // Both arrive after the core readings; blocks stay hidden while progressive loading.
  const pending = data.pending
  const pulse = data.pulse
  const q = query.trim().toLowerCase()
  const visibleActive = q
    ? data.active.filter(
        (p) =>
          p.name.toLowerCase().includes(q) || (p.description ?? '').toLowerCase().includes(q),
      )
    : data.active
  const showBackupReminder = data.backupReminder

  return (
    <div className="space-y-8 sm:space-y-10">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-headline text-ink sm:text-display-md">{t('dashboard.title')}</h1>
          <p className="mt-2 max-w-2xl text-body-sm text-ink-muted">{t('dashboard.subtitle')}</p>
        </div>
        {/* 跨项目阶段复盘：只读汇总 + 导出，不改下方任何分区。 */}
        <Button variant="secondary" onClick={() => setReviewOpen(true)}>
          {t('portfolioReview.open')}
        </Button>
      </header>

      {quota?.low && (
        <div role="status" className="rounded-lg border border-warning/30 bg-warning/10 px-5 py-3 text-body-sm text-ink">
          {t('dashboard.quotaLow', {
            used: quota.usage != null ? formatBytes(quota.usage) : t('settings.dataBackup.unknown'),
            quota: quota.quota != null ? formatBytes(quota.quota) : t('settings.dataBackup.unknown'),
          })}
        </div>
      )}

      <section
        aria-labelledby="create-project-heading"
        className="overflow-hidden rounded-lg border border-hairline bg-surface-1 shadow-card"
      >
        <div className="border-b border-hairline px-4 py-4 sm:px-5">
          <h2 id="create-project-heading" className="text-subhead text-ink">
            {t('dashboard.formLabel')}
          </h2>
        </div>

        <form
          onSubmit={(event) => {
            void handleCreate(event)
          }}
          className="space-y-5 p-4 sm:p-5"
        >
          <div>
            <div className="mb-1.5 flex items-baseline justify-between gap-3">
              <label htmlFor="new-project-name" className="text-body-sm font-semibold text-ink-secondary">
                {t('dashboard.nameLabel')}
              </label>
              {name.length > 0 && (
                <span className="shrink-0 text-caption tabular-nums text-ink-faint">{name.length}/120</span>
              )}
            </div>
            <input
              id="new-project-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('dashboard.namePlaceholder')}
              maxLength={120}
              className="min-h-11 w-full max-w-full rounded-btn border border-hairline-strong bg-surface-2/50 px-4 text-body text-ink placeholder:text-ink-faint focus:border-accent-focus focus:outline-none focus:ring-2 focus:ring-accent-focus/30"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-baseline justify-between gap-3">
              <label htmlFor="new-project-desc" className="text-body-sm font-semibold text-ink-secondary">
                {t('dashboard.descLabel')}
              </label>
              {description.length === 0 ? (
                <button
                  type="button"
                  onClick={applyDescriptionTemplate}
                  className="inline-flex min-h-11 shrink-0 items-center text-caption text-accent-ink underline-offset-2 hover:underline"
                >
                  {t('dashboard.descTemplate')}
                </button>
              ) : (
                <span className="shrink-0 text-caption tabular-nums text-ink-faint">
                  {description.length}/2000
                </span>
              )}
            </div>
            <textarea
              ref={descRef}
              id="new-project-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              maxLength={2000}
              placeholder={t('dashboard.descPlaceholder')}
              className="w-full max-w-full rounded-btn border border-hairline-strong bg-surface-2/50 px-4 py-2.5 text-body text-ink placeholder:text-ink-faint focus:border-accent-focus focus:outline-none focus:ring-2 focus:ring-accent-focus/30"
            />
          </div>

          <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
            <Button type="submit" disabled={!name.trim() || creating}>
              {creating ? t('dashboard.creating') : t('dashboard.create')}
            </Button>
            <Button variant="secondary" onClick={() => void handleLoadSample()} disabled={loadingSample}>
              {loadingSample ? t('dashboard.loadingSample') : t('dashboard.loadSample')}
            </Button>
          </div>
        </form>
      </section>
      {error && <ErrorState message={error} />}

      {pending && pending.top.length > 0 && (
        <section
          aria-labelledby="pending-heading"
          className="overflow-hidden rounded-lg border border-hairline bg-surface-1 shadow-card"
        >
          {/* 同「下一步」面板：标题与列表靠间距分组，不再加一条表头分隔线。 */}
          <div className="px-4 pb-1 pt-4 sm:px-5 sm:pb-1.5">
            <h2 id="pending-heading" className="text-subhead text-ink">
              {t('dashboard.pendingHeading')}
            </h2>
          </div>
          <ul className="divide-y divide-hairline">
            {pending.top.map(({ project, action }) => (
              <li
                key={action.assumption.id}
                className="flex flex-col gap-2 px-4 py-3 transition-colors hover:bg-surface-2/60 sm:flex-row sm:items-center sm:gap-4 sm:px-5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-caption text-ink-faint">{project.name}</p>
                    {/* 跨项目待办也带上「下一步」的错配徽标：同一份 buildNextActions，不改分。 */}
                    {action.evidenceMismatch && (
                      <span
                        className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-caption text-ink"
                        title={t('assumption.evidenceMismatchTitle', {
                          confidence: Math.round((action.assumption.confidence ?? 0) * 100),
                        })}
                      >
                        {t('assumption.evidenceMismatch')}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-body-sm text-ink">
                    {action.assumption.statement}
                  </p>
                </div>
                <Link
                  to={nextActionHref(project.id, action.kind, action.assumption.id)}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-btn border border-hairline bg-surface-1 px-4 text-button text-ink hover:border-hairline-strong hover:bg-surface-2"
                >
                  {t(NEXT_ACTION_CTA_KEY[action.kind])}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {pulse && pulse.projects > 0 && (
        <section
          aria-labelledby="pulse-heading"
          className="rounded-lg border border-hairline bg-surface-1 p-4 shadow-card sm:p-5"
        >
          <h2 id="pulse-heading" className="text-eyebrow text-ink-muted">
            {t('dashboard.pulse.heading')}
          </h2>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-5">
            {[
              { key: 'projects', label: t('dashboard.pulse.projects'), value: pulse.projects, warn: false },
              { key: 'active', label: t('dashboard.pulse.activeProjects'), value: pulse.activeProjects, warn: false },
              { key: 'open', label: t('dashboard.pulse.openAssumptions'), value: pulse.openAssumptions, warn: false },
              { key: 'running', label: t('dashboard.pulse.experimentsRunning'), value: pulse.experimentsRunning, warn: false },
              { key: 'stale', label: t('dashboard.pulse.staleExperiments'), value: pulse.staleExperiments, warn: pulse.staleExperiments > 0 },
            ].map((item) => (
              <div key={item.key} className="min-w-0">
                <dt className="text-caption text-ink-muted">{item.label}</dt>
                <dd className={`mt-0.5 text-headline tabular-nums ${item.warn ? 'text-warning' : 'text-ink'}`}>
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {/*
        Backup health (§7.3): the browser holds the only copy, so a stale (or
        missing) export deserves a nudge that the previous UI never gave.
      */}
      {showBackupReminder && (
        <section
          aria-label={t('dashboard.backupHeading')}
          className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-surface-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
        >
          <p className="text-body-sm text-ink-secondary">
            {data.backupAgeDays === null
              ? t('dashboard.backupNever')
              : t('dashboard.backupStale', { days: data.backupAgeDays })}
          </p>
          <Link
            to="/settings/data-backup"
            className="min-h-11 shrink-0 rounded-btn border border-hairline px-3 py-2 text-center text-caption text-ink hover:border-hairline-strong"
          >
            {t('dashboard.backupCta')}
          </Link>
        </section>
      )}

      {(data.active.length > 0 || data.archived.length > 0) && (
        <section aria-labelledby="projects-heading" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 id="projects-heading" className="text-subhead text-ink">
              {t('dashboard.projectsHeading')}
            </h2>
            {/* 项目少于 4 个时搜索只是噪音，够多了才出现。 */}
            {data.active.length >= 4 && (
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('dashboard.searchPlaceholder')}
                aria-label={t('dashboard.searchPlaceholder')}
                className="min-h-11 w-full rounded-btn border border-hairline-strong bg-surface-1 px-3 text-body-sm text-ink placeholder:text-ink-faint focus:border-accent-focus focus:outline-none sm:w-64"
              />
            )}
          </div>
          {visibleActive.length === 0 && q && (
            <p className="text-body-sm text-ink-faint">{t('dashboard.searchEmpty')}</p>
          )}
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleActive.map((p, index) => (
              <ProjectCard
                key={p.id}
                project={p}
                index={index}
                pendingCount={pending?.countsByProject.get(p.id) ?? 0}
                onRename={openRename}
                onArchive={(project, archived) => void handleArchive(project, archived)}
                onDelete={(id) => void handleSoftDelete(id)}
              />
            ))}
          </ul>
        </section>
      )}

      {data.archived.length > 0 && (
        <details className="rounded-lg border border-hairline bg-surface-1 px-4 py-3 sm:px-5">
          <summary className="min-h-11 cursor-pointer text-eyebrow text-ink-muted">
            {t('dashboard.archivedHeading', { count: data.archived.length })}
          </summary>
          <p className="mt-1 text-caption text-ink-faint">{t('dashboard.archivedNote')}</p>
          <ul className="mt-3 space-y-2">
            {data.archived.map((p) => (
              <li
                key={p.id}
                className="flex flex-col items-start gap-2 rounded-lg border border-hairline bg-surface-2/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <Link to={projectPath(p.id)} className="min-w-0 flex-1 text-body-sm text-ink-secondary hover:text-ink">
                  {p.name}
                  <span className="ml-2 text-caption text-ink-faint">
                    {t('dashboard.updatedAt', { date: p.updatedAt.slice(0, 10) })}
                  </span>
                </Link>
                <Button
                  variant="secondary"
                  aria-label={t('dashboard.unarchiveAria', { name: p.name })}
                  onClick={() => void handleArchive(p, false)}
                >
                  {t('dashboard.unarchive')}
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {data.deleted.length > 0 && (
        <section aria-label={t('dashboard.trash', { count: data.deleted.length })}>
          <h2 className="text-eyebrow text-ink-muted">{t('dashboard.trash', { count: data.deleted.length })}</h2>
          <ul className="mt-3 space-y-2">
            {data.deleted.map((p) => (
              <li
                key={p.id}
                className="flex flex-col items-start gap-2 rounded-lg border border-hairline bg-surface-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <span className="min-w-0 flex-1 text-body-sm text-ink-secondary">
                  {p.name}
                  <span className="ml-2 text-caption text-ink-faint">{t('dashboard.daysLeft', { days: p.daysLeft })}</span>
                </span>
                <span className="flex min-w-0 flex-wrap justify-end gap-2">
                  <Button variant="secondary" onClick={() => void restoreProject(p.id)}>
                    {t('dashboard.restore')}
                  </Button>
                  <Button variant="danger" onClick={() => void handleHardDelete(p.id, p.name)}>
                    {t('dashboard.deleteForever')}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <PluginWidgets slot="dashboard" />

      <Dialog
        open={renameTarget !== null}
        title={t('dashboard.renameTitle')}
        onClose={() => setRenameTarget(null)}
      >
        <form
          onSubmit={(event) => {
            void handleRename(event)
          }}
          className="space-y-3"
        >
          <div>
            <label htmlFor="rename-project-name" className="text-caption text-ink-muted">
              {t('dashboard.nameLabel')}
            </label>
            <input
              id="rename-project-name"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              maxLength={120}
              className={`${inputClass} min-h-11`}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!renameValue.trim() || renaming}>
              {renaming ? t('common.saving') : t('common.save')}
            </Button>
            <Button variant="ghost" onClick={() => setRenameTarget(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      </Dialog>

      <PortfolioReviewDialog open={reviewOpen} onClose={() => setReviewOpen(false)} />
    </div>
  )
}
