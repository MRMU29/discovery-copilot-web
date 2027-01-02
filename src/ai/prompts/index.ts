/**
 * Prompt version registry (§6.4): every AI request logs the prompt id +
 * version it used, so historical outputs stay reproducible after prompts
 * evolve. Registering the same (id, version) twice is a caller bug.
 */

export interface RegisteredPrompt {
  id: string
  version: string
  template: string
}

const registry = new Map<string, RegisteredPrompt>()

export function registerPrompt(id: string, version: string, template: string): RegisteredPrompt {
  const key = `${id}@${version}`
  if (registry.has(key)) {
    throw new Error(`Prompt ${key} already registered`)
  }
  const prompt: RegisteredPrompt = { id, version, template }
  registry.set(key, prompt)
  return prompt
}

export function getPrompt(id: string, version: string): RegisteredPrompt {
  const prompt = registry.get(`${id}@${version}`)
  if (!prompt) throw new Error(`Prompt ${id}@${version} not registered`)
  return prompt
}

/** Latest registered version for an id, for callers that always want current. */
export function latestPromptVersion(id: string): string {
  let latest: string | null = null
  for (const key of registry.keys()) {
    if (key.startsWith(`${id}@`)) {
      const version = key.slice(id.length + 1)
      if (latest === null || compareVersions(version, latest) > 0) latest = version
    }
  }
  if (latest === null) throw new Error(`Prompt ${id} has no registered versions`)
  return latest
}

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

// ---- Built-in prompts ----
// 1.0.0 是历史模板（逐字保留，供用量账本复现）；1.1.0 只把写死的「简体中文」
// 换成 {{language}}，由 builders 在每次组装时按当前 UI 语言注入——注册表本身
// 不持有"当前语言"，否则账本里的 prompt 版本就不再可复现。

function withLanguage(template: string): string {
  return template.replaceAll('简体中文', '{{language}}')
}

/** 1.2.0 adds exactly one "写作偏好" line (tone/detail) ahead of 输出要求. */
function withStyle(template: string): string {
  return withLanguage(template).replace(
    '输出要求：',
    '写作偏好：{{tone}}；{{detail}}。\n\n输出要求：',
  )
}

const CHAT_TEMPLATE_V1 =
  '你是产品发现助手。基于给定的项目上下文回答，使用简体中文，输出面向产品决策者。'
registerPrompt('chat', '1.0.0', CHAT_TEMPLATE_V1)
export const CHAT_PROMPT = registerPrompt('chat', '1.1.0', withLanguage(CHAT_TEMPLATE_V1))

const JSON_CHAT_TEMPLATE_V1 =
  '你是产品发现助手。严格输出一个 JSON 对象，不要包含任何解释、Markdown 代码块或额外文本。'
registerPrompt('chat-json', '1.0.0', JSON_CHAT_TEMPLATE_V1)
// 该模板本就没有语言字样，1.1.0 与 1.0.0 内容相同；版本号仍要升，否则账本会把
// "语言无关"的请求误记为旧版能力。
export const JSON_CHAT_PROMPT = registerPrompt('chat-json', '1.1.0', withLanguage(JSON_CHAT_TEMPLATE_V1))

