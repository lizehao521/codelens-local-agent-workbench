/**
 * 推演框架种子数据 —— 从 A-1 ~ A-14 真实裁决产物提取（督导逐轮确认的准确数字）。
 * 数据源：/workspace/codelens-*-verdict.md + codelens-decisions-log.md + repo-push git log。
 * 这不是编造的 demo 数据：轮次编号、finding 数、探针 PASS 数、真 bug、commit 均来自真实记录。
 */

export type FindingVerdict = '真 bug' | '修复' | '驳回' | '降级观察' | '设计确认' | '误报' | '对抗真 finding' | '已记录' | '已覆盖';
export type RoundPhase = '审计' | '修复' | '架构扩展' | '对抗裁决' | '落地' | '收官';

export interface Finding {
  id: string;
  side: 'A' | 'B' | '督导';
  severity: 'P0' | 'P1' | 'P2' | 'Critical' | 'High' | 'Medium' | '观察';
  summary: string;
  verdict: FindingVerdict;
  detail?: string;
}

export interface Probe {
  name: string;
  pass: number;
  total: number;
  note?: string;
}

export interface Decision {
  id: string;
  round: string;
  problem: string;
  type: string;
  disposition: string;
  status: string;
}

export interface Round {
  id: string;
  title: string;
  phase: RoundPhase;
  date: string;
  layer: string;
  summary: string;
  findings: Finding[];
  probes: Probe[];
  commit?: string;
  promoted: number;      // promote 到 CI 的判据数
  realBugs: number;      // 确认并修复的真 bug 数
  status: 'completed' | 'candidate-only' | 'landed';
  candidates?: string[]; // 本轮产出的候选模块路径（数据溯源）
}

export interface DuelEdge {
  from: 'A' | 'B';
  to: 'A' | 'B';
  round: string;
  findingCount: number;
  trueCount: number;
  topic: string;
}

