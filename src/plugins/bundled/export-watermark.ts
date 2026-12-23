import { definePlugin } from '@/plugins/runtime'

/**
 * 内置 Tier A 试点：报告导出水印/页脚。
 * - 监听 `report:before-export`，给 HTML / Markdown 导出内容的末尾追加纯文本页脚；
 * - 页脚文字来自 configSchema（插件页「配置」表单可改，改完 runtime 以新配置重放）；
 * - 停用后 runtime 摘除监听，导出立即恢复原样，无残留。
 */
export const exportWatermarkPlugin = definePlugin({
  manifest: {
    $schema: 'dc-plugin/1',
    id: 'export-watermark',
    name: '报告导出页脚',
    version: '1.0.0',
    apiVersion: 1,
    minAppVersion: '0.2.8',
    enabledByDefault: true,
    description: '在导出的 HTML / Markdown 报告末尾追加一行纯文本页脚（可自定义或留空关闭）。',
    author: 'Discovery Copilot',
    license: 'MIT',
    capabilities: [],
    contributes: {},
    configSchema: {
      footerText: {
        type: 'string',
        label: '页脚文字',
        description: '追加在导出报告末尾的纯文本；留空则不追加。',
        default: '由 Discovery Copilot 导出 · 本地优先',
        maxLength: 200,
      },
    },
    settings: {
      footerText: '由 Discovery Copilot 导出 · 本地优先',
    },
  },
  inject: ['config', 'events'],
  apply(ctx) {
    ctx.effect(() => {
      ctx.on('report:before-export', (payload) => {
        if (payload.format === 'json') return payload
        const footer = String(ctx.getConfig().footerText ?? '').trim()
        if (!footer) return payload
        const base = payload.content.replace(/\s+$/, '')
        const next = base ? `${base}\n\n---\n\n${footer}\n` : `${footer}\n`
        return { ...payload, content: next }
      })
    })
  },
})
