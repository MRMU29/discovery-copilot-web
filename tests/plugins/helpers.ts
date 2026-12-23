import { validatePluginPackage, type ValidatePluginContext, type ValidatePluginResult } from '@/plugins/validate'

export const ctx: ValidatePluginContext = {
  appVersion: '0.2.8',
  bundledIds: [],
  installed: [],
  source: 'file',
}

export function makeManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    $schema: 'dc-plugin/1',
    id: 'sample-pack',
    name: '示例插件包',
    version: '1.0.0',
    apiVersion: 1,
    minAppVersion: '0.2.8',
    enabledByDefault: true,
    description: '用于测试的示例插件包。',
    author: 'tester',
    license: 'MIT',
    capabilities: ['ai.prompt'],
    contributes: {
      prompts: [
        {
          task: 'identify-assumptions',
          id: 'sample-prompt',
          version: '1.0.0',
          title: '示例模板',
          description: '示例描述',
          instruction: '你是产品发现教练，请使用 {{language}} 输出，语气 {{tone}}，详略 {{detail}}。',
        },
      ],
    },
    ...overrides,
  }
}

export function checkManifest(
  overrides: Record<string, unknown> = {},
  context: Partial<ValidatePluginContext> = {},
): ValidatePluginResult {
  return validatePluginPackage(JSON.stringify(makeManifest(overrides)), { ...ctx, ...context })
}

export function codes(result: ValidatePluginResult): string[] {
  return result.problems.map((problem) => problem.code)
}
