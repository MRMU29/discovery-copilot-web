// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { getLocale, setLocale, translate } from '@/lib/i18n'
import { ja } from '@/lib/i18n/dictionaries/ja'
import { zhHans } from '@/lib/i18n/dictionaries/zh-Hans'

/**
 * L9: `setLocale` used to flip `currentLocale` synchronously and await the
 * dictionary afterwards — `<html lang>` / exported documents saw the new
 * locale while the body text was still the zh-Hans fallback (and the UI
 * flashed Chinese). This file starts with a fresh module registry (only
 * zh-Hans is resident) so the pending state is observable.
 */
describe('setLocale — 词典就绪后再切换语言', () => {
  it('未加载词典时：等待期间仍是旧语言，完成后一次性切到新语言', async () => {
    expect(getLocale()).toBe('zh-Hans')
    expect(translate('common.cancel')).toBe(zhHans['common.cancel'])

    const pending = setLocale('ja')
    // 词典 chunk 还没到：locale / <html lang> / 文案都保持旧值，不出现半切换。
    expect(getLocale()).toBe('zh-Hans')
    expect(document.documentElement.lang).toBe('')
    expect(translate('common.cancel')).toBe(zhHans['common.cancel'])

    await pending
    expect(getLocale()).toBe('ja')
    expect(document.documentElement.lang).toBe('ja')
    expect(translate('common.cancel')).toBe(ja['common.cancel'])
  })
})
