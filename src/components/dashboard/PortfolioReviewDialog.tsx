import { describeError } from '@/lib/errors'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Skeleton } from '@/components/common/states'
import { downloadFile } from '@/lib/download'
import { useT } from '@/lib/i18n'
import {
  DEFAULT_PORTFOLIO_REVIEW_DAYS,
  PORTFOLIO_REVIEW_WINDOWS,
  formatAssumptionActivity,
  formatDecisionActivity,
  formatExperimentActivity,
  formatReportActivity,
  portfolioReviewFileName,
  portfolioReviewHasContent,
  renderPortfolioReviewHtml,
  renderPortfolioReviewMarkdown,
  type PortfolioReview,
  type PortfolioReviewDays,
} from '@/lib/portfolio-review'
import { loadBrandLogoDataUrl } from '@/lib/report-export'
import { loadPortfolioReview } from '@/services/portfolio-review'

const WINDOW_LABEL_KEYS: Record<PortfolioReviewDays, string> = {
  7: 'portfolioReview.window7',
  30: 'portfolioReview.window30',
  90: 'portfolioReview.window90',
}

function formatUsd(usd: number): string {
  return `$${usd.toFixed(4)}`
}

/**
 * 跨项目阶段复盘（工作台）：选时间窗 → 预览各项目发现活动 → 导出自包含
 * Markdown / HTML。数据装载走 `@/services/portfolio-review`，聚合交给纯函数；
 * 本组件只负责状态、时间窗切换与下载（不联网，HTML 内联全部样式）。
 */
