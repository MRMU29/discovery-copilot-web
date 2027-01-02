import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { globalIgnores } from 'eslint/config'

/**
 * D4 · 硬编码中文 ESLint 门禁白名单。
 *
 * 固定豁免（数据/Prompt/词典/开发探针）；残留清单与批次 A
 * `tests/unit/hardcoded-cjk.test.ts` 的 `CJK_BASELINE_WHITELIST` 保持同一路径集。
 * 每项都必须有理由；新增残留需同步更新两处并在报告登记。
 */
const CJK_EXEMPT_FIXED = [
  'src/lib/i18n/**',
  'src/ai/prompts/**',
  'src/services/sample-content.ts',
  'src/plugins/bundled/**',
  'src/dev/**',
  // main 1770469 已删除该文件，按任务书保留占位白名单项。
  'src/app/TokensPreview.tsx',
]

const CJK_RESIDUAL_WHITELIST = [
  // AI 修复重试提示词仍为中文（发给模型的指令，非 UI 文案）。
  'src/ai/providers/json-repair.ts',
  // schemas 层不能依赖 lib/i18n，zod 自定义中文 message 待展示层按 issue 映射。
  'src/schemas/entities.ts',
  'src/schemas/plugin.ts',
  // UI 示例占位文本 / 演示数据（非错误文案，批次 D 不改）。
  'src/components/relay/RelayPanel.tsx',
  'src/lib/input-quality.ts',
  'src/lib/project-export.ts',
  'src/pages/project/Report.tsx',
  'src/pages/project/assumptions/AIIdentifyDialog.tsx',
  'src/pages/project/experiments/AIExperimentDialog.tsx',
  'src/pages/project/experiments/SourceExtractDialog.tsx',
  'src/pages/project/report/AIReportDialog.tsx',
  // pages 层提取应用文案：DomainError 中文 fallback 保留（UI 走 key 翻译）。
  'src/pages/project/experiments/source-extract-apply.ts',
  // services：DomainError fallback 中文 message 按 D1 语义保留（UI 走 key 翻译）。
  'src/services/ai-providers.ts',
  'src/services/assumption-ai.ts',
  'src/services/assumptions.ts',
  'src/services/backup/import/parse.ts',
  'src/services/decisions.ts',
  'src/services/experiments.ts',
  'src/services/health.ts',
  'src/services/ost.ts',
  'src/services/plugin-metrics.ts',
  'src/services/projects.ts',
  'src/services/report-ai.ts',
  'src/services/reports.ts',
  'src/services/research.ts',
  'src/services/row-codec.ts',
  'src/services/settings.ts',
]

const CJK_STRING_SELECTORS = [
  {
    selector: 'Literal[value=/[\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff]/]',
    message: '发现硬编码中文字符串；请改走 i18n 词典，或按 D4 白名单在 eslint.config.mjs 登记理由。',
  },
  {
    selector: 'TemplateElement[value.raw=/[\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff]/]',
    message: '发现硬编码中文模板字符串；请改走 i18n 词典，或按 D4 白名单在 eslint.config.mjs 登记理由。',
  },
]

export default tseslint.config([
  globalIgnores(['dist', 'coverage', 'playwright-report', 'test-results']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat['recommended-latest'],
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
  },
  {
    // Type-aware lint across all application source (batch B5).
    files: ['src/**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // Scoped exemptions for pre-existing typing debt in src/** (not editable in
    // batch B): each entry is a single pathological file, not a blanket off.
    files: ['src/services/ai-gateway.ts'],
    rules: {
      // estimateCostUsd is async for the provider interface; no behavior change here.
      '@typescript-eslint/require-await': 'off',
    },
  },
  {
    files: ['src/services/backup/export.ts'],
    rules: {
      // Historical union `'all' | string` is kept for call-site readability.
      '@typescript-eslint/no-redundant-type-constituents': 'off',
    },
  },
  {
    files: ['src/services/health.ts'],
    rules: {
      // Health checks stringify loosely-typed dynamic table ids on purpose.
      '@typescript-eslint/no-base-to-string': 'off',
    },
  },
  {
    files: ['src/services/row-codec.ts'],
    rules: {
      // Generic codec serializes unknown-ish ids; tightening types is batch C/D work.
      '@typescript-eslint/no-base-to-string': 'off',
      '@typescript-eslint/restrict-template-expressions': 'off',
    },
  },
  {
    // D4 · 白名单外 src 文件禁止字符串/模板字面量含 CJK（注释不扫描）。
    files: ['src/**/*.{ts,tsx}'],
    ignores: [...CJK_EXEMPT_FIXED, ...CJK_RESIDUAL_WHITELIST],
    rules: {
      'no-restricted-syntax': ['error', ...CJK_STRING_SELECTORS],
    },
  },
  {
    files: ['src/services/onboarding.ts'],
    rules: {
      // Dexie fallback table access is typed `any` in existing code; leave the
      // runtime behavior untouched and revisit with the storage typing batch.
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
    },
  },
  {
    files: ['tests/**/*.{ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.node,
    },
  },
  {
    // Node-side code: the read-only CLI and its bundler config.
    files: ['cli/**/*.ts', 'vite.cli.config.ts'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.node,
    },
  },
])
