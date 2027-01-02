import { Link } from 'react-router-dom'
import { ASSUMPTION_TYPE_META } from '@/lib/assumption-meta'
import {
  NEXT_ACTION_CTA_KEY,
  NEXT_ACTION_REASON_KEY,
  nextActionHref,
  type NextAction,
} from '@/lib/next-actions'
import { useT } from '@/lib/i18n'

/**
 * 项目总览的「下一步」：按优先分排出最该动的假设，每行给一个直达动作。
 * 纯展示 —— 排序与判定在 lib/next-actions 里，单测钉住。
 */

export function NextActions({ projectId, actions }: { projectId: string; actions: NextAction[] }) {
  const t = useT()

  return (
    <section
      aria-labelledby="next-actions-heading"
      className="overflow-hidden rounded-lg border border-hairline bg-surface-1 shadow-card"
    >
      {/* 标题下不画分隔线：行之间已经有分隔线，再加一条会把面板切成「表头 + 表体」，
          像后台表格。靠间距把标题和第一行分开就够了（§8.5 能用间距就别用线）。 */}
      <div className="px-4 pb-1 pt-4 sm:px-5 sm:pb-1.5">
        <h2 id="next-actions-heading" className="text-subhead text-ink">
          {t('next.title')}
        </h2>
      </div>
      <ul className="divide-y divide-hairline">
        {actions.map(({ kind, assumption, experiment, evidenceMismatch }, index) => {
          const type = ASSUMPTION_TYPE_META[assumption.type]
          const reason = t(NEXT_ACTION_REASON_KEY[kind])
          const outcome = experiment?.outcome ? t(`experiments.outcome.${experiment.outcome}`) : null
          return (
            <li
              key={assumption.id}
              className="flex flex-col gap-3 px-4 py-4 transition-colors hover:bg-surface-2/60 sm:flex-row sm:items-center sm:gap-5 sm:px-5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-caption text-ink-faint">
                  <span className={`rounded-full px-2 py-0.5 text-caption ${type.badgeClass}`}>
                    {t(type.labelKey)}
                  </span>
                  <span className="tabular-nums">
                    {t('assumption.priorityScore')} {assumption.priorityScore.toFixed(2)}
                  </span>
                  <span aria-hidden>·</span>
                  <span>
                    {reason}
                    {outcome ? `（${outcome}）` : ''}
                  </span>
                  {/* 与假设卡同一枚徽标：只显示，不改优先分与排序。 */}
                  {evidenceMismatch && (
                    <span
                      className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-caption text-ink"
                      title={t('assumption.evidenceMismatchTitle', {
                        confidence: Math.round((assumption.confidence ?? 0) * 100),
                      })}
                    >
                      {t('assumption.evidenceMismatch')}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 line-clamp-2 text-body-sm text-ink">{assumption.statement}</p>
              </div>
              <Link
                to={nextActionHref(projectId, kind, assumption.id)}
                className={
                  index === 0
                    ? 'inline-flex min-h-11 shrink-0 items-center justify-center rounded-btn bg-accent px-4 text-button text-white shadow-xs hover:bg-accent-hover'
                    : 'inline-flex min-h-11 shrink-0 items-center justify-center rounded-btn border border-hairline bg-surface-1 px-4 text-button text-ink hover:border-hairline-strong hover:bg-surface-2'
                }
              >
                {t(NEXT_ACTION_CTA_KEY[kind])}
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