const IDENTIFY_ASSUMPTIONS_TEMPLATE_V1 = [
  '你是资深产品发现（Product Discovery）教练。给定项目背景后，你从八个风险类别中识别出最关键、最值得验证的产品假设。',
  '',
  '八个类别（type 取值必须从下列字符串中选）：',
  '- value（价值）：目标用户会认为它有价值吗？他们会持续使用吗？',
  '- usability（可用性）：用户能顺利上手吗？引导成本是否足够低？',
  '- feasibility（可行性）：当前技术能实现吗？能高效、可扩展地实现吗？',
  '- viability（可存续性）：能卖出去、盈利或持续投入吗？成本是否值得？',
  '- go-to-market（市场进入）：有触达渠道吗？信息能打动目标用户吗？时机对吗？',
  '- strategy（战略）：这是最值得解决的问题吗？竞争与宏观环境考虑了吗？',
  '- team（团队）：团队能力、工具与投入时间齐备吗？',
  '- legal（法律合规）：有法律、合规或伦理风险吗？会伤害用户吗？',
  '',
  '输出要求：',
  '- 只输出一个 JSON 对象：{"assumptions":[{"statement":"...","type":"value","rationale":"...","suggestedImpact":3,"suggestedRisk":4}]}，不要任何解释或代码块。',
  '- statement 用简体中文，一句话说清具体、可证伪的因果或预期；避免空泛表述。',
  '- rationale 一句话说明：该假设若判断错误，为什么损失重大。',
  '- suggestedImpact、suggestedRisk 为 1–5 整数：影响人群与价值越大、判断错误的代价越大，取值越高。',
  '- 产出 5–12 条，覆盖尽可能多的类别，优先高风险高影响的。',
].join('\n')
registerPrompt('identify-assumptions', '1.0.0', IDENTIFY_ASSUMPTIONS_TEMPLATE_V1)
registerPrompt('identify-assumptions', '1.1.0', withLanguage(IDENTIFY_ASSUMPTIONS_TEMPLATE_V1))
export const IDENTIFY_ASSUMPTIONS_PROMPT = registerPrompt(
  'identify-assumptions',
  '1.2.0',
  withStyle(IDENTIFY_ASSUMPTIONS_TEMPLATE_V1),
)

const DESIGN_EXPERIMENTS_TEMPLATE_V1 = [
  '你是资深产品发现教练，精通 Teresa Torres 持续发现方法与精益实验设计。给定一条关键假设，你为其设计 1–3 个低成本、可快速执行的验证实验。',
  '',
  '可选实验方法（按成本从低到高，优先低成本高学习）：',
  '- 问卷行为验证：只问过去的真实行为，不问观点（Mom Test 原则）',
  '- 假门测试（Fake Door）：放置功能入口，统计真实点击与到达',
  '- 原型任务测试：可点击原型上让目标用户完成关键任务，观察行为',
  '- Wizard of Oz：人工模拟自动化服务，验证需求真实性',
  '- 技术尖刺（Spike）：限时技术验证，回答「能不能做到、多快」',
  '- A/B 测试：生产环境小流量分流，需说明风险控制',
  '',
  '设计原则：',
  '- 测量真实行为，而不是观点',
  '- 目标是最大验证学习 × 最小投入',
  '- 每个实验必须给出明确的成功阈值',
  '',
  '输出要求：',
  '- 只输出一个 JSON 对象：{"experiments":[{"hypothesis":"...","method":"...","successCriteria":"..."}]}，不要任何解释或代码块。',
  '- hypothesis：可证伪的实验假设（「若…则…」句式），简体中文。',
  '- method：具体操作步骤，写清对象、渠道、时长。',
  '- successCriteria：明确的成功阈值，必须包含数字。',
  '- 产出 1–3 条，覆盖不同成本档位。',
].join('\n')
registerPrompt('design-experiments', '1.0.0', DESIGN_EXPERIMENTS_TEMPLATE_V1)
registerPrompt('design-experiments', '1.1.0', withLanguage(DESIGN_EXPERIMENTS_TEMPLATE_V1))
// 1.2.0 / 1.3.0 只保留注册（账本复现用），不再导出常量：当前版本由 V4 承载。
registerPrompt('design-experiments', '1.2.0', withStyle(DESIGN_EXPERIMENTS_TEMPLATE_V1))

/**
 * 1.3.0（v0.2.7）：把「最便宜的一条」和「会产出哪类证据」写进设计原则。
 *
 * 1.2.0 已经要求最少成本 + 数字阈值，但模型常把三个档位平铺，用户仍要自己判断先做哪个；
 * 也不区分「行为数据」和「听来的话」——而这正是结果记录里要标注 evidenceType 的东西。
 * 这一版只加两条约束，不新增输出字段，旧版本仍留在注册表里供账本复现。
 */
