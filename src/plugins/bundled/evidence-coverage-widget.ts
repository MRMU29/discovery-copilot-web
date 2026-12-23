import { definePlugin } from '@/plugins/runtime'

/**
 * 内置 Tier A 试点：项目总览的「证据覆盖率」只读小组件。
 * 贡献经 `ctx.contributeWidget` 注册进运行时快照（需要清单声明 ui.widget 能力）；
 * 数据查询走声明式白名单 `evidence.coverage`，渲染由 DeclarativeView 完成。
 */
export const evidenceCoverageWidgetPlugin = definePlugin({
  manifest: {
    $schema: 'dc-plugin/1',
    id: 'evidence-coverage-widget',
    name: '证据覆盖率小组件',
    version: '1.0.0',
    apiVersion: 1,
    minAppVersion: '0.2.8',
    enabledByDefault: true,
    description: '在项目总览显示已标注证据类型或强度的实验占比（只读聚合）。',
    author: 'Discovery Copilot',
    license: 'MIT',
    capabilities: ['ui.widget'],
    contributes: {},
    configSchema: {},
    settings: {},
  },
  inject: ['config', 'events'],
  apply(ctx) {
    ctx.contributeWidget({
      id: 'evidence-coverage',
      title: '证据覆盖率',
      description: '已标注证据类型或强度的实验占比',
      slot: 'project.overview',
      order: 10,
      data: [{ key: 'coverage', query: 'evidence.coverage', params: {} }],
      view: {
        type: 'stack',
        children: [
          {
            type: 'row',
            children: [
              { type: 'metric', label: '已标注', value: '{{coverage.labeled}}' },
              { type: 'metric', label: '实验总数', value: '{{coverage.total}}' },
            ],
          },
          { type: 'progress', label: '证据覆盖率', value: '{{coverage.ratio}}', max: 1 },
        ],
      },
    })
  },
})