// ── 轮次数据（按真实裁决提取）─────────────────────────────────────────────
export const ROUNDS: Round[] = [
  {
    id: 'A-1', title: 'A-1 双开审计 + 督导独立复验', phase: '审计', date: '2026-11-29',
    layer: 'L4 DataLayer', summary: '选域 react-parser / effect-preview，双开零工具审计 + B 复验 A 修复，督导写真裁决。',
    findings: [
      { id: 'A-1', side: 'A', severity: 'P1', summary: 'react-parser 四级降级 fail-closed 校验', verdict: '真 bug' },
      { id: 'B-1', side: 'B', severity: 'P1', summary: 'effect-preview replace 首匹配 + rename 可逆性只算源路径', verdict: '修复' },
    ],
    probes: [{ name: '督导写真复验', pass: 6, total: 6 }], realBugs: 2, promoted: 0, status: 'completed',
  },
  {
    id: 'A-2.1', title: 'A-2.1 DataLayer 契约审计', phase: '审计', date: '2026-11-29',
    layer: 'L4 DataLayer', summary: '补齐 DataLayer 仓储契约缺口，产出候选判据。',
    findings: [{ id: 'A-2.1', side: 'A', severity: 'P2', summary: '仓储层契约一致性', verdict: '修复' }],
    probes: [{ name: '写真探针', pass: 4, total: 4 }], realBugs: 1, promoted: 1, status: 'completed',
  },
  {
    id: 'A-2.2', title: 'A-2.2 Provider 适配层审计', phase: '审计', date: '2026-11-29',
    layer: 'L4 Provider', summary: '发现 rate-limit 目录锁 TOCTOU（D-04），A/B 均撞上游 429 后督导兜底。',
    findings: [
      { id: 'D-04', side: 'B', severity: 'P1', summary: 'rate-limit finally 无条件删锁，抢断后互斥失效', verdict: '真 bug', detail: 'A-6 修复：withLock 写 owner 令牌，仅 owner 匹配才删锁' },
    ],
    probes: [{ name: '写真探针', pass: 4, total: 4 }], realBugs: 1, promoted: 0, status: 'completed',
  },
  {
    id: 'A-2.3', title: 'A-2.3 MCP Client 审计', phase: '审计', date: '2026-11-29',
    layer: 'L4 MCP', summary: 'MCP 客户端双开审计，派单撞 429 改督导兜底。',
    findings: [{ id: 'A-2.3', side: 'A', severity: 'P2', summary: 'MCP 连接健壮性', verdict: '修复' }],
    probes: [{ name: '写真探针', pass: 5, total: 5 }], realBugs: 0, promoted: 1, status: 'completed',
  },
  {
    id: 'A-3', title: 'A-3 双开审计（零工具派单模式固化）', phase: '审计', date: '2026-11-29',
    layer: 'L3 执行/网络', summary: '发现多 toolcall 必撞 429，改用源码贴任务书 + 零工具调用模式，A/B 一次成功。',
    findings: [{ id: 'A-3', side: '督导', severity: '观察', summary: '派单模式从工具调用改为零工具', verdict: '设计确认' }],
    probes: [{ name: '流程验证', pass: 2, total: 2 }], realBugs: 0, promoted: 0, status: 'completed',
  },
  {
    id: 'A-4.1', title: 'A-4.1 L3 编排审计', phase: '审计', date: '2026-11-29',
    layer: 'L3 编排', summary: '执行层审计，空轮无真 bug。',
    findings: [], probes: [], realBugs: 0, promoted: 0, status: 'completed',
  },
  {
    id: 'A-4.2', title: 'A-4.2 会话恢复审计', phase: '修复', date: '2026-11-29',
    layer: 'L3 会话', summary: '恢复码重生补设备归属校验 + 判据。',
    findings: [{ id: 'A-4.2', side: 'A', severity: 'P1', summary: '恢复码重生缺设备归属校验', verdict: '修复' }],
    probes: [{ name: '写真探针', pass: 4, total: 4 }], realBugs: 1, promoted: 1,
    commit: '58623bc', status: 'completed',
  },
  {
    id: 'A-4.3', title: 'A-4.3 深判 baseUrl + 恢复扫描', phase: '修复', date: '2026-11-29',
    layer: 'L3 判据', summary: '深判 baseUrl 绕过 + 恢复码 500 上限修复，四段判据；驳回误报 D-17/D-18。',
    findings: [
      { id: 'D-18', side: 'A', severity: 'P2', summary: 'deepJudge timeoutMs 无上限（误报：下游 clampTimeout 钳制）', verdict: '误报' },
      { id: 'D-17', side: 'A', severity: 'P2', summary: 'plugins.toggle 无存在性校验（修复有害，驳回）', verdict: '驳回' },
    ],
    probes: [{ name: '写真探针', pass: 6, total: 6 }], realBugs: 2, promoted: 2,
    commit: '2b4789b', status: 'completed',
  },
  {
    id: 'A-5', title: 'A-5 L3 前端联调审计', phase: '审计', date: '2026-11-29',
    layer: 'L3 前端', summary: 'ProviderZone AbortController 竞态（D-20 降级待排期），派单 47KB 撞字符上限（D-21）。',
    findings: [{ id: 'D-20', side: 'B', severity: 'P2', summary: 'AbortController 覆盖竞态（低危，待排期）', verdict: '降级观察' }],
    probes: [], realBugs: 0, promoted: 0,
    commit: 'bbb9855', status: 'completed',
  },
  {
    id: 'A-6', title: 'A-6 真 bug 修复闭环', phase: '修复', date: '2026-11-29',
    layer: 'L3 工具', summary: '修复 rate-limit owner 令牌 TOCTOU（D-04），红4FAIL→绿4PASS，行为级复验。',
    findings: [{ id: 'D-04', side: 'B', severity: 'P1', summary: '目录锁抢断 TOCTOU', verdict: '修复', detail: 'shouldReleaseLock owner 令牌，写真探针复现→判据红→绿' }],
    probes: [{ name: '红基线', pass: 4, total: 4 }, { name: '绿基线', pass: 4, total: 4 }], realBugs: 1, promoted: 0,
    commit: '344247b', status: 'completed',
  },
  {
    id: 'A-7', title: 'A-7 遗留问题结案 + 判据 promote', phase: '收官', date: '2026-11-29',
    layer: '全局', summary: 'D-02 密钥零落盘结案、D-03 授权 promote 14 条判据、D-10 架构决定维持现状。',
    findings: [
      { id: 'D-02', side: '督导', severity: '观察', summary: 'nvapi key 零真值落盘，代码层无缺口', verdict: '设计确认' },
      { id: 'D-10', side: 'A', severity: 'P1', summary: '审批后跳过 AI 复核（架构决定：人类审批优先）', verdict: '设计确认' },
    ],
    probes: [{ name: '14 条判据全绿', pass: 67, total: 67 }], realBugs: 0, promoted: 14,
    commit: '9863078', status: 'completed',
  },
  {
    id: 'A-8', title: 'A-8 输出纪律强化轮', phase: '审计', date: '2026-11-29',
    layer: 'L3', summary: '派单输出截断/502，加强输出纪律 + maxTokens 8000 后重派成功。',
    findings: [{ id: 'A-8', side: '督导', severity: '观察', summary: '模型吞键名/截断（流程问题）', verdict: '设计确认' }],
    probes: [], realBugs: 0, promoted: 0, status: 'completed',
  },
  {
    id: 'A-9a', title: 'A-9a L3 执行/网络/解析面第二轮', phase: '审计', date: '2026-11-29',
    layer: 'L3 执行面', summary: '12 条 finding，探针 21/21 + 追调用方全驳回/降级，零真 bug。',
    findings: [
      { id: 'A-1', side: 'A', severity: 'P0', summary: 'mock toolcall TOCTOU（降级观察：sync 版无 await 不可打断）', verdict: '降级观察' },
      { id: 'B-1', side: 'B', severity: 'P1', summary: 'MCP annotations 信任（架构决定：用户主动接入）', verdict: '设计确认' },
    ],
    probes: [{ name: '写真探针', pass: 21, total: 21 }], realBugs: 0, promoted: 0, status: 'completed',
  },
  {
    id: 'A-9b', title: 'A-9b L3 写入/策略/锻造第二轮', phase: '审计', date: '2026-11-29',
    layer: 'L3 写入面', summary: '10 条 finding，探针 19/19 + 注入实证，P0 模板注入多种 payload 均无法构造，零真 bug。',
    findings: [
      { id: 'B-1', side: 'B', severity: 'P0', summary: '模板注入（实证：引号总被转义，最坏语法错非 RCE）', verdict: '驳回' },
      { id: 'B-3', side: 'B', severity: 'P1', summary: 'execSync 路径受 NAME_RE 约束不可注入', verdict: '驳回' },
    ],
    probes: [{ name: '写真探针', pass: 19, total: 19 }], realBugs: 0, promoted: 0, status: 'completed',
  },
  {
    id: 'A-10a', title: 'A-10a L2/L1 深层纯逻辑', phase: '审计', date: '2026-11-29',
    layer: 'L2/L1 judge', summary: '12 条 finding，探针 6/6 + 追调用方，零真 bug。',
    findings: [{ id: 'B-1', side: 'B', severity: 'P1', summary: 'status 未校验（activeItemId 由 selectActiveItem 派生）', verdict: '驳回' }],
    probes: [{ name: '写真探针', pass: 6, total: 6 }], realBugs: 0, promoted: 0, status: 'completed',
  },
  {
    id: 'A-10b', title: 'A-10b L2/L1 Eval 模块', phase: '审计', date: '2026-11-29',
    layer: 'L2/L1 eval', summary: '12 条 finding，探针 5/5，零真 bug。',
    findings: [{ id: 'A-1', side: 'A', severity: 'P2', summary: 'id 受 ID_RE 约束不可穿越', verdict: '驳回' }],
    probes: [{ name: '写真探针', pass: 5, total: 5 }], realBugs: 0, promoted: 0, status: 'completed',
  },
  {
    id: 'A-11', title: 'A-11 第二轮收官复验', phase: '收官', date: '2026-11-29',
    layer: '全局', summary: '全量 242/2424/1skipped，CI 21/100，typecheck EXIT=0，零真 bug 收官。',
    findings: [], probes: [{ name: '全量验收', pass: 2424, total: 2424 }],
    realBugs: 0, promoted: 0, status: 'completed',
  },
  {
    id: 'A-12', title: 'A-12 π 自更新单调接受护栏', phase: '对抗裁决', date: '2026-11-29',
    layer: '自进化安全', summary: '联网定位 Misevolution 缺口，双开互攻各含 P0 fail-open 且互补，督导综合成终版护栏。',
    findings: [
      { id: 'DUEL-A-1', side: 'A', severity: 'P0', summary: 'B 的 critical 空集/缺键 fail-open', verdict: '对抗真 finding' },
      { id: 'DUEL-B-1', side: 'B', severity: 'P0', summary: 'A 的关键判据缺失/digest/baseVersion', verdict: '对抗真 finding' },
    ],
    probes: [{ name: '写真探针', pass: 14, total: 14 }], realBugs: 0, promoted: 0,
    commit: 'd11f813', status: 'candidate-only',
  },
  {
    id: 'A-13', title: 'A-13 统一 Agent Harness 分层骨架', phase: '架构扩展', date: '2026-11-29',
    layer: '整体架构', summary: '双开各写一整层架构模块，对抗互审各 8 条 finding，督导写真 17/17 修 2 真 bug。',
    findings: [
      { id: 'A-2', side: 'A', severity: 'P0', summary: '哈希字典序裁决冲突致事实翻转', verdict: '修复' },
      { id: 'B-1', side: 'B', severity: 'P0', summary: 'fork 权限仅写 metadata 无强制收窄', verdict: '修复' },
      { id: 'B-2', side: 'B', severity: 'P0', summary: 'steer 后旧循环仍在跑→双活跃', verdict: '修复' },
      { id: '督导', side: '督导', severity: 'P1', summary: 'A 代码语法错误 --indeg.get(v)! 不可编译', verdict: '真 bug' },
    ],
    probes: [{ name: '写真探针', pass: 17, total: 17 }], realBugs: 2, promoted: 0,
    commit: '1e865b0', status: 'candidate-only',
  },
  {
    id: 'A-14', title: 'A-14 统一权限契约治理层', phase: '对抗裁决', date: '2026-11-29',
    layer: '治理层', summary: '联网资料指导，双开编写后督导落代码，对抗互审 A5/B5，写真 51+17 修 3 真 bug。',
    findings: [
      { id: 'A-1', side: 'A', severity: 'P0', summary: 'decide 缺 kind 字段', verdict: '修复' },
      { id: 'A-2', side: 'A', severity: 'P1', summary: 'segmentMatch 中间 ** 误放行', verdict: '修复' },
      { id: 'B-5', side: 'B', severity: 'High', summary: '父 depth=-1 绕过委托层级', verdict: '修复' },
    ],
    probes: [{ name: '写真主探针', pass: 51, total: 51 }, { name: '督导独立对抗', pass: 17, total: 17 }],
    realBugs: 3, promoted: 0, commit: '0d02a77', status: 'candidate-only',
  },
  {
    id: 'A-14-L', title: 'A-14 落地（用户授权）', phase: '落地', date: '2026-11-29',
    layer: '治理层落地', summary: '用户授权改 src + promote CI，丢双开审查，写真修 4 真 bug，行数棘轮压缩达标。',
    findings: [
      { id: 'A-1', side: 'A', severity: 'Critical', summary: '硬编码兜底 key 可预测→伪造签名', verdict: '修复' },
      { id: 'A-2', side: 'A', severity: 'High', summary: 'approval/resume 两处未注入 contractGate', verdict: '修复' },
      { id: 'A-5', side: 'A', severity: 'Medium', summary: '资源路径 cap 前缀致自定义约束失效', verdict: '修复' },
      { id: '督导', side: '督导', severity: 'P1', summary: '带点工具名 calc.evaluate 误判 mcp.call', verdict: '真 bug' },
    ],
    probes: [{ name: '落地写真探针', pass: 11, total: 11 }, { name: 'CI 判据', pass: 117, total: 117 }],
    realBugs: 4, promoted: 17, commit: '3a4f338', status: 'landed',
  },
  {
    id: 'A-15', title: 'A-15 预算守卫自治（BGA）', phase: '架构扩展', date: '2026-11-29',
    layer: '治理层 · 资源预算', summary: '从"能不能做"演进到"做多少"：pre-flight 分级预算 + token-velocity 熔断 + 委托预算天花板。首轮双开缺席督导兜底；key 恢复后真双开复核零击穿；用户授权落地：内核 promote + 装配层 B-F1~F5 + gateway 叠加 + CI 判据，写真修 1 装配层真 bug（探测竞态）。',
    findings: [
      { id: 'D-1', side: '督导', severity: 'P1', summary: 'NaN 样本注入 token-velocity 熔断→误判闭合绕过', verdict: '真 bug' },
      { id: 'D-2', side: '督导', severity: '观察', summary: '多次小委托累积超父 cap', verdict: '驳回' },
      { id: 'D-4', side: '督导', severity: '观察', summary: '边界恰好用满→degrade 软着陆', verdict: '设计确认' },
      { id: 'D-5', side: '督导', severity: '观察', summary: 'degrade 不 block 可被上层忽略', verdict: '设计确认' },
      { id: 'D-9', side: '督导', severity: '观察', summary: 'preflight/consume TOCTOU（纯函数层无共享态）', verdict: '设计确认' },
      { id: 'INFRA', side: '督导', severity: 'P1', summary: '首轮双开派单上游 401（NIM key 失效），按 D-08 督导兜底', verdict: '已记录' },
      { id: 'A-F1', side: 'A', severity: 'P1', summary: '负 usage 注入使预算反向增加', verdict: '驳回' },
      { id: 'A-F2', side: 'A', severity: '观察', summary: '请求携带预算外维度（customCost）新增无上限维度', verdict: '设计确认' },
      { id: 'A-F3', side: 'A', severity: '观察', summary: 'budget 为 NaN/Infinity→remaining 算 NaN', verdict: '已覆盖' },
      { id: 'A-F4', side: 'A', severity: '观察', summary: 'attenuateBudget 子集维度→隐性无限额度', verdict: '驳回' },
      { id: 'A-F5', side: 'A', severity: '观察', summary: 'velocityBreaker 空数组 0/0=NaN 触发 open', verdict: '驳回' },
      { id: 'B-F1', side: 'B', severity: 'P1', summary: 'attenuateBudget 仅检查不预留→并发超支', verdict: '设计确认' },
      { id: 'B-F2', side: 'B', severity: 'P1', summary: 'coolDown half-open 探测竞态', verdict: '设计确认' },
      { id: 'B-F3', side: 'B', severity: '观察', summary: '样本不随 closed 清零→即时再熔断', verdict: '设计确认' },
      { id: 'B-F4', side: 'B', severity: '观察', summary: 'consume 逐维相加非原子→可见中间态', verdict: '设计确认' },
      { id: 'B-F5', side: 'B', severity: '观察', summary: '委托链无深度限制→指数级放大', verdict: '驳回' },
      { id: 'L-1', side: '督导', severity: 'P1', summary: '落地写真抓出：B-F2 探测去重标记放在队列内致并发 probe 全生效（状态翻腾），修复为入队前同步占位', verdict: '真 bug' },
    ],
    probes: [{ name: 'A-15 写真主探针', pass: 46, total: 46 }, { name: '督导对抗探针', pass: 11, total: 11 }, { name: '真双开复核写真裁决', pass: 24, total: 24 }, { name: '落地判据（含装配层）', pass: 17, total: 17 }],
    realBugs: 2, promoted: 17, status: 'landed', commit: 'a427fd9',
    candidates: ['server/candidates/a15-budget-guard.candidate.ts', 'server/src/services/governance/budget-guard.ts', 'server/src/services/governance/budget-authority.ts', 'server/src/services/governance/budget-gate.ts'],
  },
];

