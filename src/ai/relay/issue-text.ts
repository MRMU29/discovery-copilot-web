import type { z } from 'zod'
import { translate } from '@/lib/i18n'

/**
 * 把 zod 的 issue 翻成人能照着改的一句话。
 *
 * 之前直接把 issue.message 拼进「字段 X：…」，中文前缀接英文内部文案：
 * 「字段 assumptions.0.rationale：Invalid input: expected string, received
 * undefined」——用户既看不懂也不知道怎么改。这里按 code 分派到固定文案，
 * 数值约束带上具体数字，未知 code 退回一句通用提示（不暴露内部措辞）。
 */

type Issue = z.core.$ZodIssue

const TYPE_LABEL: Record<string, string> = {
  string: 'relay.issue.typeString',
  number: 'relay.issue.typeNumber',
  integer: 'relay.issue.typeNumber',
  boolean: 'relay.issue.typeBoolean',
  array: 'relay.issue.typeArray',
  object: 'relay.issue.typeObject',
}

function typeName(issue: Issue): string {
  const expected = (issue as { expected?: unknown }).expected
  return typeof expected === 'string' ? expected : ''
}

export function describeIssue(issue: Issue): string {
  switch (issue.code) {
    case 'invalid_type': {
      const key = TYPE_LABEL[typeName(issue)]
      return key ? translate(key) : translate('relay.issue.generic')
    }
    case 'too_small': {
      const min = (issue as { minimum?: number | bigint }).minimum
      const origin = (issue as { origin?: string }).origin
      if (origin === 'array' || origin === 'set') {
        return translate('relay.issue.tooFew', { min: Number(min ?? 0) })
      }
      if (origin === 'string') {
        return translate('relay.issue.tooShort', { min: Number(min ?? 0) })
      }
      return translate('relay.issue.numberMin', { min: Number(min ?? 0) })
    }
    case 'too_big': {
      const max = (issue as { maximum?: number | bigint }).maximum
      const origin = (issue as { origin?: string }).origin
      if (origin === 'array' || origin === 'set') {
        return translate('relay.issue.tooMany', { max: Number(max ?? 0) })
      }
      if (origin === 'string') {
        return translate('relay.issue.tooLong', { max: Number(max ?? 0) })
      }
      return translate('relay.issue.numberMax', { max: Number(max ?? 0) })
    }
    case 'invalid_value': {
      const values = (issue as { values?: unknown[] }).values
      const list = Array.isArray(values) ? values.map((v) => String(v)).join(' / ') : ''
      return list ? translate('relay.issue.enum', { options: list }) : translate('relay.issue.generic')
    }
    case 'unrecognized_keys': {
      const keys = (issue as { keys?: string[] }).keys ?? []
      return translate('relay.issue.unknownKeys', { keys: keys.join(', ') })
    }
    default:
      return translate('relay.issue.generic')
  }
}

/** 把一条 issue 渲染成「字段 路径：人话」。路径为空时用「整体结构」。 */
export function formatIssue(issue: Issue): string {
  const field = issue.path.length > 0 ? issue.path.join('.') : translate('relay.issue.rootField')
  return translate('common.fieldIssue', { field, message: describeIssue(issue) })
}
