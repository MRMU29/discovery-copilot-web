import type { PromptTask } from '@/schemas/plugin'

/**
 * 宿主独占的输出契约：与现有 zod 解析器 / schema 完全一致，从内置模板的输出要求抽取。
 * 插件模板路径（`plugin:<pluginId>:<tplId>`）下由构建器追加在模板文本之后，并由
 * `services/ai-gateway.ts` 在 `ai:before-run` 事件之后强制校验/补回，模板无法覆盖或移除。
 * 内置路径不追加（保持逐字节不变）。
 */
export const HOST_OUTPUT_CONTRACTS: Record<PromptTask, string> = {
  'identify-assumptions': [
    '## 宿主输出契约（不可移除或改写）',
    '只输出一个 JSON 对象：{"assumptions":[{"statement":"...","type":"value","rationale":"...","suggestedImpact":3,"suggestedRisk":4}]}，不要任何解释或代码块。',
    '- type 必须是 value / usability / feasibility / viability / go-to-market / strategy / team / legal 之一。',
    '- statement 5–500 字；rationale 1–300 字；suggestedImpact、suggestedRisk 为 1–5 整数。',
    '- 产出 3–12 条。',
  ].join('\n'),
  'design-experiments': [
    '## 宿主输出契约（不可移除或改写）',
    '只输出一个 JSON 对象：{"experiments":[{"hypothesis":"...","method":"...","successCriteria":"...","ifSupported":"...","ifRefuted":"..."}]}，不要任何解释或代码块。',
    '- 产出 1–5 条；hypothesis 5–2000 字；method 1–1000 字；successCriteria 1–2000 字；ifSupported、ifRefuted 各 ≤1000 字。',
  ].join('\n'),
  'generate-report': [
    '## 宿主输出契约（不可移除或改写）',
    '只输出一个 JSON 对象：{"title":"...","sections":["..."],"content":"..."}，不要任何解释或代码块。',
    '- title 1–200 字；sections 为 1–12 个字符串（每个 1–60 字）；content 为 Markdown 正文（1–100000 字）。',
  ].join('\n'),
  'summarize-source': [
    '## 宿主输出契约（不可移除或改写）',
    '只输出一个 JSON 对象：{"summary":"...","points":[{"text":"...","quote":"..."}]}，不要任何解释或代码块。',
    '- summary 1–4000 字；points ≤12 条；text 1–600 字；quote ≤600 字（逐字引用原文）。',
  ].join('\n'),
  'extract-source': [
    '## 宿主输出契约（不可移除或改写）',
    '只输出一个 JSON 对象：{"opportunities":[{"title":"..."}],"assumptions":[{"statement":"...","type":"value","impact":3,"risk":4}]}，不要任何解释或代码块。',
    '- opportunities 与 assumptions 各最多 5 条，线索不足可返回空数组。',
    '- title 1–200 字；statement 5–500 字；type 必须是 value / usability / feasibility / viability / go-to-market / strategy / team / legal 之一；impact、risk 为 1–5 整数。',
    '- 不得输出 confidence、证据类型或证据强度字段。',
  ].join('\n'),
}

export function hostOutputContract(task: PromptTask): string {
  return HOST_OUTPUT_CONTRACTS[task]
}
