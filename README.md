<div align="center">

# Discovery Copilot (Web)

**本地优先，数据自己掌握。**

无需账号 · IndexedDB 本地存储 · BYOK · `.dcopilot` 文件跨设备迁移的产品发现工作台

[![Version](https://img.shields.io/badge/version-v0.3.1-2b4ea8?style=for-the-badge)](./package.json)
[![License](https://img.shields.io/badge/license-MIT-227b70?style=for-the-badge)](LICENSE)
[![Node](https://img.shields.io/badge/Node.js-22%2B-43853d?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-12-227b70?style=for-the-badge&logo=pnpm&logoColor=white)](https://pnpm.io/)

[在线体验](https://discovery-copilot-web.pages.dev) · [快速上手](#快速上手) · [功能一览](#功能一览) · [安全模型](#安全模型) · [问题反馈](https://github.com/MRMU29/discovery-copilot-web/issues)

</div>

[English](./README.en.md) | 简体中文

与 Microsoft Discovery、GitHub Copilot 无任何关联；本项目是本地优先的产品发现工作台。

**把假设、实验与报告串成一条完整的产品发现流程；数据只留在你自己的浏览器里。**

线上地址：<https://discovery-copilot-web.pages.dev>

## 目录

| 开始使用 | 能力 | 开发与参考 |
| :--- | :--- | :--- |
| [快速上手](#快速上手)<br />[手机端](#手机端)<br />[开发](#开发) | [功能一览](#功能一览)<br />[技术栈](#技术栈)<br />[安全模型](#安全模型) | [部署](#部署)<br />[测试](#测试)<br />[只读 CLI](#只读-clidcopilot)<br />[插件](#插件)<br />[隐私与数据留存](#隐私与数据留存)<br />[许可证与致谢](#许可证与致谢) |

## 快速上手

打开 <https://discovery-copilot-web.pages.dev>（或按后面的「开发」自行构建），无需注册。

1. **跳过或跟随引导** —— 首次进入会说明工作区的几个关键区域。
2. **加载示例项目** —— 首页点「加载示例项目」，或直接新建项目，先有一个可操作的对象。
3. **写假设、看优先级** —— 在「假设」页按八类风险记录，优先级由 Impact × Risk × (1 − Confidence) 自动算出；矩阵看不清可切换表格等价视图。
4. **规划实验、画 OST** —— 从假设生成实验并审核保存；在「机会解决方案树」里把机会、方案、实验连起来，支持拖拽、键盘等价操作与表格视图。
5. **生成报告** —— 手动撰写或让 AI 起草，AI 生成与用户确认的内容会明确区分；分享优先用 HTML 导出。
6. **备份** —— 「设置 → 数据备份」导出 `.dcopilot`，这是唯一的跨设备迁移方式；覆盖式导入前会自动生成本地快照。

要用 AI 功能，先在「设置 → AI Provider」添加服务商并填写自己的 API Key。**Key 只保存在当前会话内存，关闭页面即消失**，刷新或重开需重新输入；也可以完全不用 AI，走 Prompt Relay 手动复制粘贴提示词。手机浏览器同样可用，界面会自动折叠为单栏。

## 功能一览

| 你想完成的工作 | 工作台提供的能力 |
| --- | --- |
| 管理产品项目 | 创建 / 重命名 / 归档（可逆，数据保留）/ 删除（回收站保留 30 天）/ 示例项目一键加载；首页汇总跨项目「发现脉搏」（项目 / 活跃项目 / 待验证假设 / 运行中与停滞实验）；项目超过 3 个时首页出现按名称与描述搜索 |
| 命令面板 | ⌘/Ctrl+K 跳项目、跨项目搜假设、新建假设、导出全部备份、切换主题；项目内可跳到 5 个分区，并可一键复制项目简报（纯文本）；桌面侧栏与移动抽屉均有入口；`?` 打开快捷键表 |
| 推进下一步 | 项目总览按优先分列出最该验证的 5 条假设与最近决策，直接跳到「设计实验 / 开始实验 / 记录结论 / 记录决策」；工作台汇总跨项目待办（每项目一条，取前 5），项目卡显示待办数；`planned` / `running` 超过 14 天没更新会标黄 |
| 梳理关键假设 | 八类风险假设、Impact × Risk × (1 − Confidence) 优先级、Recharts 优先级矩阵（含表格等价视图；同坐标圆点合并并标 ×N，公式直接标在图上）；支持按内容搜索、按状态 / 类型筛选、一行一条批量粘贴，实验结论回显在假设卡片上；假设卡可挂**参考资料**（访谈摘录 + 逐字引用摘要，与实验共用同一套素材通道）；被证伪的假设收进「已排除」清单（不删，留作为什么不做） |
| 规划实验 | 从假设生成 → 审核 → 保存；四列看板（拖拽或键盘改状态）+ 结论（支持 / 推翻 / 不确定）、指标与实测值；结论可标注**证据类型**（直接引语 / 行为数据 / 二手推断）与**强度**（弱 / 中 / 强），随项目包导出；可写**预演决策**（若证实 / 若推翻各做什么），结论出来后还有一条「记录下一步」的决策分叉；实验卡可挂**参考资料**——自己粘贴的原文与 AI 摘要（每条要点附逐字引用，不联网） |
| 记录决策 | 只追加的决策日志：记录选了什么、依据哪条假设或实验；方向变了就标为已推翻，原文保留；按状态 / 风险类别 / 时间窗筛选，条件存 URL |
| 画机会解决方案树（OST） | 拖拽 + 双指缩放 + 键盘等价操作 + 表格等价视图 + 视口裁剪；节点变化时自动适应视图，可一键「整理布局」按层重排，新建节点自动避让不叠点；机会节点可标重要度 / 满足度得出**机会分**（1–10），表格视图可按分排序；机会节点可挂**参考资料**，项目包与评审包会附出处 |
| 用 AI 辅助发现 | 三种模式：BYOK 直连（OpenAI 兼容 / Gemini）、Prompt Relay（零配置复制粘贴）、Hybrid（混合）；识别 / 实验 / 报告三类任务；审核式工作流（预览 / 应用 / 拒绝 / 重新生成 / 取消）；输出语言跟随界面语言，语气与详略各三档（识别 / 报告 Prompt 1.2.0，实验 Prompt 1.4.0 先给最便宜的一条、写明产出哪类证据并要求预演决策） |
| 控制 AI 成本 | 请求前 Token/费用预估、预算熔断（单次 + 月度）、近 30 天曲线与任务分布、月度预算进度、CSV 导出；未知定价模型不预估、不熔断 |
| 产出发现报告 | AI 生成 + 手动撰写，区分 AI 生成与用户确认内容；重新生成先看行级差异，可采纳新版 / 保留旧版 / 逐节合并；可选审阅水印（来源页脚 + AI 段左边线）；导出可选**脱敏**（邮箱 / 手机号 / URL，HTML / Markdown / JSON，下载文件名同步脱敏）与**自动目录**（仅 HTML / Markdown）；HTML（保真推荐）/ Markdown（二次编辑）/ JSON（程序处理）/ PNG（尽力而为）导出 |
| 备份与迁移 | `.dcopilot` 导出（全部 / 单项目）、导入（六类场景校验、冲突三选、失败回滚）、覆盖前自动快照（保留 3 份）；数据自检扫描孤儿行 / 断链 / OST 成环并逐条修复；可导出只读项目包（单文件 HTML，概览 / 假设 / 实验 / OST / 报告，≤2 MB）；另有**评审包**——同一份文档加 A-01 / E-02 稳定编号、行锚点与可直接复制的意见回填模板 |
| 调整外观与语言 | 浅色 / 深色 / 跟随系统三档主题（首帧无闪烁）、启动页动画、8 种界面语言（简中 / 繁中 / 英 / 日 / 韩 / 俄 / 德 / 法，随 `.dcopilot` 迁移） |
| 用插件扩展工作台 | 设置 → 插件导入声明式 `.dcplugin`（提示词模板 / 命令 / 报告骨架 / 只读小组件 / 词条），预览校验、启停、配置、导出、卸载；内置 5 个插件默认启用（报告导出页脚、证据覆盖率小组件、术语与文风注入、报告骨架模板包、证据优先提示词包），只可启停与配置、不可卸载；不执行插件代码、不联网 |
| 保护隐私与可观测性 | 数据本地存储、诊断包脱敏导出 |

## 手机端

窄屏（375 / 390 / 768）自动切换为单栏：抽屉式导航、≥44px 触控目标、底部安全区、可滚动模态；优先级矩阵与 OST 画布提供表格或卡片等价视图，无横向溢出。以下为 375 / 390 宽度实测截图：

| 工作台 | 项目总览 |
| :---: | :---: |
| ![手机端工作台](./screenshots/mobile-dashboard.png) | ![手机端项目总览](./screenshots/mobile-project.png) |

| 设置页 | 假设 / OST |
| :---: | :---: |
| ![手机端设置](./screenshots/mobile-settings.png) | ![手机端假设视图](./screenshots/mobile-assumptions.png) |

## 技术栈

React 18 + TypeScript + Vite · Tailwind CSS 4（设计令牌单一来源 `src/styles/tokens.css`）· Dexie + IndexedDB · React Router · dnd-kit · Recharts · Zod · marked + DOMPurify · html-to-image · Vitest + fake-indexeddb

## 开发

```bash
pnpm install
pnpm dev              # 开发服务器（--host 后可用手机直连）
pnpm build            # 类型检查 + 网页产物（dist/）+ 只读 CLI（dist-cli/dcopilot.mjs）
pnpm build:cli        # 只构建 CLI 伴侣
pnpm size:check       # 首屏体积门禁：dist/index.html 引用的入口 / modulepreload / CSS 与 CSS url() 按 gzip 合计 ≤ 260 KB；icon / theme-init.js 各 ≤ 4 KB（需先 build）
pnpm test             # Vitest 全量（166 文件 / 1192 用例）
pnpm test:coverage    # 覆盖率门槛（schemas/db/ai/plugins 行 ≥ 80%，lib ≥ 93%，services ≥ 91%，app/hooks ≥ 70%，整体行 ≥ 70% 且分支 ≥ 83%）
pnpm test:stress      # 20 MB 导入压测探针（默认不跑：单例耗时长且随机器负载波动）
pnpm test:e2e         # Playwright 冒烟 14 条：项目 / 假设 / 已排除 / 备份 / 改名归档 / 决策 / 数据自检 / 命令面板 / 项目包 / 评审包 / 评审回填 / 阶段复盘 / 素材提炼 + 插件导入停用（需本机 Edge）
pnpm lint && pnpm typecheck
pnpm arch:check       # 分层依赖门禁（9 层依赖矩阵，任何违规即失败，零豁免）
pnpm plugin:check     # 插件契约 / 校验 / 运行时 / 注册表 / 内置插件测试
pnpm preview          # 生产构建本地预览
pnpm probe:provider-cors   # Provider 浏览器直连 CORS 矩阵（无 Key）
```

- PNG 导出保真探针：`/dev/export-probe`（仅 dev 模式）
- 架构诊断：`node scripts/arch-check.mjs --verbose` 额外打印 9 层依赖矩阵、全部内部依赖边与 SCC 成员（默认门禁只输出摘要/违规）

## 部署

构建产物为纯静态文件（`pnpm build` → `dist/`），任意静态托管均可。本仓库部署于 **Cloudflare Pages**（连接 GitHub 仓库，推送 `main` 自动构建）：

1. Cloudflare 控制台 → Workers & Pages → Create → Pages → 连接 `MRMU29/discovery-copilot-web`
2. 构建命令 `pnpm build`，输出目录 `dist`
3. 环境变量建议设 `NODE_VERSION=24`、`PNPM_VERSION=12.6`（Cloudflare 构建机默认版本可能偏旧）；最低要求见 `package.json` 的 `engines`（Node ≥ 22、pnpm ≥ 10），CI 使用 Node 22 并固定 pnpm 12.6.0，Cloudflare 推荐 Node 24 / pnpm 12.6
4. `public/_redirects`（SPA 深链 fallback）与 `public/_headers`（CSP 等安全响应头）随构建自动生效

<details>
<summary>自托管（nginx 示例）</summary>

```nginx
location / {
  try_files $uri $uri/ /index.html;   # SPA fallback
  add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src *; object-src 'none'; frame-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" always;
  add_header X-Content-Type-Options "nosniff" always;
  add_header Referrer-Policy "strict-origin-when-cross-origin" always;
  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
  add_header Cross-Origin-Opener-Policy "same-origin" always;
  add_header X-Frame-Options "DENY" always;
}
```

</details>

### 关于 CSP 的说明

`script-src 'self'` 是防注入核心；`connect-src *` 是**有意放开**——BYOK 用户自行配置 AI Provider 的 Base URL（任意域名），应用无法预知白名单。应用自身不加载任何第三方脚本。

## 安全模型

- **API Key 仅保存在当前会话内存**（页面关闭即消失）：从不写入 IndexedDB 或 localStorage、不随 `.dcopilot` 导出、不出现在 URL、日志或诊断包；应用不提供"记住 Key"功能。添加 Provider 时填写的 Key 同样只保存到当前会话。新设备导入备份后需重新配置 Key。
- 备份文件（`.dcopilot`）与诊断包均不含 Secret；诊断包只含脱敏元数据（版本、浏览器环境、存储概况、最近 50 条 AI 请求元数据，以及你配置的 AI Provider 主机名——只含域名、不含路径与密钥），导出前可预览全部内容。
- AI 输出（含报告 Markdown）在应用内渲染与导出文件中均经 DOMPurify 消毒（限协议、防 XSS）。
- 插件只接受声明式 JSON（无代码执行，无 `eval` / `new Function` / iframe）；需要代码能力的扩展只能以内置 Tier A 插件随应用发布，API Key 仍只在会话内存。
- 应用内含完整的《隐私政策》与《用户协议》（含免责声明），见「设置 → 关于 → 产品与文档」。

## 隐私与数据留存

- 项目数据默认只保存在当前浏览器（IndexedDB）；清除站点数据或卸载浏览器 = 数据不可恢复，建议先导出备份。
- 调用 AI 时，相关输入会发送至**你配置的** AI 服务，处理方式取决于该服务的隐私政策；Prompt Relay 模式下内容由你自己交给外部 AI，不经过本应用任何服务器。
- 应用无账号、无遥测、无服务端、无 Cookie 追踪；静态页面由托管平台分发。
- 「设置 → 关于 → 初始化应用」可删除全部本地数据并归还存储空间。
- API Key 仅保存在当前会话内存，关闭页面即消失；从不写入 IndexedDB / localStorage，也不随 `.dcopilot` 或诊断包导出。导出采用严格白名单，`settings` 字段结构性拒绝 secret-shaped 键。
- 「设置 → 数据备份 → 清除项目数据」会一并删除本地快照（快照存的是全量 `.dcopilot`，不清就能从备份页一键还原）；「清除全部会话 Key」只清内存中的 Key，Provider 配置保留。

## 发布前安全检查

发布或贡献前运行：

```bash
pnpm security:check
```

发布前手工清单（三条命令）：

```bash
git status --short                                        # 工作区应干净，无未跟踪敏感文件
git ls-files | grep -Ei '\.env|\.pem|\.key|\.dcopilot'   # 应无输出
pnpm security:check                                       # 下面四项 + 敏感关键词扫描
```

脚本（`scripts/security-check.mjs`）逐项检查，任一命中即失败退出：

1. `git status --porcelain`：未跟踪文件不得命中敏感路径（`.env*`、`*.pem`、`*.key` 等）
2. `git ls-files`：被跟踪文件不得出现敏感路径
3. 全部文本源码不得包含真实密钥形态（OpenAI/GitHub/AWS/Google/Anthropic Key 长度校验、PEM 私钥头，以及 `apiKey` / `secret` / `token` 等赋值式敏感关键词）
4. 发布仓库中不得混入内部文档（AGENTS/HANDOFF/验收记录等）

GitHub 仓库端：本仓库已配置 `.github/dependabot.yml`（npm / GitHub Actions 周检）。**Secret Scanning、Push Protection 与 Dependabot alerts 属于仓库设置，公开 API 无法读取（仅管理员可见），请在 GitHub → Settings → Code security 中自行确认已开启**，本 README 不对其状态作保证。`.env.example` 仅为命名约定示例——应用运行时不需要环境变量。

## 浏览器兼容基线

- **P0**：Windows Chrome / Edge 最新两个大版本；Android Chrome 最新版
- **尽力支持**：Safari 16+、iOS Safari 16+、Firefox 最新两个大版本
- **已知差异**：iOS Safari 存储配额更紧、后台标签页可能被回收中断长事务、大文件导入内存峰值偏高

## 已知限制

1. 评分审计轨迹（score_events）不随 `.dcopilot` 迁移（文件格式 §7.2 无此键）；假设的当前评分完整迁移。
2. PNG 报告导出为尽力而为路径（html-to-image 在复杂渐变/特殊字体下可能有偏差）——**保真分享请用 HTML 导出**。
3. API Key 会话内存策略意味着每次刷新 / 重开浏览器需重新输入；设置页「保存到本会话」只是把 Key 暂存在当前页面内存供 AI 对话框复用，不会跨刷新保留。
4. 容量边界（§5.4）：本地 ≤ 50 项目、单项目 ≤ 200 假设 / 300 OST 节点 / 100 实验 / 20 报告 / 200 决策；单次导入文件 ≤ 20 MB。
5. `.dcopilot` 文件格式为 v2（新增决策表）；旧版应用会拒绝打开 v2 文件，v1 文件导入本版会自动升级。AI 输出语言跟随界面语言，但内置 few-shot 示例仍为中文（仅作格式示范）。
6. BYOK 浏览器直连依赖 Provider 的 CORS 策略——不支持直连的服务请配置兼容代理（`pnpm probe:provider-cors` 可无 Key 探测）。
7. 无自动同步：**本地数据即唯一副本**，请定期导出 `.dcopilot` 备份（删除项目 30 天内可从回收站恢复）。
8. 无 Service Worker / 离线清单：首次访问需联网加载静态资源；断网后仅当浏览器仍缓存资源时可继续使用，不保证完整离线。
9. 计费未知的模型不做费用预估与预算熔断（设计使然），仅对已知定价模型生效。
10. 项目包是只读快照，单文件 ≤ 2 MB（超出直接拒绝，不截断）；审阅水印只表示「该节标题由 AI 生成」，不表示正文未被人工修改。
11. 用量视图按 UTC 日聚合（与月度熔断口径一致）；Prompt 的语气/详略只记录在本次请求，不持久化为默认值。
12. 「下一步」与停滞提醒都是纯读计算：判定基于假设状态、实验状态与 `updatedAt`，不改数据格式；14 天阈值是固定值，不提供设置项。
13. 插件为声明式扩展：不执行插件提供的 JavaScript，无网络请求、不读写项目数据；插件安装 / 启停 / 配置 / 私有 KV 只存在本机浏览器，不随 `.dcopilot` 导出（换设备需重新导入 `.dcplugin`）。内置插件的报告骨架与提示词模板只提供简体中文与英文词条。

## 测试

单元 + 集成 + 组件测试（Vitest，当前 166 文件 / 1192 用例；fake-indexeddb 覆盖 IndexedDB 事务与迁移，`@testing-library/react` 覆盖 Dialog / FieldHint / 命令面板的焦点与状态），导入「合法 / 非法 / 损坏 / 旧版本 / 冲突 / 回滚」六类场景均有专测；`tests/cli/` 覆盖 CLI 参数解析、三个命令与退出码契约，并在测试内构建真实产物、用子进程跑 `dcopilot` 冒烟。覆盖率门槛：`schemas`/`db`/`ai`/`plugins` 行覆盖 ≥ 80%，`lib` 行 ≥ 93%、`services` 行 ≥ 91%、`app/hooks` 行 ≥ 70%，整体行覆盖 ≥ 70% 且全局分支覆盖 ≥ 83%；统计口径为 `src/schemas`、`src/lib`、`src/db`、`src/ai`、`src/services`、`src/plugins`、`src/app/hooks` 七层，**不含** `components` / `pages` 等 UI 层。本次实测七层合计行覆盖 92.43%（语句 91.06% / 分支 85.91% / 函数 89.17%），其中 `lib` 行 94.71%、`services` 行 91.8%、`app/hooks` 行 71.22%。CI 的测试步骤直接执行 `pnpm test:coverage`，阈值不达标即失败。

三层门禁：

| 层 | 命令 | 说明 |
| --- | --- | --- |
| 静态 | `pnpm lint` / `pnpm ui:check` / `pnpm typecheck` / `pnpm arch:check` | ESLint（含 react-hooks；type-aware 推荐规则作用于 `src/services/**` 与 `src/app/hooks/**`）+ 设计系统门禁（`scripts/ui-check.mjs`：令牌色值 / 字号 / z-index 层级 / 减弱动效）+ `tsc --noEmit` + 分层依赖门禁（`scripts/arch-check.mjs`，9 层依赖矩阵 + 硬规则，任何违规即失败、零豁免） |
| 回归 | `pnpm test` / `pnpm test:coverage` / `pnpm plugin:check` | 20 MB 导入压测移出默认集（单例耗时随机器负载波动，会拖垮回归），单独 `pnpm test:stress`；插件测试可单独 `pnpm plugin:check` |
| 端到端 | `pnpm test:e2e` | Playwright + 本机 Edge 十四条冒烟：新建项目 / 录入假设 / 已排除清单 / 导出 `.dcopilot` / 改名归档 / 记录决策 / 数据自检 / 命令面板 / 项目包 / 评审包 / 评审回填 / 阶段复盘 / 素材提炼 + 插件导入停用 |

首屏体积门禁：`pnpm size:check`（`scripts/size-check.mjs`，零依赖）读取 `dist/index.html` 的入口脚本、全部 `modulepreload`、样式表，以及样式表/内联 `<style>` 中本地 `url(...)` 引用（含 `@font-face` 字体），用 `zlib.gzipSync` 逐文件求和（1 KB = 1024 字节），预算 **260 KB（266240 字节）**，当前 257.5 KB（22 个资源）；另对 `<link rel="icon">` 与 `public/theme-init.js` 等经典首屏脚本各设 **4 KB** 独立预算（当前 `theme-init.js` 0.7 KB、`brand-icon.svg` 0.3 KB，同文件不重复计入主表）；超限 exit 1，缺失 `dist/index.html` 时提示先 `pnpm build`。只被懒加载路由或点按触发的依赖（如 `html-to-image`、`@dnd-kit/*`）不应进入首屏块。

CI（`.github/workflows/ci.yml`）在 push / PR 时依次跑 lint、`ui:check`、`arch:check`、typecheck、`test:coverage`（带覆盖率阈值）、`plugin:check`、build、`size:check` 与 `security:check`（`permissions: contents: read`）；工作流级 `concurrency` 保证同分支只保留最新一次运行（`cancel-in-progress: true`）；`e2e` job 依赖 `verify`，在 `windows-latest` 上执行 `pnpm test:e2e`（托管 Windows 自带 Edge，`webServer` 自行构建并预览应用），失败时上传 `playwright-report/` 与 `test-results/` 工件。CI 使用 Node 22、pnpm 固定 12.6.0。

## 只读 CLI：dcopilot

仓库附带一个只读命令行伴侣 `dcopilot`，让 `.dcopilot` 备份能被脚本或 CI 直接消费：**不写回文件、不读 API Key、不联网、不常驻后台**，也没有 `init` / `new` / `apply` 这类写入命令。它与网页端共用同一套 zod schema、迁移链与健康度计算（`src/services/backup/**`、`src/lib/ost-chain.ts`、`src/lib/discovery-health.ts`），校验实现只有一份（`src/services/backup/import/validate.ts`），不会出现「网页能导入、CLI 说不行」。

```bash
pnpm install
pnpm build:cli                  # 构建单文件 CLI → dist-cli/dcopilot.mjs（pnpm build 也会一并构建）
node dist-cli/dcopilot.mjs --help
# 等价快捷方式：pnpm cli inspect backup.dcopilot
# 想直接输入 dcopilot：在仓库里 pnpm link --global（bin 字段指向 dist-cli/dcopilot.mjs）
```

| 命令 | 作用 |
| --- | --- |
| `dcopilot inspect <file.dcopilot> [--json]` | 项目（含各表行数）/ 假设 / 实验 / 决策 / 健康摘要；不带 `--json` 输出可读文本 |
| `dcopilot health <file.dcopilot> [--fail-under <metric>=<threshold> ...] [--project <id|name>] [--json]` | 健康度比例；任一 `--fail-under` 不达标即退出码 1，可直接进 CI；`--project` 只算该项目并对其应用阈值 |
| `dcopilot diff <a.dcopilot> <b.dcopilot> [--json]` | 从 a 到 b 的增量：决策新增 / 被推翻、实验结论与状态变化、假设与项目状态变化 |
| `dcopilot --help` / `dcopilot --version` | 用法与版本（版本取自 `package.json`） |

**健康度指标**（比例 0–1；分母为 0 记 `n/a`；阈值为 0 时 `n/a` 视为不设要求（通过），正阈值仍不通过；定义写在 `--help` 里，与网页端健康摘要同源）：

- `assumptionsWithEvidence` —— 至少有一条「已记录结论」实验支撑的未归档假设占比
- `experimentsWithThreshold` —— 成功标准里写了数字的实验占比
- `contestedOpportunities` —— 至少有两个方案在竞争的机会占比
- `decisionsWithEvidence` —— 关联了至少一条「已记录结论」实验的决策占比

**`health --project <id|name>`**：只针对单个项目计算四项健康比例，`--fail-under` 阈值也只作用于该项目；文本与 `--json` 输出都只含该项目（文本多一行 `Project: <id>  <name>`，JSON 多一个 `project: { id, name }` 且 `projects` 只含该项）。匹配先按项目 **id**，再按项目**名**精确匹配；无匹配或同名多个项目都按用法错误退出 2。不带 `--project` 时行为与之前一致（整文件聚合）。

```bash
dcopilot health backup.dcopilot --project p1 --fail-under assumptionsWithEvidence=0.5
dcopilot health backup.dcopilot --project "对账助手" --json
```

**退出码**：`0` 成功；`1` health 阈值不达标；`2` 用法 / 参数错误（未知命令或选项、文件个数不对、`--fail-under` 写法有误、`--project` 无匹配或同名歧义）；`3` 文件不存在或不可读、JSON 解析失败、不是 `.dcopilot`、校验失败（schema / 重复 id / 引用断裂），以及 `formatVersion` 高于当前支持（明确报错，不静默降级）。

- 支持 `formatVersion` 1 / 2：旧文件在内存里走与网页端相同的迁移链后再校验，**不改动磁盘上的文件**。
- 体积上限与网页端一致（20 MB）；超过即按校验失败处理（退出码 3）。
- CLI 源码在 `cli/`（仅参数解析与呈现），构建配置 `vite.cli.config.ts` 复用已有 Vite，不新增依赖；产物是自包含的单个 `.mjs`（zod 已内联）。

## 插件

设置 → 插件（`/settings/plugins`）提供插件管理：导入、启停、配置、导出与卸载。完整的制作规范与示例字段见[插件作者指南](./examples/plugins/AUTHORING.md)。

- **`.dcplugin` 是什么**：一份 UTF-8 JSON 声明式插件包（上限 256 KB，清单契约 `dc-plugin/1`，`apiVersion: 1`）。v1 的声明式插件只包含五类**纯数据贡献**：AI 提示词模板、命令面板命令、报告骨架模板、只读小组件、界面词条（支持 8 语种词条引用）。没有代码执行、没有网络请求、不会读写项目数据；宿主仅按白名单渲染与执行（命令仅限站内导航 / 三个内置动作 / 复制文本，小组件仅限 9 个只读聚合查询与 9 个展示组件）。
- **内置插件（Tier A，5 个，默认启用）**：随应用发布，只能启停与配置（不可卸载 / 导出）。`export-watermark`（导出页脚 / 水印文本）、`evidence-coverage-widget`（证据覆盖率小组件）、`writing-style-rules`（在 AI 指令开头注入术语表与文风规则，未配置时零影响）、`report-template-pack`（决策评审 / 实验复盘 / 一页纸摘要 3 个报告骨架）、`evidence-first-prompts`（反方审查 / 行为信号 / 最低成本证据 / 证据台账 / 逐字引用 5 个提示词模板）。Tier A 运行时提供 `ai:before-run` / `report:before-export` 事件钩子、effect 自动撤销、配置变更重放与私有 KV（≤ 8 KB/值、≤ 256 KB/插件）。
- **示例包**：`public/plugins/samples/ux-research-pack.dcplugin`（插件页空态可直接下载）。导出的包为 canonical JSON，不含启停/配置/插件私有 KV；再次导入的 `integrity` 一致。
- **数据边界**：插件安装记录、启停/配置与私有 KV 是设备本地状态（IndexedDB 新增 `plugins` / `plugin_prefs` / `plugin_data` 三张表，库版本 v6），**不随 `.dcopilot` 导出/导入**；「清除项目数据」只清插件 KV（保留安装与开关），「初始化应用」全部清除。CSP、旧版本数据库与 `.dcopilot` 格式均不因插件改变。
- **不做什么**：v1 不做 Tier C（不受信任的任意 JS 执行）、不自动更新、不做遥测。需要代码能力的扩展以内置 Tier A 插件（`src/plugins/bundled/`）随应用发布。
- **注意**：内置插件的报告骨架与提示词模板目前只提供简体中文与英文词条，其余界面语言按回退链显示；默认启用 5 个，均可在插件页停用。

## 许可证与致谢

本项目自有源代码、文档与原创素材采用 [MIT](./LICENSE) 许可（Copyright (c) 2026 MRMU29）：可自由使用、修改与分发（含商用），须保留版权与许可声明。完整声明见 [NOTICE](./NOTICE)。

**第三方依赖**：仓库不复制第三方源码，依赖经 npm 安装并各自适用其许可。静态构建会把部分依赖打包进 `dist`，因此随产物分发 [`THIRD_PARTY_LICENSES.txt`](./public/THIRD_PARTY_LICENSES.txt)（线上访问 `/THIRD_PARTY_LICENSES.txt`），列出全部 63 个随产物分发的包、SPDX 与许可全文；其中含 Apache-2.0 的 Dexie `NOTICE`、`marked` 的三段许可文本、BSD-3-Clause 的 d3-ease 版权行。运行时依赖全为宽松许可（MIT / ISC / Apache-2.0 / BSD-3-Clause / 0BSD / MIT AND ISC，以及 DOMPurify 的 `MPL-2.0 OR Apache-2.0` 双许可，本项目选 Apache-2.0 分支），**无 GPL / AGPL / SSPL 或非商业许可**。构建期的 MPL-2.0（lightningcss）与 CC-BY-4.0（caniuse-lite 数据）不进入产物。

**品牌素材**：`public/brand-icon.svg` 为本项目原创 SVG（透明背景，非 AI 生成、无第三方素材），随本仓库 MIT 许可分发；界面图标为项目自绘内联 SVG，`screenshots/` 为本项目界面截图，未内嵌第三方字体。

**致谢**：React、Vite、Tailwind CSS、Dexie、React Router、dnd-kit、Recharts、Zod、marked、DOMPurify、html-to-image、Vitest 等上游项目，按各自许可证经 npm 依赖使用（见 `package.json`）。

**设计参考**：结构上采用 Teresa Torres 的机会解决方案树（OST）方法。

---

[报告问题](https://github.com/MRMU29/discovery-copilot-web/issues) · [源码](https://github.com/MRMU29/discovery-copilot-web) · [在线体验](https://discovery-copilot-web.pages.dev)

Discovery Copilot · 本地优先，数据自己掌握
