import { describe, expect, it } from 'vitest'
import { zhHans } from '@/lib/i18n/dictionaries/zh-Hans'
import { zhHant } from '@/lib/i18n/dictionaries/zh-Hant'
import { en } from '@/lib/i18n/dictionaries/en'
import { ja } from '@/lib/i18n/dictionaries/ja'
import { ko } from '@/lib/i18n/dictionaries/ko'
import { ru } from '@/lib/i18n/dictionaries/ru'
import { de } from '@/lib/i18n/dictionaries/de'
import { fr } from '@/lib/i18n/dictionaries/fr'

/**
 * A4 · i18n 深检：占位符跨语言一致、拉丁/西里尔语言无 CJK 漏翻、
 * 法语排版撇号、以及 zh-Hans → zh-Hant 的保守繁体回退检查。
 */
const BASE_KEYS = Object.keys(zhHans).sort()
const DICTS = { 'zh-Hant': zhHant, en, ja, ko, ru, de, fr } as const
const PLACEHOLDER_RE = /\{([A-Za-z0-9_]+)\}/g
const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/

function placeholders(value: string): string[] {
  return [...new Set([...value.matchAll(PLACEHOLDER_RE)].map((match) => match[1]))].sort()
}

describe('i18n deep — placeholders parity', () => {
  it('every key uses the same placeholder set in all 8 dictionaries', () => {
    const mismatches: string[] = []
    for (const key of BASE_KEYS) {
      const base = placeholders(zhHans[key as keyof typeof zhHans])
      for (const [locale, dict] of Object.entries(DICTS)) {
        const actual = placeholders(dict[key as keyof typeof dict])
        if (actual.join(',') !== base.join(',')) {
          mismatches.push(`${locale}:${key} expected {${base.join('},{')}} got {${actual.join('},{')}}`)
        }
      }
    }
    expect(mismatches).toEqual([])
  })
})

describe('i18n deep — translation hygiene', () => {
  it('en/ru/de/fr contain no CJK characters', () => {
    const offenders: string[] = []
    for (const [locale, dict] of Object.entries({ en, ru, de, fr })) {
      for (const [key, value] of Object.entries(dict)) {
        if (CJK_RE.test(value)) offenders.push(`${locale}:${key}=${value}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('fr uses the typographic apostrophe U+2019 and never ASCII apostrophe', () => {
    const offenders = Object.entries(fr)
      .filter(([, value]) => value.includes("'"))
      .map(([key]) => key)
    expect(offenders).toEqual([])
  })

  it('zh-Hans values are non-empty and zh-Hant differs when simplified-only markers appear', () => {
    // 保守的简体专用字集合：只用于抓「简体整句没转繁体」的明显漂移，
    // 不把本来就简繁同形的词（如 AI、Markdown）当成失败。
    const SIMPLIFIED_MARKERS =
      /[这个体设项为与报实验发现门问题见让请关开简单认对话发后里说读写吗么还进过谢时网络页导钮误删确应备档]/u
    const unstyled: string[] = []
    for (const key of BASE_KEYS) {
      const hans = zhHans[key as keyof typeof zhHans]
      const hant = zhHant[key as keyof typeof zhHant]
      expect(hans.trim().length).toBeGreaterThan(0)
      if (SIMPLIFIED_MARKERS.test(hans) && hant === hans) unstyled.push(`${key}=${hans}`)
    }
    expect(unstyled).toEqual([])
  })
})
