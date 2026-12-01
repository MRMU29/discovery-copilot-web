import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  createProject,
  deleteProjectCascade,
  listActiveProjects,
  listDeletedProjects,
  renameProject,
  restoreProject,
  setProjectArchived,
  softDeleteProject,
} from '@/services/projects'
import { SAMPLE_PROJECT_NAME, loadSampleProject } from '@/services/sample-project'
import { listAllAssumptions } from '@/services/assumptions'
import { listAllDecisions } from '@/services/decisions'
import { listAllExperiments } from '@/services/experiments'
import { markOnboardingDone } from '@/services/onboarding'
import { getSettings } from '@/services/settings'
import { storageEstimate, type QuotaReport } from '@/db/quota'
import { RETENTION_MS } from '@/lib/limits'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/common/states'
import { projectPath } from '@/app/nav'
import { confirmAction } from '@/lib/confirm'
import {
  NEXT_ACTION_CTA_KEY,
  nextActionHref,
  summarizePending,
  type PendingSummary,
} from '@/lib/next-actions'
import { useT } from '@/lib/i18n'
import { usePointerGlow } from '@/lib/pointer-glow'
import type { Project } from '@/schemas/entities'

const DAY_MS = 24 * 60 * 60 * 1000
/** Nudge when the only copy has not been exported for this long. */
const BACKUP_REMINDER_DAYS = 30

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
          <p className="text-subhead text-ink sm:text-card-title">{project.name}</p>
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
  const [quota, setQuota] = useState<QuotaReport | null>(null)
  const [renameTarget, setRenameTarget] = useState<Project | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [query, setQuery] = useState('')
  const descRef = useRef<HTMLTextAreaElement>(null)

  const data = useLiveQuery(async () => {
    const [projects, deleted, settings] = await Promise.all([
      listActiveProjects(),
      listDeletedProjects(),
      getSettings(),
    ])
    const now = Date.now() // impure call kept out of render (react-hooks/purity)
    return {
      // Archived projects are a reversible filter, so they are split here and
      // never removed from the DB (all their assumptions/OST stay queryable).
      active: projects.filter((p) => p.status !== 'archived'),
      archived: projects.filter((p) => p.status === 'archived'),
      deleted: deleted.map((p) => ({
        ...p,
        daysLeft: Math.max(0, Math.ceil((Date.parse(p.deletedAt!) + RETENTION_MS - now) / DAY_MS)),
      })),
      // Age is derived here (not in render) so the reminder stays pure.
      backupAgeDays: settings.lastBackupAt
        ? Math.floor((now - Date.parse(settings.lastBackupAt)) / DAY_MS)
        : null,
    }
  }, [])

  // 跨项目待办（v0.2.5）：与项目内「下一步」同一套判定，只是在所有项目上跑一遍。
  const pending = useLiveQuery<PendingSummary | undefined>(async () => {
    const [projects, assumptions, experiments, decisions] = await Promise.all([
      listActiveProjects(),
      listAllAssumptions(),
      listAllExperiments(),
      listAllDecisions(),
    ])
    return summarizePending(
      projects
        .filter((p) => p.status !== 'archived')
        .map((p) => ({ id: p.id, name: p.name })),
      assumptions,
      experiments,
      decisions,
    )
  }, [])

  useEffect(() => {
    let alive = true
    storageEstimate()
      .then((q) => {
        if (alive) setQuota(q)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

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
      navigate(projectPath(project.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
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
      (p) => p.name === SAMPLE_PROJECT_NAME,
    )
    if (existing) {
      navigate(projectPath(existing.id))
      return
    }
    setLoadingSample(true)
    setError(null)
    try {
      const refs = await loadSampleProject()
      navigate(projectPath(refs.project.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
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
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  async function handleHardDelete(id: string, name: string) {
    if (!(await confirmAction({ title: t('confirm.deleteTitle'), body: t('dashboard.confirmHardDelete', { name }), tone: 'danger' }))) return
    setError(null)
    try {
      await deleteProjectCascade(id)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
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
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setRenaming(false)
    }
  }

  async function handleArchive(project: Project, archived: boolean) {
    setError(null)
    try {
      await setProjectArchived(project.id, archived)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  if (data === undefined) return <PageSkeleton />

  const totalProjects = data.active.length + data.archived.length
  const q = query.trim().toLowerCase()
  const visibleActive = q
    ? data.active.filter(
        (p) =>
          p.name.toLowerCase().includes(q) || (p.description ?? '').toLowerCase().includes(q),
      )
    : data.active
  const showBackupReminder =
    totalProjects > 0 &&
    (data.backupAgeDays === null || data.backupAgeDays >= BACKUP_REMINDER_DAYS)

  return (
    <div className="space-y-8 sm:space-y-10">
      <header>
        <p className="text-eyebrow text-accent-ink">DISCOVERY COPILOT</p>
        <h1 className="mt-2 text-headline text-ink sm:text-display-md">{t('dashboard.title')}</h1>
        <p className="mt-2 max-w-2xl text-body text-ink-muted sm:text-body-lg">{t('dashboard.subtitle')}</p>
      </header>

      {quota?.low && (
        <div role="status" className="rounded-lg border border-warning/30 bg-tint-yellow px-5 py-3 text-body-sm text-ink">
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
        <div className="border-b border-hairline px-4 py-3.5 sm:px-6 sm:py-4">
          <h2 id="create-project-heading" className="text-subhead text-ink">
            {t('dashboard.formLabel')}
          </h2>
          <p className="mt-1 text-body-sm text-ink-muted">{t('dashboard.formIntro')}</p>
        </div>

        <form onSubmit={handleCreate} className="space-y-5 p-4 sm:p-6">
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
            {name.length === 0 && (
              <p className="mt-1.5 text-caption text-ink-faint">
                <span className="font-medium text-success">{t('common.hintGoodLabel')}</span>
                {t('dashboard.hintNameGood')}
              </p>
            )}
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
                  className="shrink-0 text-caption text-accent-ink underline-offset-2 hover:underline"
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
            {description.length === 0 ? (
              <>
                <p className="mt-1.5 text-caption text-ink-faint">{t('dashboard.descStructure')}</p>
                <p className="mt-1 text-caption text-ink-faint">
                  <span className="font-medium text-success">{t('common.hintGoodLabel')}</span>
                  {t('dashboard.hintDescGood')}
                </p>
              </>
            ) : (
              <p className="mt-1.5 text-caption text-ink-faint">{t('dashboard.descStructure')}</p>
            )}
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
          <div className="px-4 pb-1 pt-4 sm:px-6 sm:pb-1.5">
            <h2 id="pending-heading" className="text-subhead text-ink">
              {t('dashboard.pendingHeading')}
            </h2>
          </div>
          <ul className="divide-y divide-hairline">
            {pending.top.map(({ project, action }) => (
              <li
                key={action.assumption.id}
                className="flex flex-col gap-2 px-4 py-3 transition-colors hover:bg-surface-2/60 sm:flex-row sm:items-center sm:gap-4 sm:px-6"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-caption text-ink-faint">{project.name}</p>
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

      {/*
        Backup health (§7.3): the browser holds the only copy, so a stale (or
        missing) export deserves a nudge that the previous UI never gave.
      */}
      {showBackupReminder && (
        <section
          aria-label={t('dashboard.backupHeading')}
          className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-surface-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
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

      {data.active.length === 0 && data.archived.length === 0 ? (
        <EmptyState
          title={t('dashboard.emptyTitle')}
          description={t('dashboard.emptyDesc')}
        />
      ) : (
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
        <details className="rounded-lg border border-hairline bg-surface-1 px-4 py-3">
          <summary className="min-h-11 cursor-pointer text-eyebrow text-ink-muted">
            {t('dashboard.archivedHeading', { count: data.archived.length })}
          </summary>
          <p className="mt-1 text-caption text-ink-faint">{t('dashboard.archivedNote')}</p>
          <ul className="mt-3 space-y-2">
            {data.archived.map((p) => (
              <li
                key={p.id}
                className="flex flex-col items-start gap-2 rounded-lg border border-hairline bg-surface-2/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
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
                className="flex flex-col items-start gap-2 rounded-lg border border-hairline bg-surface-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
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

      <Dialog
        open={renameTarget !== null}
        title={t('dashboard.renameTitle')}
        onClose={() => setRenameTarget(null)}
      >
        <form onSubmit={handleRename} className="space-y-3">
          <div>
            <label htmlFor="rename-project-name" className="text-caption text-ink-muted">
              {t('dashboard.nameLabel')}
            </label>
            <input
              id="rename-project-name"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              maxLength={120}
              className="mt-1 min-h-11 w-full rounded-btn border border-hairline-strong bg-surface-1 px-3 py-2 text-body text-ink focus:border-accent-focus focus:outline-none"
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
    </div>
  )
}
