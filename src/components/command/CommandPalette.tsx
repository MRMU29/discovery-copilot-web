import { describeError } from '@/lib/errors'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAllAssumptions, useActiveProjects } from '@/app/hooks/useProjects'
import { useProjectBriefStats } from '@/app/hooks/useProjectBriefStats'
import { usePluginCommands } from '@/app/hooks/usePlugins'
import type { CommandBuiltin } from '@/schemas/plugin'
import { Dialog } from '@/components/ui/Dialog'
import { projectPath, type ProjectSection } from '@/lib/routes'
import { buildProjectBrief } from '@/lib/project-brief'
import { downloadFile } from '@/lib/download'
import { nowIso, todayLocalIso } from '@/lib/clock'
import { useT } from '@/lib/i18n'
import { assertDcopilotExportFits, buildDcopilotFile, dcopilotFileName, serializeDcopilotFile } from '@/services/backup'
import { updateSettings } from '@/services/settings'
import { inputBare } from '@/components/ui/field'

interface PaletteItem {
  id: string
  label: string
  hint?: string
  disabled?: boolean
  run: () => void | Promise<void>
}

/**
 * ⌘/Ctrl+K command palette (§v0.2.4). Actions are deliberately few and local:
 * navigation, one creation shortcut, a backup export and the theme toggle. It
 * reuses Dialog for focus trapping; the search box gets first focus via
 * `initialFocus` so typing works immediately.
 */