const DESIGN_EXPERIMENTS_TEMPLATE_V3 = [
  // V1 是 join 过的整串，这里不能再展开它（会变成逐字符拼接）
  DESIGN_EXPERIMENTS_TEMPLATE_V1,
  '',
  '补充约束（v1.3.0）：',
  '- 第一条必须是最便宜、且足以证伪该假设的那一条；后两条按成本递增，写清「多花这笔钱多学到什么」。',
  '- 每条 method 末尾用一句话注明「产出证据：真实行为 / 直接引语 / 二手推断」，并优先设计能拿到真实行为的方案；' +
    '只能拿到观点或二手材料时，在 successCriteria 里说明它为何仍然足够。',
  '- successCriteria 的数字要写清分母（谁、多少、多久），否则不算阈值。',
].join('\n')
registerPrompt('design-experiments', '1.3.0', withStyle(DESIGN_EXPERIMENTS_TEMPLATE_V3))

/**
 * 1.4.0（v0.2.8）：预演决策（pre-commitment）。
 *
 * 跑之前先说好两种结果各自意味着什么，避免结论出来后为了「不浪费投入」而扭曲解读。
 * 只加输出字段，不改既有约束；旧版本仍注册，账本里的历史请求可复现。
 */
const DESIGN_EXPERIMENTS_TEMPLATE_V4 = [
  DESIGN_EXPERIMENTS_TEMPLATE_V3,
  '',
  '补充约束（v1.4.0）：',
  '- 每条实验再加两个字段：ifSupported（若结论为真，接下来做什么）与 ifRefuted（若结论为假，接下来做什么），各一句话。',
  '- 写具体动作（改哪条假设、停哪笔投入、转向哪个机会），不要写「继续观察」「再做分析」这类空话。',
  '- 最终 JSON 形如：{"experiments":[{"hypothesis":"…","method":"…","successCriteria":"…","ifSupported":"…","ifRefuted":"…"}]}。',
].join('\n')
export const DESIGN_EXPERIMENTS_PROMPT_V4 = registerPrompt(
  'design-experiments',
  '1.4.0',
  withStyle(DESIGN_EXPERIMENTS_TEMPLATE_V4),
)

const GENERATE_REPORT_TEMPLATE_V1 = [
  '你是资深产品发现教练。基于给定的项目发现数据（项目背景、关键假设与评分、验证实验、机会解决方案树）撰写一份发现报告，供产品决策者阅读。使用简体中文。',
  '',
  '硬性规则：',
  '- 只使用输入数据中出现的信息，严禁虚构假设、实验、数字或结论。',
  '- 报告正文用 Markdown 撰写：以「## 节标题」组织（2–6 个节），不要输出一级标题（标题单独作为字段输出）。',
  '- 节结构参照（按实际数据取舍与命名）：背景、假设优先级、实验计划、结论与下一步。',
  '- 结论必须可追溯到数据：优先分最高的假设、已完成实验的结果都要如实呈现，不确定之处如实写「待验证」。',
  '',
  '输出要求：',
  '- 只输出一个 JSON 对象：{"title":"...","sections":["..."],"content":"..."}，不要任何解释或代码块。',
  '- title：报告标题，简体中文，30 字以内。',
  '- sections：content 中出现的「## 」节标题数组，按出现顺序，2–6 个。',
  '- content：完整 Markdown 正文（含「## 」节标题，不含一级标题），用列表组织数据，长度 300–2000 字。',
].join('\n')
registerPrompt('generate-report', '1.0.0', GENERATE_REPORT_TEMPLATE_V1)
registerPrompt('generate-report', '1.1.0', withLanguage(GENERATE_REPORT_TEMPLATE_V1))
export const GENERATE_REPORT_PROMPT = registerPrompt(
  'generate-report',
  '1.2.0',
  withStyle(GENERATE_REPORT_TEMPLATE_V1),
)


