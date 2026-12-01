import { Suspense, lazy, useState } from 'react'
import { Link, NavLink, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { projectsRepo } from '@/db/repositories'
import { ErrorState, PageSkeleton, Skeleton } from '@/components/common/states'
import { PROJECT_SECTIONS, SECTION_LABELS, projectPath, resolveSection, type ProjectSection } from '@/app/nav'
import { useT } from '@/lib/i18n'
import { Button } from '@/components/ui/Button'
import { ProjectPackageDialog } from '@/components/project/ProjectPackageDialog'

const Overview = lazy(() => import('@/pages/project/Overview'))
const Assumptions = lazy(() => import('@/pages/project/Assumptions'))
const Experiments = lazy(() => import('@/pages/project/Experiments'))
const Ost = lazy(() => import('@/pages/project/Ost'))
const Report = lazy(() => import('@/pages/project/Report'))
const Decisions = lazy(() => import('@/pages/project/Decisions'))

const SECTION_COMPONENTS: Record<ProjectSection, React.LazyExoticComponent<React.ComponentType<{ projectId: string }>>> = {
  overview: Overview,
  assumptions: Assumptions,
  experiments: Experiments,
  ost: Ost,
  report: Report,
  decisions: Decisions,
}

/**
 * 页面级导航用「下划线」而不是胶囊：胶囊留给面板内的分段控件（矩阵 / 表格），
 * 两种控件长得不一样，用户才知道哪个换页、哪个换视图。
 * `after:-bottom-3` 正好压住 nav 的 12px 内边距，落在分隔线上。
 */
const tabClass = ({ isActive }: { isActive: boolean }) =>
  `relative flex min-h-11 items-center px-3 text-body-sm transition-colors ${
    isActive
      ? 'font-semibold text-ink after:absolute after:inset-x-3 after:-bottom-3 after:h-[2px] after:rounded-full after:bg-accent-ink after:content-[""]'
      : 'text-ink-muted hover:text-ink'
  }`

/**
 * Project workspace: header + 5 flat sections (§3.1). Desktop renders a top
 * rail; mobile renders a fixed bottom tab bar with safe-area padding. An
 * unknown :section falls back to overview content in place — no redirect.
 */
export default function ProjectPage() {
  const t = useT()
  const { projectId, section } = useParams()
  const [packageOpen, setPackageOpen] = useState(false)
  const data = useLiveQuery(async () => {
    const project = projectId ? await projectsRepo.get(projectId) : undefined
    return { project: project ?? null }
  }, [projectId])

  if (data === undefined) {
    return (
      <div>
        <Skeleton className="h-8 w-64" />
        <div className="mt-6">
          <PageSkeleton />
        </div>
      </div>
    )
  }
  if (!data.project || !projectId) {
    return (
      <div className="space-y-4">
        <ErrorState title={t('shell.projectNotFound')} message={t('shell.projectNotFoundDesc')} />
        <Link to="/" className="inline-flex min-h-11 items-center text-body-sm font-semibold text-accent-ink hover:text-accent-ink-hover">
          ← {t('shell.backToProjects')}
        </Link>
      </div>
    )
  }

  const active = resolveSection(section)
  const Section = SECTION_COMPONENTS[active]

  return (
    <div className="pb-24 md:pb-8">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/"
            className="flex min-h-11 shrink-0 items-center rounded-btn px-2 text-body-sm text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink"
            aria-label={t('shell.backToProjects')}
          >
            ←
          </Link>
          <h1 className="min-w-0 text-subhead text-ink sm:text-headline">{data.project.name}</h1>
        </div>
        {projectId && (
          <Button variant="secondary" onClick={() => setPackageOpen(true)}>
            {t('package.dialogTitle')}
          </Button>
        )}
      </div>

      {/* Desktop rail */}
      <nav aria-label={t('nav.sections')} className="mt-5 hidden gap-1 border-b border-hairline pb-3 md:flex">
        {PROJECT_SECTIONS.map((s) => (
          <NavLink key={s} to={projectPath(projectId, s)} className={tabClass}>
            {t(SECTION_LABELS[s])}
          </NavLink>
        ))}
      </nav>

      <div className="mt-6 sm:mt-8">
        <div key={active} className="dc-page-enter">
          <Suspense fallback={<PageSkeleton />}>
            <Section projectId={projectId} />
          </Suspense>
        </div>
      </div>

      {/* Mobile bottom tab bar — 安卓优先；长标签在窄屏可断行，不裁内容 */}
      <nav
        aria-label={t('nav.sections')}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-hairline bg-surface-1 shadow-pop md:hidden"
      >
        <div className="mx-auto grid max-w-6xl grid-cols-6 pb-[max(env(safe-area-inset-bottom),0.375rem)] pt-1">
          {PROJECT_SECTIONS.map((s) => (
            <NavLink
              key={s}
              to={projectPath(projectId, s)}
              className={({ isActive }) =>
                `flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-center text-caption leading-tight ${
                  isActive ? 'font-semibold text-accent-ink' : 'text-ink-muted'
                }`
              }
            >
              {t(SECTION_LABELS[s])}
            </NavLink>
          ))}
        </div>
      </nav>
      {projectId && (
        <ProjectPackageDialog
          projectId={projectId}
          open={packageOpen}
          onClose={() => setPackageOpen(false)}
        />
      )}
    </div>
  )
}
