/**
 * 素材提炼的纯逻辑：把候选条目与项目已有条目做「相同/包含」判定，
 * 标出「可能已存在」的重复项（默认不勾选，由用户自己决定是否仍要入库）。
 *
 * 不碰 DB、不读 i18n：服务层的 Prompt 输入与审核对话框共用同一把尺子，
 * 两边对「重复」的判断才不会漂移。
 */

/**
 * 包含判定只看足够长的文本：太短的归一化结果会在长句里到处命中。
 * 中文 4–5 字就是一个完整短语（「用户会付费」5 字），阈值取 6：
 * 较短方不足 6 字时不参与包含判定，避免更长候选被默认判重、不勾选。
 */
export const DUPLICATE_MIN_LENGTH = 6

/** 归一化：全半角统一、忽略大小写、去掉空白与标点/符号。 */
export function normalizeForMatch(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
}

/** 归一化后相同、或较短一方被较长一方包含（较短者至少 6 个字符）。 */
export function isLikelyDuplicate(candidate: string, existing: readonly string[]): boolean {
  const normalized = normalizeForMatch(candidate)
  if (!normalized) return false
  for (const item of existing) {
    const other = normalizeForMatch(item)
    if (!other) continue
    if (normalized === other) return true
    const shorter = normalized.length <= other.length ? normalized : other
    const longer = normalized.length <= other.length ? other : normalized
    if (shorter.length >= DUPLICATE_MIN_LENGTH && longer.includes(shorter)) return true
  }
  return false
}

export interface DuplicateMark<T> {
  value: T
  /** 与项目已有条目相同或包含：UI 标「可能已存在」。 */
  duplicate: boolean
  /** 进入审核预览时的默认勾选状态：重复项默认不勾。 */
  defaultChecked: boolean
}

/** 进入审核预览前给每条候选打标记（重复项默认不勾选）。 */
export function markDuplicates<T>(
  items: readonly T[],
  textOf: (item: T) => string,
  existing: readonly string[],
): DuplicateMark<T>[] {
  return items.map((value) => {
    const duplicate = isLikelyDuplicate(textOf(value), existing)
    return { value, duplicate, defaultChecked: !duplicate }
  })
}
