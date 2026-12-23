import { definePlugin } from '@/plugins/runtime'

/**
 * 内置 Tier A 插件：证据优先提示词包。
 * 5 个模板覆盖 4 个 PromptTask（identify-assumptions 2 条，其余各 1 条），全部走静态 manifest；
 * instruction 为中文正文（仅含合法占位符），标题/描述使用 $key，词条只提供 zh-Hans 与 en。
 */
export const evidenceFirstPromptsPlugin = definePlugin({
  manifest: {
    $schema: 'dc-plugin/1',
    id: 'evidence-first-prompts',
    name: '证据优先提示词包',
    version: '1.0.0',
    apiVersion: 1,
    minAppVersion: '0.2.8',
    enabledByDefault: true,
    description: '围绕证据优先原则的 5 个提示词模板：反方审查、行为信号、最低成本证据、证据台账与逐字引用。',
    author: 'Discovery Copilot',
    license: 'MIT',
    capabilities: ['ai.prompt', 'i18n'],
    contributes: {
      prompts: [
        {
          task: 'identify-assumptions',
          id: 'red-team',
          version: '1.0.0',
          title: '$redTeam.title',
          description: '$redTeam.description',
          instruction:
            '你是反方审查者。请对给定假设逐条给出最强反方论点、可能被证伪的信号，以及每条假设成本最低的反证方式；不要为了礼貌弱化反对意见，也不要编造证据。使用 {{language}} 输出，语气 {{tone}}，详略 {{detail}}。',
        },
        {
          task: 'identify-assumptions',
          id: 'behavioral-signals',
          version: '1.0.0',
          title: '$behavioralSignals.title',
          description: '$behavioralSignals.description',
          instruction:
            '你是行为研究教练。请只保留能由可观测行为验证的假设，排除纯态度或偏好推断：对每条假设写明可观察的行为信号与判定标准，不能转化为行为观测的内容直接剔除并说明原因。使用 {{language}} 输出，语气 {{tone}}，详略 {{detail}}。',
        },
        {
          task: 'design-experiments',
          id: 'cheapest-evidence',
          version: '1.0.0',
          title: '$cheapestEvidence.title',
          description: '$cheapestEvidence.description',
          instruction:
            '你是精益验证教练。请为给定假设设计最低成本证据实验：优先最小样本、现成行为数据或可回溯记录，而不是大规模问卷；每条实验明确成功标准与结论为真或为假时的预演分支，并标注证据类型与强度。使用 {{language}} 输出，语气 {{tone}}，详略 {{detail}}。',
        },
        {
          task: 'generate-report',
          id: 'evidence-ledger',
          version: '1.0.0',
          title: '$evidenceLedger.title',
          description: '$evidenceLedger.description',
          instruction:
            '你是产品发现报告作者。请以证据台账方式组织报告：逐条列出假设、证据类型与强度、当前结论、仍然未知的部分；结论必须由证据支撑，不夸大结论，也不要把推断写成事实。使用 {{language}} 输出，语气 {{tone}}，详略 {{detail}}。',
        },
        {
          task: 'summarize-source',
          id: 'quote-grounded',
          version: '1.0.0',
          title: '$quoteGrounded.title',
          description: '$quoteGrounded.description',
          instruction:
            '你是研究资料助理。请撰写逐字引用摘要：每个要点都配一段原文逐字引用并标明出处；没有原文引用支撑的要点必须降级标注为「未证实」，不要补充资料之外的信息。使用 {{language}} 输出，语气 {{tone}}，详略 {{detail}}。',
        },
      ],
      i18n: {
        'zh-Hans': {
          'redTeam.title': '反方审查',
          'redTeam.description': '先给最强反方论点、证伪信号与每条假设最便宜的反证方式。',
          'behavioralSignals.title': '行为信号导向',
          'behavioralSignals.description': '只保留可由可观测行为验证的假设，排除纯态度与偏好推断。',
          'cheapestEvidence.title': '最低成本证据实验',
          'cheapestEvidence.description': '优先最小样本、现成行为数据与可回溯记录，明确成功标准与预演分支。',
          'evidenceLedger.title': '证据台账式报告',
          'evidenceLedger.description': '逐条列假设、证据类型与强度、结论与未知，不夸大结论。',
          'quoteGrounded.title': '逐字引用摘要',
          'quoteGrounded.description': '每个要点配原文逐字引用，缺少引用则降级为「未证实」。',
        },
        en: {
          'redTeam.title': 'Red-team review',
          'redTeam.description': 'Strongest counterarguments, disconfirming signals, and the cheapest way to refute each assumption.',
          'behavioralSignals.title': 'Behavioral signals',
          'behavioralSignals.description': 'Keep only assumptions testable through observable behavior, excluding attitude and preference guesses.',
          'cheapestEvidence.title': 'Cheapest evidence experiment',
          'cheapestEvidence.description': 'Prefer smallest samples, existing behavioral data and traceable records, with success criteria and branches.',
          'evidenceLedger.title': 'Evidence-ledger report',
          'evidenceLedger.description': 'List each assumption with evidence type, strength, conclusion and unknowns without overstating.',
          'quoteGrounded.title': 'Quote-grounded summary',
          'quoteGrounded.description': 'Attach a verbatim quote to every point; without a quote, downgrade it to unverified.',
        },
      },
    },
    configSchema: {},
    settings: {},
  },
  inject: [],
  apply() {
    // Static manifest contributions only; resolved by the registry.
  },
})