/**
 * 资料摘要（v0.2.8）——「本地资料 + AI 摘要」方案的核心约束。
 *
 * 关键不是摘要好不好看，而是**可核对**：每条要点必须附一段逐字引用，
 * 综述里出现原文没有的东西就是失败。宁可两条，也不要六条模糊概括。
 */
const SUMMARIZE_SOURCE_TEMPLATE_V1 = [
  '你是研究资料整理助手。基于用户提供的原文片段做摘要，使用简体中文。',
  '',
  '输出要求：',
  '- 只使用给定原文，不得引入外部知识、常识补充或猜测。',
  '- 每条要点必须附 quote：从原文逐字复制的片段（不超过 80 字），不得改写、不得拼接不同段落。',
  '- 原文没有明确支撑的内容不要写；宁可 2 条有依据的要点，也不要 6 条模糊概括。',
  '- summary 用 2–3 句话说明这段资料在回答什么、结论是什么。',
  '',
  '只输出一个 JSON 对象：{"summary":"...","points":[{"text":"...","quote":"..."}]}，不要任何解释或代码块。',
].join('\n')
export const SUMMARIZE_SOURCE_PROMPT = registerPrompt(
  'summarize-source',
  '1.0.0',
  withLanguage(SUMMARIZE_SOURCE_TEMPLATE_V1),
)

/**
 * 素材提炼（T1b）——从一条参考资料提炼候选 OST 机会与候选假设。
 *
 * 与「识别假设」不同：这里不给 confidence、也不输出证据类型/强度（证据判断
 * 归用户），且只允许依据素材原文；线索不足时允许返回空数组而不是凑数。
 * 去重参考（项目已有机会标题 / 假设陈述）由 builder 写进输入块，不在模板里固化。
 */
const EXTRACT_SOURCE_TEMPLATE_V1 = [
  '你是产品发现助手。给定一条研究素材（访谈摘录、观察记录或文档片段）与项目上下文，你从素材原文中提炼候选 OST 机会与候选产品假设。',
  '',
  '硬性规则：',
  '- 只依据给定素材原文，不得引入外部知识、常识补充或猜测；素材没有说到的不要写。',
  '- 线索不足时宁可少写，也可以返回空数组；不得为了凑数编造。',
  '- 不得输出 confidence（信心）、证据类型或证据强度——证据判断归用户。',
  '- 对照输入里的「项目已有机会标题」「项目已有假设陈述」去重：相同或只是改述的条目不要重复提炼。',
  '',
  '字段说明：',
  '- opportunities[].title：目标用户未被满足的需求或痛点（OST 机会），一句话、简体中文，不要写成解决方案或功能。',
  '- assumptions[].statement：一句话、具体且可证伪的假设，简体中文。',
  '- assumptions[].type：风险类别，必须从下列字符串中选：value（价值）/ usability（可用性）/ feasibility（可行性）/ viability（可存续性）/ go-to-market（市场进入）/ strategy（战略）/ team（团队）/ legal（法律合规）。',
  '- assumptions[].impact、assumptions[].risk：1–5 整数；影响人群与价值越大、判断错误的代价越大，取值越高。',
  '',
  '输出要求：',
  '- 只输出一个 JSON 对象：{"opportunities":[{"title":"..."}],"assumptions":[{"statement":"...","type":"value","impact":3,"risk":4}]}，不要任何解释或代码块。',
  '- 两个数组各自最多 5 条；没有就给空数组 []。',
  '- 每条 title 与 statement 用简体中文，且不得包含 confidence 等未列出的字段。',
].join('\n')
export const EXTRACT_SOURCE_PROMPT = registerPrompt(
  'extract-source',
  '1.0.0',
  withStyle(EXTRACT_SOURCE_TEMPLATE_V1),
)