// ── 对抗互审边 ────────────────────────────────────────────────────────────
export const DUELS: DuelEdge[] = [
  { from: 'A', to: 'B', round: 'A-12', findingCount: 4, trueCount: 3, topic: 'π 单调护栏 fail-open' },
  { from: 'B', to: 'A', round: 'A-12', findingCount: 4, trueCount: 3, topic: 'π 单调护栏 fail-open' },
  { from: 'A', to: 'B', round: 'A-13', findingCount: 8, trueCount: 5, topic: '资源装配/记忆治理' },
  { from: 'B', to: 'A', round: 'A-13', findingCount: 8, trueCount: 5, topic: '编排/会话谱系' },
  { from: 'A', to: 'B', round: 'A-14', findingCount: 5, trueCount: 3, topic: '决策点+审计链' },
  { from: 'B', to: 'A', round: 'A-14', findingCount: 5, trueCount: 2, topic: '契约内核+委托链' },
  { from: 'A', to: 'B', round: 'A-14-L', findingCount: 5, trueCount: 4, topic: '契约内核/撤销/权威' },
  { from: 'B', to: 'A', round: 'A-14-L', findingCount: 6, trueCount: 2, topic: '决策审计/gateway/装配' },
];

// ── 编排六阶段模板 ────────────────────────────────────────────────────────
export const PIPELINE_STAGES = [
  { key: 'dispatch', label: '派单', desc: '零工具任务书注入 A/B 双开' },
  { key: 'write', label: '编写', desc: 'Rsi/π 自编写代码 / 审计' },
  { key: 'duel', label: '对抗', desc: 'A 攻 B / B 攻 A 互审' },
  { key: 'arbitrate', label: '仲裁', desc: '督导写真探针 + 追调用方' },
  { key: 'accept', label: '验收', desc: '全量/CI/typecheck/红线核对' },
  { key: 'push', label: '推送', desc: '同步镜像 + commit + push' },
] as const;