export function CommandPalette({
  onClose,
  onShowShortcuts,
}: {
  onClose: () => void
  /** 传了才出现「键盘快捷键」动作（工作台全局持有对话框，面板只负责触发）。 */
  onShowShortcuts?: () => void
}) {
  const t = useT()
  const navigate = useNavigate()
  const location = useLocation()
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  /** 动作失败（例如导出超过 20 MB 上限）时留在面板里显示原因，不静默关掉。 */
  const [error, setError] = useState<string | null>(null)
  /**
   * 选中背景是一块会滑动的方块，而不是每行自己变色：
   * 位置与高度在这里量（只认像素），滑动交给 CSS 的 transform/height 过渡。
   * `instant` 用于首次出现和「结果集换了」的场合——那两种情况下滑过去只会误导。
   */
  const [mark, setMark] = useState<{ top: number; height: number; instant: boolean } | null>(null)
  const lastCount = useRef<number | null>(null)

  const projectRows = useActiveProjects()
  const assumptionRows = useAllAssumptions()
  const projectId = /^\/project\/([^/]+)/.exec(location.pathname)?.[1] ?? null
  const currentProject = (projectRows ?? []).find((project) => project.id === projectId)
  const briefStats = useProjectBriefStats(projectId ?? undefined)

  /** 三个内置动作的唯一实现：面板内置条目与插件 `builtin` 命令共用。 */
  const runBuiltinAction = useCallback(
    async (name: CommandBuiltin): Promise<void> => {
      switch (name) {
        case 'new-assumption':
          if (projectId) void navigate(`${projectPath(projectId, 'assumptions')}?new=assumption`)
          return
        case 'export-backup': {
          const file = await buildDcopilotFile('all')
          assertDcopilotExportFits(file)
          downloadFile(dcopilotFileName(t('dashboard.title')), serializeDcopilotFile(file), 'application/json')
          await updateSettings({ lastBackupAt: nowIso() }).catch(() => undefined)
          return
        }
        case 'toggle-theme': {
          const dark = document.documentElement.dataset.theme === 'dark'
          await updateSettings({ theme: dark ? 'light' : 'dark' })
          return
        }
      }
    },
    [navigate, projectId, t],
  )

  const copyText = useCallback(async (text: string) => {
    await navigator.clipboard.writeText(text)
  }, [])

  const pluginCommands = usePluginCommands({
    projectId,
    projectName: currentProject?.name,
    projectDescription: currentProject?.description,
    today: nowIso().slice(0, 10),
    navigate: (to) => {
      void navigate(to)
    },
    runBuiltin: runBuiltinAction,
    copy: copyText,
  })

  const q = query.trim().toLowerCase()
  const items = useMemo<PaletteItem[]>(() => {
    const actions: PaletteItem[] = [
      {
        id: 'new-assumption',
        label: t('palette.newAssumption'),
        hint: projectId ? undefined : t('palette.needProject'),
        disabled: !projectId,
        run: () => runBuiltinAction('new-assumption'),
      },
      {
        id: 'export-backup',
        label: t('palette.exportBackup'),
        run: () => runBuiltinAction('export-backup'),
      },
      {
        id: 'toggle-theme',
        label: t('palette.toggleTheme'),
        run: () => runBuiltinAction('toggle-theme'),
      },
      ...(onShowShortcuts
        ? [{ id: 'shortcuts', label: t('palette.shortcuts'), run: onShowShortcuts }]
        : []),
    ]

    const projectSections: ProjectSection[] = ['assumptions', 'experiments', 'ost', 'report', 'decisions']
    const contextItems: PaletteItem[] = projectId
      ? [
          ...projectSections.map((section) => ({
            id: `go-${section}`,
            label: t('palette.goToSection', { section: t(`nav.section.${section}`) }),
            hint: t('palette.sectionHint'),
            run: () => navigate(projectPath(projectId, section)),
          })),
          ...(currentProject && briefStats
            ? [
                {
                  id: 'copy-brief',
                  label: t('palette.copyBrief'),
                  hint: t('palette.copyBriefHint'),
                  run: () => {
                    const text = buildProjectBrief({
                      project: currentProject,
                      today: todayLocalIso(),
                      ...briefStats,
                    })
                    if (!navigator.clipboard) return
                    return navigator.clipboard.writeText(text).catch(() => undefined)
                  },
                },
              ]
            : []),
        ]
      : []

    const projectItems: PaletteItem[] = [...(projectRows ?? [])]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((project) => ({
        id: `project-${project.id}`,
        label: project.name,
        hint: t('palette.projectHint'),
        run: () => navigate(projectPath(project.id)),
      }))

    // 空查询不列假设：几百条会淹掉动作和项目。输入后才搜，最多 5 条。
    const projectNameById = new Map((projectRows ?? []).map((p) => [p.id, p.name] as const))
    const assumptionItems: PaletteItem[] = q
      ? (assumptionRows ?? [])
          .filter((a) => a.status !== 'archived' && a.statement.toLowerCase().includes(q))
          .slice(0, 5)
          .map((a) => ({
            id: `assumption-${a.id}`,
            label: a.statement,
            hint: projectNameById.get(a.projectId) ?? t('palette.assumptionHint'),
            run: () => navigate(`${projectPath(a.projectId, 'assumptions')}?focus=${a.id}`),
          }))
      : []

    if (!q) return [...actions, ...contextItems, ...projectItems.slice(0, 5)]
    return [...actions, ...contextItems, ...projectItems, ...assumptionItems].filter((item) =>
      item.label.toLowerCase().includes(q),
    )
  }, [
    navigate,
    projectId,
    projectRows,
    assumptionRows,
    q,
    t,
    onShowShortcuts,
    runBuiltinAction,
    currentProject,
    briefStats,
  ])

  const allItems = useMemo<PaletteItem[]>(
    () => [...items, ...pluginCommands],
    [items, pluginCommands],
  )
  const visibleItems = useMemo(
    () =>
      !q
        ? allItems
        : allItems.filter(
            (item) => item.label.toLowerCase().includes(q) || (item.hint ?? '').toLowerCase().includes(q),
          ),
    [allItems, q],
  )

  const clamped = Math.min(active, Math.max(0, visibleItems.length - 1))

  // 量选中行 → 写进 mark。放在 layout 阶段，避免先画一帧「没有高亮」再补。
  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    const row = list.querySelectorAll<HTMLElement>('[data-palette-row]')[clamped]
    if (!row) {
      setMark(null)
      lastCount.current = visibleItems.length
      return
    }
    const instant = lastCount.current !== visibleItems.length
    lastCount.current = visibleItems.length
    setMark({ top: row.offsetTop, height: row.offsetHeight, instant })
    // 键盘走到列表外时要跟过去；block:'nearest' 保证只在必要时滚。
    if (typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'nearest' })
  }, [clamped, visibleItems.length])

  async function activate(item: PaletteItem | undefined) {
    if (!item || item.disabled) return
    setError(null)
    try {
      await item.run()
      onClose()
    } catch (err) {
      setError(describeError(err, t))
    }
  }

  /** Enter on a disabled row falls through to the first usable one (e.g. project results). */
  function activateAt(index: number) {
    const item = visibleItems[index]
    void activate(item && !item.disabled ? item : visibleItems.find((candidate) => !candidate.disabled))
  }

  function moveActive(step: 1 | -1) {
    for (let offset = 1; offset <= visibleItems.length; offset += 1) {
      const next = (clamped + step * offset + visibleItems.length * offset) % visibleItems.length
      if (!visibleItems[next]?.disabled) {
        setActive(next)
        return
      }
    }
  }

  return (
    <Dialog open title={t('palette.title')} onClose={onClose} initialFocus={searchRef}>
      <div className="space-y-3">
        <input
          ref={searchRef}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              moveActive(1)
            } else if (event.key === 'ArrowUp') {
              event.preventDefault()
              moveActive(-1)
            } else if (event.key === 'Enter') {
              event.preventDefault()
              activateAt(clamped)
            }
          }}
          placeholder={t('palette.placeholder')}
          aria-label={t('palette.placeholder')}
          // 焦点始终在输入框上，所以选中项必须通过 activedescendant 告诉
          // 屏幕阅读器——只靠 aria-selected 的话，读屏用户按 ↑↓ 听不到变化。
          // （activedescendant 在 textbox 角色上本就受支持，不必改成 combobox。）
          aria-activedescendant={visibleItems.length > 0 ? `palette-option-${visibleItems[clamped]?.id ?? ''}` : undefined}
          aria-controls="palette-listbox"
          className={inputBare}
        />

        {visibleItems.length === 0 ? (
          <p className="px-1 py-6 text-center text-body-sm text-ink-faint">{t('palette.empty')}</p>
        ) : (
          <ul
            ref={listRef}
            id="palette-listbox"
            role="listbox"
            aria-label={t('palette.title')}
            // gap 而不是 space-y：滑动高亮是绝对定位的插队元素，margin 会给它让位。
            className="relative flex max-h-80 flex-col gap-1 overflow-auto"
          >
            {mark && (
              <span
                aria-hidden="true"
                className="dc-palette-mark"
                data-ready="true"
                data-instant={mark.instant ? 'true' : 'false'}
                style={{ top: 0, height: mark.height, transform: `translateY(${mark.top}px)` }}
              />
            )}
            {visibleItems.map((item, index) => (
              <li
                key={item.id}
                id={`palette-option-${item.id}`}
                role="option"
                aria-selected={index === clamped}
                data-palette-row=""
                className="relative"
              >
                <button
                  type="button"
                  disabled={item.disabled}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => void activate(item)}
                  className={`flex min-h-11 w-full items-center gap-3 rounded-btn px-3 text-left text-body-sm transition-colors ${
                    index === clamped ? 'text-accent-ink' : 'text-ink hover:bg-surface-2'
                  } ${item.disabled ? 'cursor-not-allowed opacity-50' : ''}`}
                >
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.hint && <span className="shrink-0 text-caption text-ink-faint">{item.hint}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}

        {error && (
          <p role="alert" className="text-body-sm text-danger">
            {error}
          </p>
        )}

        <p className="text-caption text-ink-faint">{t('palette.footerHint')}</p>
      </div>
    </Dialog>
  )
}
