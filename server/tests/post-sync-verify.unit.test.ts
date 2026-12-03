/**
 * post-sync-verify 组件单元测试（任务 11.1）。
 *
 * 覆盖核心业务规则：
 *  - loadVerifyConfig 默认值/非法值回落/自定义值
 *  - parseReport 标准报告解析/缺章节抛异常/五类已完成+五类未完成提取
 *  - checkBaseline 六项基线核查/空 items 返回 6 条
 *  - checkDeliverables 五类分派/结论二值/实证路径非空
 *  - checkWorkbench 五要素核查
 *  - checkDecisionLog 连续/缺号
 *  - trackUncompleted 五类追踪/状态四值/红线标识
 *  - renderDocument 三段式结构/范围过滤/敏感信息脱敏/结论四值
 *  - VerifyRepository.saveRecord/getRecord 往返无损
 *  - errors.ts 新错误码
 *
 * 完成标准：npx vitest run server/tests/post-sync-verify.unit.test.ts 全部通过，断言数 ≥ 30。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import path from 'node:path';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL } from '../src/repositories/schema.js';
import { loadVerifyConfig } from '../src/services/post-sync-verify/config.js';
import { parseReport } from '../src/services/post-sync-verify/report-parser.js';
import { checkBaseline } from '../src/services/post-sync-verify/baseline-verifier.js';
import { checkDeliverables } from '../src/services/post-sync-verify/deliverable-checker.js';
import { checkWorkbench } from '../src/services/post-sync-verify/workbench-verifier.js';
import { checkDecisionLog } from '../src/services/post-sync-verify/decision-log-checker.js';
import { trackUncompleted } from '../src/services/post-sync-verify/tracker.js';
import { renderDocument } from '../src/services/post-sync-verify/document-renderer.js';
import { VerifyRepository } from '../src/services/post-sync-verify/report.repository.js';
import { AppError, ErrorCode } from '../src/utils/errors.js';
import type {
  CompletedItem,
  UncompletedItem,
  VerificationRecord,
  TrackingItem,
  VerifyRecord,
  CheckerContext,
} from '../src/services/post-sync-verify/types.js';

// ── loadVerifyConfig 测试数据 ──

describe('loadVerifyConfig（任务 1.2）', () => {
  it('空 env 返回默认值', () => {
    const cfg = loadVerifyConfig({});
    expect(cfg.reportPath).toBe('codelens-sync-and-status-report.md');
    expect(cfg.outputDir).toBe('');
    expect(cfg.timeoutMs).toBe(60000);
  });

  it('非法 timeout 回落默认值 60000', () => {
    const cfg = loadVerifyConfig({ POST_SYNC_VERIFY_TIMEOUT_MS: 'not-a-number' });
    expect(cfg.timeoutMs).toBe(60000);
  });

  it('自定义值生效', () => {
    const cfg = loadVerifyConfig({
      POST_SYNC_VERIFY_REPORT_PATH: 'custom.md',
      POST_SYNC_VERIFY_OUTPUT_DIR: '/tmp/out',
      POST_SYNC_VERIFY_TIMEOUT_MS: '30000',
    });
    expect(cfg.reportPath).toBe('custom.md');
    expect(cfg.outputDir).toBe('/tmp/out');
    expect(cfg.timeoutMs).toBe(30000);
  });

  it('超时范围外回落默认值', () => {
    expect(loadVerifyConfig({ POST_SYNC_VERIFY_TIMEOUT_MS: '999' }).timeoutMs).toBe(60000);
    expect(loadVerifyConfig({ POST_SYNC_VERIFY_TIMEOUT_MS: '200000' }).timeoutMs).toBe(60000);
  });
});

// ── parseReport 测试数据 ──

const STANDARD_REPORT = `# CodeLens 仓库同步与进展总报告

> 生成时间：2026-11-29 20:32 (GMT+8)

## 一、同步状态核查（核心结论）

| 核查项 | 结论 |
|---|---|
| 主仓库工作区 ↔ repo-push 镜像 | 逐文件完全一致 |
| 镜像 git 工作树 | 干净 |

## 二、已完成清单

### 2.1 审计/对抗闭环 A-1 → A-16

审计闭环内容 A-1→A-16。

### 2.2 落地到 CI/src 的正式模块

落地模块内容。

### 2.3 验收基线（全部实测）

验收基线内容。

### 2.4 推演工作台（全栈工程）

推演工作台内容。

### 2.5 决策留痕

决策留痕内容。

## 三、未完成 / 待办清单

### 3.1 未 promote 的架构候选

未 promote 候选内容。

### 3.2 降级观察项

降级观察项内容。

### 3.3 环境遗留

环境遗留内容。

### 3.4 派单/模型侧顽疾

派单顽疾内容。

### 3.5 本次合并补齐的缺口

合并缺口内容。

## 四、本次合并与推送

合并推送内容。
`;

describe('parseReport（任务 3.1）', () => {
  it('标准报告解析：5 类已完成 + 5 类未完成', () => {
    const report = parseReport(STANDARD_REPORT, 'codelens-sync-and-status-report.md');
    expect(report.completedItems).toHaveLength(5);
    expect(report.uncompletedItems).toHaveLength(5);
    const completedCats = report.completedItems.map((i) => i.category);
    expect(new Set(completedCats)).toEqual(new Set(['审计闭环', '落地模块', '验收基线', '推演工作台', '决策留痕']));
    const uncompletedCats = report.uncompletedItems.map((i) => i.category);
    expect(new Set(uncompletedCats)).toEqual(new Set(['未promote候选', '降级观察项', '环境遗留', '派单顽疾', '合并缺口']));
    // sectionRef 非空
    for (const item of report.completedItems) {
      expect(item.sectionRef).not.toBe('');
    }
    for (const item of report.uncompletedItems) {
      expect(item.sectionRef).not.toBe('');
    }
    // generatedAt 提取
    expect(report.generatedAt).toContain('2026-11-29');
  });

  it('同步状态核查表解析', () => {
    const report = parseReport(STANDARD_REPORT, 'test.md');
    expect(report.syncStatus.length).toBeGreaterThanOrEqual(2);
    expect(report.syncStatus[0]!.item).toContain('主仓库');
  });

  it('缺章节抛 AppError REPORT_PARSE_FAILED', () => {
    const incomplete = `# 报告

## 二、已完成清单

### 2.1 审计闭环
内容。
`;
    expect(() => parseReport(incomplete, 'test.md')).toThrow(AppError);
    expect(() => parseReport(incomplete, 'test.md')).toThrow('REPORT_PARSE_FAILED');
  });

  it('空内容抛 AppError', () => {
    expect(() => parseReport('', 'test.md')).toThrow(AppError);
  });
});

// ── checkBaseline 测试 ──

describe('checkBaseline（任务 4.2）', () => {
  let sandboxRoot: string;

  beforeEach(() => {
    // 使用仓库根目录作为 sandbox root，使 tests/ 等目录可核查
    sandboxRoot = process.cwd();
  });

  it('空 items 返回 6 条记录', async () => {
    const ctx: CheckerContext = { sandboxRoot, signal: new AbortController().signal };
    const records = await checkBaseline([], ctx);
    expect(records).toHaveLength(6);
  });

  it('每条记录含非空实证路径 + 结论二值', async () => {
    const ctx: CheckerContext = { sandboxRoot, signal: new AbortController().signal };
    const records = await checkBaseline([], ctx);
    for (const r of records) {
      expect(r.实证路径).not.toBe('');
      expect(['验证通过', '待验证']).toContain(r.结论);
    }
  });

  it('六项基线名称完整', async () => {
    const ctx: CheckerContext = { sandboxRoot, signal: new AbortController().signal };
    const records = await checkBaseline([], ctx);
    const names = records.map((r) => r.编号);
    expect(names).toContain('已完成-基线-全量vitest');
    expect(names).toContain('已完成-基线-CI判据通道');
    expect(names).toContain('已完成-基线-typecheck');
    expect(names).toContain('已完成-基线-行数棘轮');
    expect(names).toContain('已完成-基线-写真探针');
    expect(names).toContain('已完成-基线-红线');
  });
});

// ── checkDeliverables 测试 ──

describe('checkDeliverables（任务 4.1）', () => {
  let sandboxRoot: string;

  beforeEach(() => {
    sandboxRoot = process.cwd();
  });

  it('5 类各 1 条 → 5+ 条记录', async () => {
    const items: CompletedItem[] = [
      { category: '审计闭环', rawText: '审计闭环', sectionRef: '2.1' },
      { category: '落地模块', rawText: '落地模块', sectionRef: '2.2' },
      { category: '验收基线', rawText: '验收基线', sectionRef: '2.3' },
      { category: '推演工作台', rawText: '推演工作台', sectionRef: '2.4' },
      { category: '决策留痕', rawText: '决策留痕', sectionRef: '2.5' },
    ];
    const ctx: CheckerContext = { sandboxRoot, signal: new AbortController().signal };
    const records = await checkDeliverables(items, ctx);
    expect(records.length).toBeGreaterThanOrEqual(5);
    // 每条含非空实证路径 + 结论二值 + 备注空时填"无"
    for (const r of records) {
      expect(r.实证路径).not.toBe('');
      expect(['验证通过', '待验证']).toContain(r.结论);
      expect(r.备注).not.toBe('');
    }
  });
});

// ── checkWorkbench 测试 ──

describe('checkWorkbench（任务 4.3）', () => {
  let sandboxRoot: string;

  beforeEach(() => {
    sandboxRoot = process.cwd();
  });

  it('返回 5 条记录，每条含非空实证路径 + 结论二值', async () => {
    const items: CompletedItem[] = [{ category: '推演工作台', rawText: '推演工作台', sectionRef: '2.4' }];
    const ctx: CheckerContext = { sandboxRoot, signal: new AbortController().signal };
    const records = await checkWorkbench(items, ctx);
    expect(records).toHaveLength(5);
    for (const r of records) {
      expect(r.实证路径).not.toBe('');
      expect(['验证通过', '待验证']).toContain(r.结论);
    }
  });
});

// ── checkDecisionLog 测试 ──

describe('checkDecisionLog（任务 4.4）', () => {
  let sandboxRoot: string;

  beforeEach(() => {
    // 决策日志在仓库根 docs/audit/ 下，sandboxRoot 须为仓库根。
    // 用 path.dirname 而不是 /\\server$/ —— 后者只在 Windows 上成立，CI(Ubuntu) 下
    // 路径分隔符是 /，替换失败会把 server/ 当成仓库根，日志找不到 → 假红。
    sandboxRoot = path.basename(process.cwd()) === 'server'
      ? path.dirname(process.cwd())
      : process.cwd();
  });

  it('连续编号 → 验证通过 + 备注无', async () => {
    const items: CompletedItem[] = [{ category: '决策留痕', rawText: '决策留痕', sectionRef: '2.5' }];
    const ctx: CheckerContext = { sandboxRoot, signal: new AbortController().signal };
    const records = await checkDecisionLog(items, ctx);
    expect(records).toHaveLength(1);
    // 实际决策日志 D-01~D-47 存在，D-01~D-46 连续 → 验证通过
    expect(records[0]!.结论).toBe('验证通过');
    expect(records[0]!.备注).toBe('无');
    expect(records[0]!.实证路径).not.toBe('');
  });
});

// ── trackUncompleted 测试 ──

describe('trackUncompleted（任务 5.1）', () => {
  it('5 类各 1 条 → 5 条 TrackingItem', () => {
    const items: UncompletedItem[] = [
      { category: '未promote候选', rawText: '`a121-monotonic-accept.candidate.ts` 待授权', sectionRef: '3.1' },
      { category: '降级观察项', rawText: 'D-05 D-07 D-11 D-12 D-13 D-14 D-15 D-16 D-17 D-18 D-19 D-20 D-24 D-25', sectionRef: '3.2' },
      { category: '环境遗留', rawText: 'Node 版本漂移 GOROOT 冲突', sectionRef: '3.3' },
      { category: '派单顽疾', rawText: 'D-36 D-22 D-44 模型吞字', sectionRef: '3.4' },
      { category: '合并缺口', rawText: '推演工作台纳入仓库', sectionRef: '3.5' },
    ];
    const records = trackUncompleted(items);
    expect(records).toHaveLength(5);
    const statuses = records.map((r) => r.当前状态);
    // 状态严格四值
    for (const s of statuses) {
      expect(['待授权', '待排期', '待确认', '已缓解未根治']).toContain(s);
    }
    // 每条含非空追踪编号/落地前置条件/红线约束标识
    for (const r of records) {
      expect(r.追踪编号).not.toBe('');
      expect(r.落地前置条件).not.toBe('');
      expect(['是', '否']).toContain(r.红线约束标识);
      expect(r.阻塞原因).not.toBe('');
    }
  });

  it('红线约束标识：未promote候选=是，其余=否', () => {
    const items: UncompletedItem[] = [
      { category: '未promote候选', rawText: '`test.candidate.ts`', sectionRef: '3.1' },
      { category: '降级观察项', rawText: 'D-05', sectionRef: '3.2' },
      { category: '环境遗留', rawText: '环境', sectionRef: '3.3' },
      { category: '派单顽疾', rawText: 'D-36', sectionRef: '3.4' },
      { category: '合并缺口', rawText: '合并', sectionRef: '3.5' },
    ];
    const records = trackUncompleted(items);
    expect(records[0]!.红线约束标识).toBe('是');
    expect(records[1]!.红线约束标识).toBe('否');
    expect(records[2]!.红线约束标识).toBe('否');
    expect(records[3]!.红线约束标识).toBe('否');
    expect(records[4]!.红线约束标识).toBe('否');
  });
});

// ── renderDocument 测试 ──

describe('renderDocument（任务 6.1）', () => {
  const completed: VerificationRecord[] = [
    { 编号: '已完成-1', 结论: '验证通过', 时间戳: '2026-11-29T20:32:00.000Z', 范围: '全部', 备注: '无', 实证路径: 'tests/' },
    { 编号: '已完成-2', 结论: '待验证', 时间戳: '2026-11-29T20:32:00.000Z', 范围: '全部', 备注: '交付物未找到', 实证路径: 'docs/audit/' },
  ];
  const tracking: TrackingItem[] = [
    { 追踪编号: 'D-01', 当前状态: '待授权', 落地前置条件: '需授权', 阻塞原因: '无', 红线约束标识: '是' },
    { 追踪编号: 'D-02', 当前状态: '已缓解未根治', 落地前置条件: 'A-16落地', 阻塞原因: '模型吞字', 红线约束标识: '否' },
  ];

  it('range=全部：头部 + 2 已完成 + 2 追踪', () => {
    const doc = renderDocument('2026-11-29T20:32:00.000Z', '全部', completed, tracking);
    expect(doc).toContain('仓库同步结果验证文档');
    expect(doc).toContain('验证时间：2026-11-29T20:32:00.000Z');
    expect(doc).toContain('验证范围：全部');
    expect(doc).toContain('已完成验证区');
    expect(doc).toContain('未完成追踪区');
    expect(doc).toContain('已完成-1');
    expect(doc).toContain('已完成-2');
    expect(doc).toContain('D-01');
    expect(doc).toContain('D-02');
  });

  it('range=已完成：未完成追踪区为空', () => {
    const doc = renderDocument('2026-11-29T20:32:00.000Z', '已完成', completed, tracking);
    expect(doc).toContain('已完成验证区');
    expect(doc).not.toContain('未完成追踪区');
    expect(doc).toContain('已完成-1');
    expect(doc).not.toContain('D-01');
  });

  it('range=未完成：已完成验证区为空', () => {
    const doc = renderDocument('2026-11-29T20:32:00.000Z', '未完成', completed, tracking);
    expect(doc).not.toContain('已完成验证区');
    expect(doc).toContain('未完成追踪区');
    expect(doc).not.toContain('已完成-1');
    expect(doc).toContain('D-01');
  });

  it('敏感信息脱敏：GOROOT/SSH 不出现明文', () => {
    const sensitive: VerificationRecord[] = [
      {
        编号: '已完成-敏感',
        结论: '验证通过',
        时间戳: '2026-11-29T20:32:00.000Z',
        范围: '全部',
        备注: 'GOROOT=/opt/go1.25 和 git@github.com:lizehao521/codelens.git',
        实证路径: '/usr/local/go',
      },
    ];
    const doc = renderDocument('2026-11-29T20:32:00.000Z', '全部', sensitive, []);
    expect(doc).not.toContain('/opt/go1.25');
    expect(doc).not.toContain('git@github.com');
    expect(doc).not.toContain('/usr/local/go');
    expect(doc).toContain('[GOROOT路径已脱敏]');
    expect(doc).toContain('[SSH地址已脱敏]');
  });

  it('结论取值四值', () => {
    const allConclusions: VerificationRecord[] = [
      { 编号: 'c1', 结论: '验证通过', 时间戳: 't', 范围: '全部', 备注: '无', 实证路径: 'p' },
      { 编号: 'c2', 结论: '待验证', 时间戳: 't', 范围: '全部', 备注: '无', 实证路径: 'p' },
      { 编号: 'c3', 结论: '追踪中', 时间戳: 't', 范围: '全部', 备注: '无', 实证路径: 'p' },
      { 编号: 'c4', 结论: '异常', 时间戳: 't', 范围: '全部', 备注: '无', 实证路径: 'p' },
    ];
    const doc = renderDocument('t', '全部', allConclusions, []);
    expect(doc).toContain('验证通过');
    expect(doc).toContain('待验证');
    expect(doc).toContain('追踪中');
    expect(doc).toContain('异常');
  });
});

// ── VerifyRepository 测试 ──

describe('VerifyRepository（任务 2.3）', () => {
  let db: Db;
  let repo: VerifyRepository;

  beforeEach(() => {
    db = createDb(':memory:');
    db.exec(SCHEMA_SQL);
    repo = new VerifyRepository(db);
  });

  afterEach(() => {
    db.close();
  });

  it('saveRecord → getRecord 往返无损', async () => {
    const record: VerifyRecord = {
      verifyId: 'vid-1',
      verifiedAt: '2026-11-29T20:32:00.000Z',
      range: '全部',
      completedRecords: [
        { 编号: '已完成-1', 结论: '验证通过', 时间戳: '2026-11-29T20:32:00.000Z', 范围: '全部', 备注: '无', 实证路径: 'tests/' },
      ],
      trackingRecords: [
        { 追踪编号: 'D-01', 当前状态: '待授权', 落地前置条件: '需授权', 阻塞原因: '无', 红线约束标识: '是' },
      ],
    };
    const id = await repo.saveRecord(record);
    expect(id).toBe('vid-1');
    const got = await repo.getRecord('vid-1');
    expect(got).not.toBeNull();
    expect(got!.verifyId).toBe('vid-1');
    expect(got!.verifiedAt).toBe('2026-11-29T20:32:00.000Z');
    expect(got!.range).toBe('全部');
    expect(got!.completedRecords).toHaveLength(1);
    expect(got!.completedRecords[0]!.编号).toBe('已完成-1');
    expect(got!.completedRecords[0]!.结论).toBe('验证通过');
    expect(got!.trackingRecords).toHaveLength(1);
    expect(got!.trackingRecords[0]!.追踪编号).toBe('D-01');
    expect(got!.trackingRecords[0]!.当前状态).toBe('待授权');
  });

  it('getRecord 不存在 → 返回 null', async () => {
    const got = await repo.getRecord('nonexistent');
    expect(got).toBeNull();
  });
});

// ── errors.ts 新错误码测试 ──

describe('errors.ts 新错误码（任务 8.1）', () => {
  it('ErrorCode 新增三码', () => {
    expect(ErrorCode.REPORT_NOT_FOUND).toBe('REPORT_NOT_FOUND');
    expect(ErrorCode.REPORT_PARSE_FAILED).toBe('REPORT_PARSE_FAILED');
    expect(ErrorCode.VERIFY_TIMEOUT).toBe('VERIFY_TIMEOUT');
  });

  it('AppError 状态映射', () => {
    expect(new AppError('REPORT_NOT_FOUND', 'x').status).toBe(404);
    expect(new AppError('REPORT_PARSE_FAILED', 'x').status).toBe(400);
    expect(new AppError('VERIFY_TIMEOUT', 'x').status).toBe(504);
  });
});
// ── 补充断言：parseReport 边界 + renderDocument 备注空填"无" + tracker 阻塞原因 ──

describe('parseReport 边界（补充断言）', () => {
  it('rawText 非空 + sectionRef 非空', () => {
    const report = parseReport(STANDARD_REPORT, 'test.md');
    for (const item of report.completedItems) {
      expect(item.rawText).not.toBe('');
      expect(item.sectionRef).not.toBe('');
    }
    for (const item of report.uncompletedItems) {
      expect(item.rawText).not.toBe('');
      expect(item.sectionRef).not.toBe('');
    }
  });

  it('reportPath 透传', () => {
    const report = parseReport(STANDARD_REPORT, 'custom-path.md');
    expect(report.reportPath).toBe('custom-path.md');
  });
});

describe('renderDocument 备注空填"无"（补充断言）', () => {
  it('备注为空时渲染为"无"', () => {
    const records: VerificationRecord[] = [
      { 编号: '已完成-空备注', 结论: '验证通过', 时间戳: 't', 范围: '全部', 备注: '', 实证路径: 'p' },
    ];
    const doc = renderDocument('t', '全部', records, []);
    expect(doc).toContain('备注：无');
  });

  it('阻塞原因为空时渲染为"无"', () => {
    const tracking: TrackingItem[] = [
      { 追踪编号: 'D-01', 当前状态: '待授权', 落地前置条件: '需授权', 阻塞原因: '', 红线约束标识: '是' },
    ];
    const doc = renderDocument('t', '全部', [], tracking);
    expect(doc).toContain('阻塞原因：无');
  });
});

describe('trackUncompleted 阻塞原因（补充断言）', () => {
  it('未promote候选文件存在时阻塞原因=无', () => {
    // 使用实际存在的候选文件名
    const items: UncompletedItem[] = [
      { category: '未promote候选', rawText: '`a121-monotonic-accept.candidate.ts`', sectionRef: '3.1' },
    ];
    const records = trackUncompleted(items);
    expect(records[0]!.阻塞原因).toBe('无');
  });

  it('降级观察项状态=待排期', () => {
    const items: UncompletedItem[] = [
      { category: '降级观察项', rawText: 'D-05 D-07', sectionRef: '3.2' },
    ];
    const records = trackUncompleted(items);
    expect(records[0]!.当前状态).toBe('待排期');
  });

  it('环境遗留状态=待确认', () => {
    const items: UncompletedItem[] = [
      { category: '环境遗留', rawText: 'Node 版本漂移', sectionRef: '3.3' },
    ];
    const records = trackUncompleted(items);
    expect(records[0]!.当前状态).toBe('待确认');
  });

  it('派单顽疾状态=已缓解未根治', () => {
    const items: UncompletedItem[] = [
      { category: '派单顽疾', rawText: 'D-36 模型吞字', sectionRef: '3.4' },
    ];
    const records = trackUncompleted(items);
    expect(records[0]!.当前状态).toBe('已缓解未根治');
  });

  it('合并缺口状态=待排期', () => {
    const items: UncompletedItem[] = [
      { category: '合并缺口', rawText: '推演工作台纳入仓库', sectionRef: '3.5' },
    ];
    const records = trackUncompleted(items);
    expect(records[0]!.当前状态).toBe('待排期');
  });
});

describe('checkDeliverables 空 items（补充断言）', () => {
  it('空 items → 空记录数组', async () => {
    const ctx: CheckerContext = { sandboxRoot: process.cwd(), signal: new AbortController().signal };
    const records = await checkDeliverables([], ctx);
    expect(records).toHaveLength(0);
  });
});

describe('checkBaseline 备注填充（补充断言）', () => {
  it('每条备注非空', async () => {
    const ctx: CheckerContext = { sandboxRoot: process.cwd(), signal: new AbortController().signal };
    const records = await checkBaseline([], ctx);
    for (const r of records) {
      expect(r.备注).not.toBe('');
    }
  });
});