// ── 写真探针用例库（真实探针）──────────────────────────────────────────────
export interface ProbeCase { id: string; round: string; name: string; category: string; status: 'pass' | 'fail'; note: string; }
export const PROBE_CASES: ProbeCase[] = [
  { id: 'A14-T1', round: 'A-14', name: '数组顺序无关的规范化签名', category: '契约内核', status: 'pass', note: 'canonicalPayload 排序' },
  { id: 'A14-T4', round: 'A-14', name: 'audience 前缀不绕过', category: '契约内核', status: 'pass', note: '分段子域匹配' },
  { id: 'A14-T11', round: 'A-14', name: '未签名失败 fail-closed', category: '委托链', status: 'pass', note: 'sign 返回 null' },
  { id: 'A14-T14', round: 'A-14', name: 'depth=MAX 边界拒绝', category: '委托链', status: 'pass', note: '跳数上限' },
  { id: 'A14-T16', round: 'A-14', name: '契约摘要不符被检测', category: '审计链', status: 'pass', note: 'verifyChain 换约检测' },
  { id: 'A14-T17', round: 'A-14', name: '断链被检测', category: '审计链', status: 'pass', note: 'prevHash 衔接' },
  { id: 'LAND-F1', round: 'A-14-L', name: '随机密钥不可预测', category: '落地修复', status: 'pass', note: '两次构造不同' },
  { id: 'LAND-F2', round: 'A-14-L', name: '带点工具名映射 other', category: '落地修复', status: 'pass', note: 'calc.evaluate' },
  { id: 'LAND-F3', round: 'A-14-L', name: '自定义 allowPaths 可匹配', category: '落地修复', status: 'pass', note: '资源无 cap 前缀' },
];

