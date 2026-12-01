/**
 * 表单控件的共用类（v0.2.7）。
 *
 * 为什么集中：同一串 Tailwind 类曾在本仓 6 个文件里各抄一份，改一处漏五处；
 * 而三个内联下拉有三种写法（两种少了 focus 环），键盘走一遍才看得出不一致。
 * 这里只放「形状」，间距（mt-1 / w-full）由调用处按上下文补。
 */

/** 文本输入：占满一行、40px 高，跟标签的 mt-1 配套。 */
export const inputClass =
  'mt-1 w-full rounded-btn border border-hairline-strong bg-surface-1 px-3 py-2 text-body text-ink placeholder:text-ink-faint focus:border-accent-focus focus:outline-none'

/** 内联下拉：筛选条、节点表单里一行放好几个的那种，36px 高、小字。 */
export const selectInlineClass =
  'min-h-9 rounded-btn border border-hairline-strong bg-surface-1 px-2 text-caption text-ink focus:border-accent-focus focus:outline-none'

/** 块级下拉：独占一行，与 inputClass 同高。需要上间距时用 `${selectBlockClass} mt-1`。 */
export const selectBlockClass =
  'min-h-11 w-full rounded-btn border border-hairline-strong bg-surface-1 px-3 text-body text-ink focus:border-accent-focus focus:outline-none'
