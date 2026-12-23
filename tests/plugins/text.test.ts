import { describe, expect, it } from 'vitest'
import { interpolate, resolvePluginText } from '@/plugins/text'

describe('resolvePluginText', () => {
  const dict = {
    'zh-Hans': { title: '中文标题', onlyBase: '基础' },
    en: { title: 'English title', onlyBase: 'base-en' },
    ja: { title: '日本語タイトル' },
  }

  it('returns literals untouched', () => {
    expect(resolvePluginText('p', '字面量 $不是开头', dict, 'zh-Hans')).toBe('字面量 $不是开头')
    expect(resolvePluginText('p', 'plain', undefined, 'zh-Hans')).toBe('plain')
  })

  it('resolves $key in the current locale', () => {
    expect(resolvePluginText('p', '$title', dict, 'ja')).toBe('日本語タイトル')
    expect(resolvePluginText('p', '$title', dict, 'en')).toBe('English title')
  })

  it('falls back from locale → zh-Hans → en → raw $key', () => {
    expect(resolvePluginText('p', '$onlyBase', dict, 'ja')).toBe('基础')
    const zhOnly = { 'zh-Hans': { onlyBase: '基础' }, en: {} }
    expect(resolvePluginText('p', '$onlyBase', zhOnly, 'fr')).toBe('基础')
    const enOnly = { en: { onlyBase: 'base-en' } }
    expect(resolvePluginText('p', '$onlyBase', enOnly, 'fr')).toBe('base-en')
    expect(resolvePluginText('p', '$missing', dict, 'fr')).toBe('$missing')
  })
})

describe('interpolate', () => {
  it('replaces known params and keeps unknown placeholders', () => {
    expect(interpolate('项目：{{project.name}}，{{today}}，{{unknown}}', { 'project.name': '发现', today: '2026-12-22' })).toBe(
      '项目：发现，2026-12-22，{{unknown}}',
    )
  })

  it('handles numbers and does not re-scan substituted values', () => {
    expect(interpolate('{{count}} / {{max}}', { count: 3, max: '{{count}}' })).toBe('3 / {{count}}')
  })
})
