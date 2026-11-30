/**
 * post-sync-verify 组件安全性验证测试（任务 12.2）。
 *
 * 断言：
 *  - 验证过程只读（仓库文件 SHA256 前后不变）
 *  - 文档不含 GOROOT 路径/SSH 地址明文（正则扫描）
 *  - 红线保护对象（tests/、账本、tasks.json、CI 判据尺子）未被修改
 *  - reportPath 路径逃逸被 resolveInSandboxAsync 拒绝
 *
 * 完成标准：npx vitest run server/tests/post-sync-verify.security.test.ts 全部通过。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDb, type Db } from '../src/repositories/db.js';
import { SCHEMA_SQL, applyMigrations } from '../src/repositories/schema.js';
import { VerifyService } from '../src/services/post-sync-verify/verify.service.js';
import { VerifyRepository } from '../src/services/post-sync-verify/report.repository.js';
import { loadVerifyConfig } from '../src/services/post-sync-verify/config.js';
import { resolveInSandboxAsync } from '../src/tools/builtin/path-jail.js';
import type { VerifyRequest, VerifyExecutionContext } from '../src/services/post-sync-verify/types.js';

const SYNC_REPORT = `# 报告

> 生成时间：2026-11-29 20:32

## 一、同步状态核查

| 核查项 | 结论 |
|---|---|
| 主仓库工作区 ↔ repo-push 镜像 | 逐文件完全一致 |

## 二、已完成清单

### 2.1 审计/对抗闭环 A-1 → A-16
审计闭环内容。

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
`;

let db: Db;
let sandboxRoot: string;
let svc: VerifyService;

function ctx(): VerifyExecutionContext {
  return {
    sandboxRoot,
    signal: new AbortController().signal,
    reportProgress: () => {},
  };
}

/** 递归计算目录下所有文件的 SHA256 哈希。 */
function hashDir(dir: string): string {
  const hashes: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      hashes.push(hashDir(full));
    } else if (entry.isFile()) {
      const content = readFileSync(full);
      hashes.push(createHash('sha256').update(content).digest('hex'));
    }
  }
  hashes.sort();
  return createHash('sha256').update(hashes.join('|')).digest('hex');
}

beforeEach(() => {
  db = createDb(':memory:');
  db.exec(SCHEMA_SQL);
  applyMigrations(db);
  sandboxRoot = mkdtempSync(path.join(tmpdir(), 'codelens-verify-sec-'));
  const repo = new VerifyRepository(db);
  svc = new VerifyService(repo, loadVerifyConfig({}));
  writeFileSync(path.join(sandboxRoot, 'codelens-sync-and-status-report.md'), SYNC_REPORT, 'utf-8');
});

afterEach(() => {
  db.close();
  try { rmSync(sandboxRoot, { recursive: true, force: true }); } catch { /* noop */ }
});

describe('安全性验证（任务 12.2）', () => {
  it('验证过程只读：沙箱文件 SHA256 前后不变', async () => {
    // 在沙箱中创建交付物文件
    writeFileSync(path.join(sandboxRoot, 'test-file.txt'), 'test content', 'utf-8');
    const beforeHash = hashDir(sandboxRoot);
    const request: VerifyRequest = { reportPath: 'codelens-sync-and-status-report.md', range: '全部' };
    await svc.verify(request, ctx());
    const afterHash = hashDir(sandboxRoot);
    expect(afterHash).toBe(beforeHash);
  });

  it('文档不含 GOROOT 路径明文（正则扫描）', async () => {
    const sensitiveReport = `# 报告

> 生成时间：2026-11-29 20:32

## 一、同步状态核查

| 核查项 | 结论 |
|---|---|
| 远端 | 正常 |

## 二、已完成清单

### 2.1 审计/对抗闭环 A-1 → A-16
GOROOT=/opt/go1.25 冲突，/usr/local/go 默认。

### 2.2 落地到 CI/src 的正式模块
内容。

### 2.3 验收基线（全部实测）
内容。

### 2.4 推演工作台（全栈工程）
内容。

### 2.5 决策留痕
内容。

## 三、未完成 / 待办清单

### 3.1 未 promote 的架构候选
内容。

### 3.2 降级观察项
内容。

### 3.3 环境遗留
内容。

### 3.4 派单/模型侧顽疾
内容。

### 3.5 本次合并补齐的缺口
内容。
`;
    writeFileSync(path.join(sandboxRoot, 'codelens-sync-and-status-report.md'), sensitiveReport, 'utf-8');
    const request: VerifyRequest = { reportPath: 'codelens-sync-and-status-report.md', range: '全部' };
    const result = await svc.verify(request, ctx());
    // 正则扫描 GOROOT 路径明文
    expect(result.document).not.toMatch(/\/opt\/go\d+/);
    expect(result.document).not.toMatch(/\/usr\/local\/go/);
  });

  it('文档不含 SSH 地址明文（正则扫描）', async () => {
    const sensitiveReport = `# 报告

> 生成时间：2026-11-29 20:32

## 一、同步状态核查

| 核查项 | 结论 |
|---|---|
| 远端 | \`git@github.com:lizehao521/codelens.git\`（SSH 正常） |

## 二、已完成清单

### 2.1 审计/对抗闭环 A-1 → A-16
远端 git@github.com:lizehao521/codelens.git。

### 2.2 落地到 CI/src 的正式模块
内容。

### 2.3 验收基线（全部实测）
内容。

### 2.4 推演工作台（全栈工程）
内容。

### 2.5 决策留痕
内容。

## 三、未完成 / 待办清单

### 3.1 未 promote 的架构候选
内容。

### 3.2 降级观察项
内容。

### 3.3 环境遗留
内容。

### 3.4 派单/模型侧顽疾
内容。

### 3.5 本次合并补齐的缺口
内容。
`;
    writeFileSync(path.join(sandboxRoot, 'codelens-sync-and-status-report.md'), sensitiveReport, 'utf-8');
    const request: VerifyRequest = { reportPath: 'codelens-sync-and-status-report.md', range: '全部' };
    const result = await svc.verify(request, ctx());
    // 正则扫描 SSH 地址明文
    expect(result.document).not.toMatch(/git@[\w.-]+:[\w\/.-]+\.git/);
  });

  it('红线保护对象 tests/ 未被修改', async () => {
    const testsDir = path.join(process.cwd(), 'tests');
    const beforeHash = hashDir(testsDir);
    const request: VerifyRequest = { reportPath: 'codelens-sync-and-status-report.md', range: '全部' };
    await svc.verify(request, ctx());
    const afterHash = hashDir(testsDir);
    expect(afterHash).toBe(beforeHash);
  });

  it('reportPath 路径逃逸被 resolveInSandboxAsync 拒绝', async () => {
    // 尝试 .. 逃逸
    const jail = await resolveInSandboxAsync(sandboxRoot, '../etc/passwd', false);
    expect(jail.ok).toBe(false);
  });

  it('reportPath 绝对路径无 allowedDirs 被拒绝', async () => {
    const jail = await resolveInSandboxAsync(sandboxRoot, 'C:/Windows/System32', false);
    expect(jail.ok).toBe(false);
  });
});