export function PortfolioReviewDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT()
  const [days, setDays] = useState<PortfolioReviewDays>(DEFAULT_PORTFOLIO_REVIEW_DAYS)
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ key: string; review: PortfolioReview } | null>(null)
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null)
  const [busy, setBusy] = useState<'md' | 'html' | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)

  // 请求键：换时间窗或点「重试」都会得到新键 → 旧结果 / 旧错误自动不再匹配，无需在 effect 里同步 setState。
  const requestKey = `${days}:${attempt}`
  const review = result?.key === requestKey ? result.review : null
  const error = failure?.key === requestKey ? failure.message : null
  const loading = open && review === null && error === null
  const canExport = review !== null && portfolioReviewHasContent(review)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    const key = `${days}:${attempt}`
    loadPortfolioReview(days)
      .then((next) => {
        if (!cancelled) setResult({ key, review: next })
      })
      .catch((err: unknown) => {
        if (!cancelled) setFailure({ key, message: describeError(err) })
      })
    return () => {
      cancelled = true
    }
  }, [open, days, attempt])

  function selectWindow(next: PortfolioReviewDays) {
    setExportError(null)
    setDays(next)
  }

  async function handleExport(kind: 'md' | 'html') {
    if (!review || !canExport || busy !== null) return
    setBusy(kind)
    setExportError(null)
    try {
      const stamp = new Date(review.generatedAt)
      if (kind === 'md') {
        downloadFile(
          portfolioReviewFileName(review.days, 'md', stamp),
          renderPortfolioReviewMarkdown(review),
          'text/markdown;charset=utf-8',
        )
      } else {
        // 品牌图标是本机打包的静态资源（内联为 data URL），HTML 仍保持完全自包含。
        const logo = await loadBrandLogoDataUrl()
        downloadFile(
          portfolioReviewFileName(review.days, 'html', stamp),
          renderPortfolioReviewHtml(review, logo),
          'text/html;charset=utf-8',
        )
      }
    } catch (err) {
      setExportError(t('portfolioReview.exportError', { message: describeError(err, t) }))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open={open} title={t('portfolioReview.dialogTitle')} onClose={onClose} size="lg">
      <div className="space-y-4">
        <p className="text-body-sm text-ink-secondary">{t('portfolioReview.intro')}</p>

        <div
          role="group"
          aria-label={t('portfolioReview.windowLabel')}
          className="flex rounded-btn border border-hairline-strong p-0.5"
        >
          {PORTFOLIO_REVIEW_WINDOWS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={days === value}
              onClick={() => selectWindow(value)}
              className={`min-h-11 flex-1 rounded-btn px-2 text-caption transition-colors ${
                days === value ? 'bg-accent text-white' : 'text-ink-secondary hover:text-ink'
              }`}
            >
              {t(WINDOW_LABEL_KEYS[value])}
            </button>
          ))}
        </div>

        {loading && (
          <div role="status" className="space-y-2">
            <p className="text-body-sm text-ink-muted">{t('portfolioReview.loading')}</p>
            <Skeleton className="h-20" />
            <Skeleton className="h-16" />
          </div>
        )}

        {error !== null && (
          <div role="alert" className="space-y-2 rounded-lg border border-danger/30 bg-danger/5 px-3 py-3">
            <p className="text-body-sm text-danger">{t('portfolioReview.loadError', { message: error })}</p>
            <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
              {t('portfolioReview.retry')}
            </Button>
          </div>
        )}

        {review !== null && (
          <>
            {!portfolioReviewHasContent(review) ? (
              <p className="rounded-lg border border-hairline bg-surface-2/40 px-3 py-4 text-body-sm text-ink-muted">
                {t('portfolioReview.empty')}
              </p>
            ) : (
              <>
                <section
                  aria-label={t('portfolioReview.summaryHeading')}
                  className="rounded-lg border border-hairline bg-surface-2/40 p-3 sm:p-4"
                >
                  <h3 className="text-eyebrow text-ink-muted">{t('portfolioReview.summaryHeading')}</h3>
                  <dl className="mt-2 grid gap-x-4 gap-y-1 text-caption sm:grid-cols-2">
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="shrink-0 text-ink-muted">{t('portfolioReview.activeProjects')}</dt>
                      <dd className="min-w-0 break-words tabular-nums text-ink">{review.projects.length}</dd>
                    </div>
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="shrink-0 text-ink-muted">{t('portfolioReview.idleProjects')}</dt>
                      <dd className="min-w-0 break-words tabular-nums text-ink">{review.idleProjectCount}</dd>
                    </div>
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="shrink-0 text-ink-muted">{t('portfolioReview.assumptionLabel')}</dt>
                      <dd className="min-w-0 break-words tabular-nums text-ink-secondary">
                        {formatAssumptionActivity(review.totals)}
                      </dd>
                    </div>
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="shrink-0 text-ink-muted">{t('portfolioReview.experimentLabel')}</dt>
                      <dd className="min-w-0 break-words tabular-nums text-ink-secondary">
                        {formatExperimentActivity(review.totals)}
                      </dd>
                    </div>
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="shrink-0 text-ink-muted">{t('portfolioReview.decisionLabel')}</dt>
                      <dd className="min-w-0 break-words tabular-nums text-ink-secondary">
                        {formatDecisionActivity(review.totals)}
                      </dd>
                    </div>
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="shrink-0 text-ink-muted">{t('portfolioReview.reportLabel')}</dt>
                      <dd className="min-w-0 break-words tabular-nums text-ink-secondary">
                        {formatReportActivity(review.totals)}
                      </dd>
                    </div>
                    {review.usage && (
                      <>
                        <div className="flex flex-wrap gap-x-2">
                          <dt className="shrink-0 text-ink-muted">{t('portfolioReview.usageRequests')}</dt>
                          <dd className="min-w-0 break-words tabular-nums text-ink-secondary">
                            {review.usage.requestCount}
                          </dd>
                        </div>
                        <div className="flex flex-wrap gap-x-2">
                          <dt className="shrink-0 text-ink-muted">{t('portfolioReview.usageUsd')}</dt>
                          <dd className="min-w-0 break-words tabular-nums text-ink-secondary">
                            {formatUsd(review.usage.estimatedUsd)}
                          </dd>
                        </div>
                      </>
                    )}
                  </dl>
                </section>

                <section aria-label={t('portfolioReview.projectsHeading')} className="space-y-2">
                  <h3 className="text-eyebrow text-ink-muted">{t('portfolioReview.projectsHeading')}</h3>
                  {review.projects.length === 0 ? (
                    <p className="text-body-sm text-ink-faint">{t('portfolioReview.docNoActivity')}</p>
                  ) : (
                    <ul className="divide-y divide-hairline rounded-lg border border-hairline bg-surface-1">
                      {review.projects.map((project) => (
                        <li key={project.projectId} className="space-y-1.5 px-3 py-3 sm:px-4">
                          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                            <p className="min-w-0 break-words text-body-sm font-semibold text-ink">
                              {project.projectName}
                            </p>
                            <span className="shrink-0 rounded-full border border-hairline bg-surface-2 px-2 py-0.5 text-caption tabular-nums text-ink-secondary">
                              {t('portfolioReview.activityTotal')} {project.totalActivity}
                            </span>
                          </div>
                          <dl className="grid gap-x-4 gap-y-1 text-caption sm:grid-cols-2">
                            <div className="flex flex-wrap gap-x-1.5">
                              <dt className="shrink-0 text-ink-muted">{t('portfolioReview.assumptionLabel')}</dt>
                              <dd className="min-w-0 break-words tabular-nums text-ink-secondary">
                                {formatAssumptionActivity(project)}
                              </dd>
                            </div>
                            <div className="flex flex-wrap gap-x-1.5">
                              <dt className="shrink-0 text-ink-muted">{t('portfolioReview.experimentLabel')}</dt>
                              <dd className="min-w-0 break-words tabular-nums text-ink-secondary">
                                {formatExperimentActivity(project)}
                              </dd>
                            </div>
                            <div className="flex flex-wrap gap-x-1.5">
                              <dt className="shrink-0 text-ink-muted">{t('portfolioReview.decisionLabel')}</dt>
                              <dd className="min-w-0 break-words tabular-nums text-ink-secondary">
                                {formatDecisionActivity(project)}
                              </dd>
                            </div>
                            <div className="flex flex-wrap gap-x-1.5">
                              <dt className="shrink-0 text-ink-muted">{t('portfolioReview.reportLabel')}</dt>
                              <dd className="min-w-0 break-words tabular-nums text-ink-secondary">
                                {formatReportActivity(project)}
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}

            {review.idleProjectCount > 0 && (
              <p className="text-caption text-ink-faint">
                {t('portfolioReview.idleNote', { count: review.idleProjectCount })}
              </p>
            )}
          </>
        )}

        <div className="space-y-2 border-t border-hairline pt-3">
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void handleExport('md')} disabled={!canExport || busy !== null}>
              {busy === 'md' ? t('portfolioReview.exporting') : t('portfolioReview.exportMarkdown')}
            </Button>
            <Button variant="secondary" onClick={() => void handleExport('html')} disabled={!canExport || busy !== null}>
              {busy === 'html' ? t('portfolioReview.exporting') : t('portfolioReview.exportHtml')}
            </Button>
          </div>
          {review !== null && !canExport && (
            <p className="text-caption text-ink-faint">{t('portfolioReview.exportDisabledHint')}</p>
          )}
          {exportError !== null && (
            <p role="alert" className="text-body-sm text-danger">
              {exportError}
            </p>
          )}
        </div>
      </div>
    </Dialog>
  )
}