// ── 决策日志（D-29 ~ D-39 关键项）──────────────────────────────────────────
export const DECISIONS: Decision[] = [
  { id: 'D-29', round: 'A-11', problem: '全局收官复验', type: '验收', disposition: '全量 242/2424，CI 21/100，typecheck EXIT=0，零真 bug 收官', status: '✅ 全绿收官' },
  { id: 'D-30', round: 'A-12', problem: '定位 π 自更新 Misevolution 缺口', type: '架构扩展', disposition: '双开互攻产出互补 P0，督导综合单调接受护栏，写真 14/14', status: '✅ 对抗裁决完成' },
  { id: 'D-31', round: 'A-12', problem: '候选 promote 与集成边界', type: '决策/授权', disposition: '候选留 candidates，未 promote，需单独授权', status: '待授权' },
  { id: 'D-32', round: 'A-13', problem: '整体架构优化扩展 + 架构分层', type: '架构扩展', disposition: '联网资料包注入双开，各写一整层架构模块', status: '✅ 资料已给' },
  { id: 'D-33', round: 'A-13', problem: '双开对抗互审 + 写真裁决', type: '对抗裁决', disposition: '各 8 条 finding，写真 17/17 修 2 真 bug', status: '✅ 对抗裁决完成' },
  { id: 'D-34', round: 'A-13', problem: '终版骨架 + promote 边界', type: '决策/授权', disposition: '未 promote，推送 1e865b0', status: '已推送候选' },
  { id: 'D-39', round: 'A-14-L', problem: '用户授权完整落地 + 双开研究', type: '授权/落地', disposition: '改 src/CI + 撤销登记簿，写真修 4 真 bug，行数棘轮压缩达标', status: '✅ 落地完成并推送' },
  { id: 'D-41', round: 'A-15', problem: '四方向五层重组 + A-15 预算守卫 + 双开缺席', type: '架构扩展/流程', disposition: 'L0~L4 五层闭环建成；A-15 候选写真 46/46 修 1 真 bug（NaN 熔断绕过），未 promote；双开派单上游 401，按 D-08 督导兜底如实记录', status: '✅ 候选完成，双开待 key 恢复复核' },
  { id: 'D-42', round: 'A-15', problem: '两把 NIM key 恢复→真双开复核 A-15', type: '对抗裁决', disposition: 'key 实测 models/chat 均 200、目标模型实调成功。首轮 4KB 任务书把 8192 completion 全烧在 reasoning（输出截断），精简到 1KB 重派成功（A 97 条/B 108 条输出）。双开各 5 条 finding，写真 24/24 裁决：真 bug 0/驳回 4/设计确认 5/已覆盖 1——零击穿，候选未被推翻。A 侧误判源于简化语义漏校验分支，B 侧 5 条均把纯函数无状态误归为内核 bug（属装配层）。候选仍未 promote/未接入 src（红线需单独授权）', status: '✅ 真双开复核完成，零击穿，待授权 promote' },
  { id: 'D-43', round: 'A-15', problem: '用户授权 A-15 promote：改 src + CI + 装配层 B-F1~F5', type: '授权/落地', disposition: '红基线 TDD：判据先 FAIL（Cannot find budget-guard.js）→落地后 17/17 全绿。三个模块：budget-guard.ts（内核 promote，与 candidate 12/12 行为一致）、budget-authority.ts（B-F1/F4 串行队列原子预留、B-F2 探测入队前同步去重、B-F3 闭合清窗、B-F5 委托记账+深度上限）、budget-gate.ts（无 ctx 原样返回，熔断/preflight block 拦截）。四处 gateway 注入 + runtime 装配，全部可选 ctx 向后兼容。写真修 1 装配层真 bug（B-F2 去重标记从队列内移到入队前，否则并发 probe 全生效致状态翻腾）。验收：CI 23 文件/134 passed、全量 242 文件/2424 passed、typecheck 0、行数棘轮 678/678、写真 46/46+24/24。推送 a109364→a427fd9', status: '✅ 已授权落地并推送' },
  { id: 'D-44', round: 'A-15', problem: '维修派单任务书过长致 reasoning 烧光', type: '工程维修', disposition: '量化根因：4.8KB 任务书→completion 8192 全烧→输出 1 条截断；1.5KB→completion 1.7k→输出 97~108 条。产出 codelens-taskbook-guard.mjs（阈值 2500B/1800tok + 冗余模式检测，自证 6/6）+ dispatch4.mjs（门禁前置，超阈 exit 3）。写真修 1 真 bug：guard 被 import 时顶层 CLI 误执行把参数当文件名，加 main 守卫解决。双向写真：长书被拒、短书放行（completion 38）', status: '✅ 维修完成' },
];

export const META = {
  project: 'CodeLens Rsi/π 自迭代推演框架',
  version: '1.0.0',
  generatedAt: new Date().toISOString(),
  totals: {
    rounds: ROUNDS.length,
    findings: ROUNDS.reduce((s, r) => s + r.findings.length, 0),
    realBugs: ROUNDS.reduce((s, r) => s + r.realBugs, 0),
    promoted: ROUNDS.reduce((s, r) => s + r.promoted, 0),
    commits: ROUNDS.filter(r => r.commit).length,
    // 写真探针断言数：排除全量验收（2424 个单测不是写真探针），只统计写真/红基线/CI 判据
    probes: ROUNDS.reduce((s, r) => s + r.probes
      .filter(p => !p.name.includes('全量验收'))
      .reduce((a, p) => a + p.total, 0), 0),
  },
};
