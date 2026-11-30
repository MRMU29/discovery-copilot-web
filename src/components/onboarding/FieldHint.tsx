import { useState } from 'react'
import { HelpCircleIcon } from '@/components/ui/icons'
import { useT } from '@/lib/i18n'

interface FieldHintProps {
  /** 字段名，用于无障碍标签。 */
  field: string
  good: string
  bad: string
  /**
   * true = 引导未读，默认展开并带「知道了，不再提示」；
   * false = 已读，仅保留问号，点击仍可查看（不打扰状态）。
   */
  highlighted?: boolean
  /** 用户点「知道了」后回调（调用方 markOnboardingDone('fieldHints')）。 */
  onRead?: () => void
}

/**
 * 字段级填写引导（新手指引第二层）：问号展开好/坏例子对比。首次出现默认
 * 展开，读完或提交成功后折叠为纯问号——任何状态下都不阻断填写。
 * 所有开关在窄屏都保持 ≥44px 触控区（视觉尺寸不变，仅放大点击区）。
 */
export function FieldHint({ field, good, bad, highlighted = false, onRead }: FieldHintProps) {
  const t = useT()
  // 展开态默认跟随 highlighted（引导未读）。本地点过「展开/收起」后以手动值为准；
  // highlighted 从 true 掉到 false 时（任一实例点了「知道了」）其余实例自动收起——
  // 之前把初始值拷进 state，同页第二个引导面板永远不会跟着关。
  const [manual, setManual] = useState<boolean | null>(null)
  const expanded = manual ?? highlighted

  if (!expanded) {
    return (
      <button
        type="button"
        aria-label={t('common.hintExpandAria', { field })}
        aria-expanded={false}
        onClick={() => setManual(true)}
        className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-ink-faint hover:bg-surface-2 hover:text-ink"
      >
        <HelpCircleIcon size={16} />
      </button>
    )
  }

  return (
    <div className="w-full min-w-0 rounded-lg border border-hairline bg-surface-2 p-3 text-caption">
      <div className="flex items-center gap-1.5 text-ink-secondary">
        <HelpCircleIcon size={14} />
        <span className="font-medium">{t('common.hintTitle', { field })}</span>
        <button
          type="button"
          aria-label={t('common.hintCollapseAria', { field })}
          onClick={() => setManual(false)}
          className="ml-auto min-h-11 rounded-btn px-3 text-caption text-ink-faint hover:text-ink"
        >
          {t('common.hintCollapse')}
        </button>
      </div>
      <p className="mt-1.5 text-success">
        <span className="font-medium">{t('common.hintGoodLabel')}</span>
        {good}
      </p>
      <p className="mt-1 text-danger">
        <span className="font-medium">{t('common.hintBadLabel')}</span>
        {bad}
      </p>
      {highlighted && (
        <button
          type="button"
          onClick={() => {
            setManual(false)
            onRead?.()
          }}
          className="mt-2 min-h-11 rounded-btn bg-surface-3 px-3 text-caption text-ink hover:bg-surface-4"
        >
          {t('common.hintAck')}
        </button>
      )}
    </div>
  )
}
