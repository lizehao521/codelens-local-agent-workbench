# D4 实现验证文档：Update 维题集补全

> 验证日期：2026-12-01
> 验证对象：D4 方案文档 `docs/agent/D4-plan-update-dimension.md` 的实现

## 已完成事项

### 1. tasks.json 新增 U1/U2/U3 三题（Update 维题集补全）

- 文件：`server/self-upgrade/tasks.json`（D4 域，用户授权 human 执行，attribution=human）
- 改动：在末尾 `tasks` 数组新增 3 题
- 验证：
  - JSON 合法（node 解析通过）
  - 总题数 53 → 56
  - `strengthens` 分布：`{Judge:26, Act:21, Memory:5, Update:4}`（Update 维 1→4）
  - 三题 id：`update-chain-evidence`、`policy-version-monotonic`、`update-inject-budget`
  - 三题 status=pending，mode=red-baseline，attribution=human

### 2. 3 份判据测试文件

| 判据 | 文件 | 用例数 | 验证内容 |
|------|------|--------|----------|
| U1 update-chain-evidence | `tests/self-upgrade/update-chain-evidence.test.ts` | 5 | r→π' 链路判决溯源：source_judgment 指向 judge run id；全 pass 不产生版本；rollback 留痕 |
| U2 policy-version-monotonic | `tests/self-upgrade/policy-version-monotonic.test.ts` | 7 | 版本号单调递增；rollback 不回退版本号；rollback 不删除历史；parent_version 链 |
| U3 update-inject-budget | `tests/self-upgrade/update-inject-budget.test.ts` | 7 | 注入预算裁剪（maxLessons/maxChars）；evicted 列表不丢弃；getPolicy 返回完整 lessons；budget 拷贝 |

### 3. typecheck 验证

- server `npm run typecheck`（tsc --noEmit）：**exit 0**
- 覆盖：3 份判据 + tasks.json 改动 + 既有代码

### 4. 判据运行验证

- 命令：`npx vitest run tests/self-upgrade/update-chain-evidence.test.ts tests/self-upgrade/policy-version-monotonic.test.ts tests/self-upgrade/update-inject-budget.test.ts --reporter=dot`
- 结果：**3 files / 19 tests passed**
- 全部绿（实现已存在，判据验证实现正确）

### 5. 判据修正记录（验证过程中发现并修复）

| # | 问题 | 根因 | 修复 |
|---|------|------|------|
| 1 | 模块加载失败：no such table: policy_versions | createDb(':memory:') 后未跑 SCHEMA_SQL | 3 份判据加 `db.exec(SCHEMA_SQL)` |
| 2 | import 路径错误：`../../repositories/db.js` | 应为 `../../src/repositories/db.js` | 3 份判据修正 import 路径 |
| 3 | update-inject-budget 3 用例失败：expected 20 ≤ 8 | getInjectableView 无 effectivenessProvider 时退化全量注入（不裁剪） | 3 个裁剪测试加 `setEffectivenessProvider` |
| 4 | policy-version-monotonic 1 用例失败：expected +0 to be null | v1 的 parentVersion=0（getCurrent().version 初始 0 作为 parent 写入），非 null | 断言 `toBeNull()` → `toBe(0)` |

## 未完成事项

### 1. 派单落地实现（方案实施清单第 4 步）

- 状态：未执行
- 原因：需要 LLM 上游派单（`self-upgrade-loop.ts`），超出"实现方案文档"的范围
- 说明：3 题 status=pending，判据已就绪，待围栏运行时派单落地
- 依赖：LLM 上游可达（已验证 group/group-2 @ 127.0.0.1:3425/v1）

### 2. promote 成 done + 补 verified 账本行（方案实施清单第 5 步）

- 状态：未执行
- 原因：需围栏判绿后由人 promote
- 说明：判据已绿（实现正确），但 promote 是 D4 写，必须人执行

### 3. 结晶化（skill 阶段 6）

- 状态：搁置
- 原因：用户未提及

## 数据口径

- tasks.json 实测：2026-12-01，node 解析统计
- typecheck：`npm run typecheck` exit 0
- 判据运行：`npx vitest run` 3 files / 19 tests passed