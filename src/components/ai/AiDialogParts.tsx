import type { CSSProperties } from 'react'
import { useT } from '@/lib/i18n'
import { Button } from '@/components/ui/Button'
import type { AiEstimate } from './useAiRunFlow'

/**
 * 三个 AI 对话框里逐字重复的四个小块。抽出来只有一个目的：文案与结构
 * 只有一处，改口径不用三个文件一起改。
 */

/** 「当前路由：BYOK / Relay」提示条。 */
export function RouteBanner({ route }: { route: 'byok' | 'relay' }) {
  const t = useT()
  return (
    <p className="rounded-lg border border-hairline bg-surface-2 px-3 py-2 text-caption text-ink-secondary">
      {t('ai.dialog.currentRoute')}
      {route === 'byok' ? t('ai.dialog.routeByok') : t('ai.dialog.routeRelay')}
    </p>
  )
}

/**
 * 5×5 点阵的对角波。替代原来的转圈 spinner：
 * 转圈说不出「在生成」，点阵的波纹更像「有东西正在算」。
 * 纯 CSS 延迟（逐点 --dc-delay），没有 canvas、没有定时器；
 * reduced-motion 下退化成一组静止的半透明点，仍然占位、不塌陷。
 */
function ThinkingDots() {
  return (
    <span aria-hidden="true" className="dc-dots">
      {Array.from({ length: 25 }, (_, index) => (
        <span
          key={index}
          style={
            {
              '--dc-delay': `${(Math.floor(index / 5) + (index % 5)) * 55}ms`,
            } as CSSProperties
          }
        />
      ))}
    </span>
  )
}

/** 请求进行中：点阵 + 任务名 + 输入预估 + 取消。 */
export function RunStatus({
  label,
  estimate,
  onCancel,
}: {
  label: string
  estimate: AiEstimate | null
  onCancel: () => void
}) {
  const t = useT()
  return (
    <div className="flex flex-col items-center gap-4 py-10" role="status">
      <ThinkingDots />
      <p className="text-body-sm text-ink-secondary">{label}</p>
      {estimate && (
        <p className="text-caption text-ink-faint">
          {t('ai.dialog.estimateLine', {
            tokens: estimate.inputTokens,
            usd:
              estimate.usd != null
                ? t('ai.dialog.estimateUsd', { usd: estimate.usd.toFixed(4) })
                : t('ai.dialog.estimateUnknown'),
          })}
          <span className="ml-1">{t('settings.aiProvider.usagePricingNote')}</span>
        </p>
      )}
      <Button variant="secondary" onClick={onCancel}>
        {t('common.cancel')}
      </Button>
    </div>
  )
}

/** 预算熔断：说明 + 「继续（已知情）」；返回值由调用方带 budgetConfirmed=true 重跑。 */
export function BudgetNotice({
  message,
  onContinue,
}: {
  message: string | null
  onContinue: () => void
}) {
  const t = useT()
  // live region 常驻：没有预算提示时保留空容器（sr-only 不占布局），填入内容时同一节点被播报。
  return (
    <div role="alert" className={message ? 'rounded-lg border border-warning/40 bg-warning/10 p-3' : 'sr-only'}>
      {message && (
        <>
          <p className="text-body-sm text-ink">{message}</p>
          <Button className="mt-2" variant="secondary" onClick={onContinue}>
            {t('ai.dialog.continueBudget')}
          </Button>
        </>
      )}
    </div>
  )
}

/** 通用错误行；没有错误时也保留 role=alert 空容器（sr-only，不撑布局），便于屏幕阅读器播报。 */
export function ErrorLine({ message }: { message: string | null }) {
  return (
    <p role="alert" className={message ? 'text-body-sm text-danger' : 'sr-only'}>
      {message ?? ''}
    </p>
  )
}
