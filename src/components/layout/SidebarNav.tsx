import { Link, NavLink, useLocation } from 'react-router-dom'
import { SETTINGS_PATHS, projectPath } from '@/lib/routes'
import { GridIcon, SettingsIcon } from '@/components/ui/icons'
import { useT } from '@/lib/i18n'

export interface SidebarProject {
  id: string
  name: string
}

/**
 * 左侧导航（桌面固定栏与窄屏抽屉共用同一套结构）。
 *
 * 分两组：项目、设置。项目组里「全部项目」是工作台入口，下面直接列出当前项目——
 * 侧栏原来只有两条链接、下面一大片空白，看着像没做完；列出项目之后它才像个工作区，
 * 也省掉了「回首页 → 找项目 → 再进去」。
 *
 * 两个约束：
 * - 二级项前面留一个与图标等宽的占位，文字才能和一级项对齐（不靠手调 padding）。
 * - 项目组独立滚动、设置组固定在下沿：项目再多，设置也不该被挤出视口。
 */
export function SidebarNav({
  projects,
  onNavigate,
  dense = false,
}: {
  projects: SidebarProject[]
  /** 抽屉里点了要收起，桌面栏不需要。 */
  onNavigate?: () => void
  /** 抽屉里正文 16px，桌面栏 14px。 */
  dense?: boolean
}) {
  const t = useT()
  const { pathname } = useLocation()
  const rowClass = (active: boolean) =>
    `flex min-h-11 items-center gap-3 rounded-btn px-3 ${dense ? 'text-body' : 'text-body-sm'} transition-colors ${
      active ? 'bg-accent-soft font-semibold text-accent-ink' : 'text-ink-muted hover:bg-surface-2 hover:text-ink'
    }`
  // 只用 /project/<id> 前缀比对：projectPath 会补上默认 section，
  // 拿它做前缀会在「假设 / 实验」等子页匹配不上。
  const isCurrent = (id: string) => pathname.startsWith(`/project/${id}`)
  // 设置是个分区而不是单个路由：六个子页里都该高亮，所以按前缀判，不用 NavLink 的精确匹配。
  const inSettings = pathname.startsWith('/settings')

  return (
    <nav aria-label={t('nav.sections')} className="flex min-h-0 flex-1 flex-col p-3">
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        <p className="px-3 pb-1 text-eyebrow text-ink-faint">{t('shell.groupProjects')}</p>
        <NavLink to="/" end onClick={onNavigate} className={({ isActive }) => `${rowClass(isActive)} dc-nav-link`}>
          <GridIcon size={18} />
          <span className="min-w-0 flex-1 truncate">{t('shell.allProjects')}</span>
        </NavLink>
        {projects.map((project) => (
          <Link
            key={project.id}
            to={projectPath(project.id)}
            onClick={onNavigate}
            title={project.name}
            aria-current={isCurrent(project.id) ? 'page' : undefined}
            className={rowClass(isCurrent(project.id))}
          >
            <span className="size-[18px] shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{project.name}</span>
          </Link>
        ))}
      </div>

      {/* 设置不另起分组标题：这一组只有「设置」一行，标题会和它重字。
          一条分隔线已经说明「下面是另一个区」，项目那组的标题则真的在标一列东西。 */}
      <div className="mt-3 flex shrink-0 flex-col gap-0.5 border-t border-hairline pt-3">
        <Link
          to={SETTINGS_PATHS.aiProvider}
          onClick={onNavigate}
          aria-current={inSettings ? 'page' : undefined}
          className={`${rowClass(inSettings)} dc-nav-link`}
        >
          <SettingsIcon size={18} />
          <span className="min-w-0 flex-1 truncate">{t('shell.settings')}</span>
        </Link>
      </div>
    </nav>
  )
}
