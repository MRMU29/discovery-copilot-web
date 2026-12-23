import { definePlugin } from '@/plugins/runtime'

export interface WritingRulesConfig {
  terms?: string
  style?: string
}

/**
 * 把「术语表 / 文风与句式规则」组装成固定中文小节：
 * - 两项 trim 后都为空返回 '';
 * - 只包含非空的小节（术语清单 / 文风清单）。
 */
export function composeWritingRules(config: WritingRulesConfig): string {
  const terms = (config.terms ?? '').trim()
  const style = (config.style ?? '').trim()
  if (!terms && !style) return ''
  const lines = ['【术语与文风规则】', '这是术语与文风规则，请在输出中严格遵守以下约定：']
  if (terms) {
    lines.push('', '术语清单：', terms)
  }
  if (style) {
    lines.push('', '文风清单：', style)
  }
  return lines.join('\n')
}

/**
 * 内置 Tier A 插件：术语与文风注入。
 * 在 `ai:before-run` 把规则**前置**到 instruction 之前，保证原有模板要求与宿主输出契约仍在末尾。
 * 默认启用，但默认配置为空 → 不产生任何影响；配置变更由 runtime 重放。
 */
export const writingStyleRulesPlugin = definePlugin({
  manifest: {
    $schema: 'dc-plugin/1',
    id: 'writing-style-rules',
    name: '术语与文风注入',
    version: '1.0.0',
    apiVersion: 1,
    minAppVersion: '0.2.8',
    enabledByDefault: true,
    description: '在 AI 指令开头注入术语清单与文风/句式规则；未配置时不影响输出。',
    author: 'Discovery Copilot',
    license: 'MIT',
    capabilities: [],
    contributes: {},
    configSchema: {
      terms: {
        type: 'string',
        label: '术语表',
        description: '每行一条「统一用词 / 避免用词」或约定',
        maxLength: 500,
        default: '',
      },
      style: {
        type: 'string',
        label: '文风与句式规则',
        description: '语气、句式、避免的套话等',
        maxLength: 500,
        default: '',
      },
    },
    settings: {},
  },
  inject: ['config', 'events'],
  apply(ctx) {
    ctx.effect(() => {
      ctx.on('ai:before-run', (payload) => {
        const cfg = ctx.getConfig()
        const rules = composeWritingRules({
          terms: typeof cfg.terms === 'string' ? cfg.terms : undefined,
          style: typeof cfg.style === 'string' ? cfg.style : undefined,
        })
        if (!rules) return payload
        return { ...payload, instruction: `${rules}\n\n${payload.instruction}` }
      })
    })
  },
})
