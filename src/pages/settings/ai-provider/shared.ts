import type { ProviderConfigRow } from '@/schemas/entities'

export type ProviderKind = ProviderConfigRow['kind']

export const KIND_LABEL_KEYS: Record<ProviderKind, string> = {
  'openai-compatible': 'settings.aiProvider.kindOpenai',
  gemini: 'settings.aiProvider.kindGemini',
}

export const cardClass = 'rounded-lg border border-hairline bg-surface-1 p-4 sm:p-5'

// 统一在 components/ui/field.ts；这里保留导出名，设置页的既有 import 不用改。
export { inputClass } from '@/components/ui/field'

export const PROMPT_LABEL_KEYS: Record<string, string> = {
  'identify-assumptions': 'settings.aiProvider.prompt.identifyAssumptions',
  'design-experiments': 'settings.aiProvider.prompt.designExperiments',
  'generate-report': 'settings.aiProvider.prompt.generateReport',
  chat: 'settings.aiProvider.prompt.chat',
  'chat-json': 'settings.aiProvider.prompt.chatJson',
}

export function fmtUsd(usd: number): string {
  return `$${usd.toFixed(4)}`
}
