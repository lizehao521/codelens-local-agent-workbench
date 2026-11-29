# A-2.3 轮 · MCP Client 双开审计闭环

> 用户指令：按闭环逻辑自动往后推进 A- 编号，遇决定问题先记录、继续推进。
> 本轮：L4 基础设施层第 3 部分 MCP Client。A 审 `mcp-manager.service.ts`（客户端生命周期），B 审 `mcp-config.store.ts` + `mcp-command.ts`（配置持久化/命令校验）。mcp-tool-adapter 已在 E1 审计避开。

## 一、双开审计与督导独立探针裁决

A 一次成功（done=true）；B 首轮撞 429，换 key-B 错峰重试成功（done=true）。督导写真探针直接驱动源码，与 A/B 自报交叉裁决：

| id | 缺陷 | 严重度 | 探针/SDK 实证 | 裁决 |
|---|---|---|---|---|
| A23-A-1 | 并发 connect 同一 serverId：两个调用都过 `live.has` 检查，各自 spawn，第一个 client 泄漏成僵尸进程 | high correctness | 代码逻辑确认（检查在 await 前、无互斥）；现有测试只覆盖串行幂等 | **采纳** |
| A23-A-3 | connect 在 `transport.start()` spawn 后失败，catch 不关 transport → 孤儿进程 | medium correctness | SDK 源码确认：`Client.connect()` 内部调 `transport.start()` spawn；A 自报"构造即 spawn"描述有误但缺陷成立 | **采纳**（修正表述） |
| A23-A-4 | `scrubEnv` 正则 `/key\|token\|.../i` 无边界，误杀 MONKEY/KEYBOARD/AUTHOR 等 | low quality | 探针：新词边界正则 10/10 正确（机密 scrub、正常保留） | **采纳** |
| A23-A-2 | connect 部分注册失败残留工具 | medium | `adaptMcpTool` 返回 null 不抛；register 一般不抛，可触发性低 | 采纳（随 A-3 一并加回滚） |
| A23-A-5 | health() 漏报 live 中但 store 无的 server | low | 需 mock 构造 live⊄store，正常路径 live⊆store | 驳回（观察项） |
| A23-A-6 | statusOf 只用 2 态（connecting/failed 丢失） | low | 设计简化，非 correctness | 驳回（quality nit） |
| A23-B-1 | save 直接 writeFileSync 覆盖，崩溃留截断 JSON → load 返回 [] 全量配置丢失 | high correctness | 探针 S-1 CONFIRMED（截断→空） | **采纳** |
| A23-B-2 | load 无 schema 校验，畸形条目原样读入致下游崩 | medium correctness | 探针 S-2 CONFIRMED | **采纳** |
| A23-B-5 | Windows ADS 绕过：`C:\...\cmd.exe:evil` basename 不匹配 denylist → 放行 | high security | 探针 + 逻辑：绝对路径 + 冒号后缀绕过 | **采纳** |
| A23-B-6 | Windows 尾随点绕过：`C:\...\cmd.exe.` → 放行 | medium security | 逻辑确认 | **采纳** |
| A23-B-7 | denylist 缺 Unix 解释器（perl/ruby/php/lua/tclsh…），绝对路径放行 | medium security | 探针 C-3 CONFIRMED（`/usr/bin/perl` 等 allowed=true） | **采纳** |
| A23-B-4 | patch 原型污染/字段注入 | low security | 探针：`JSON.parse` 的 `__proto__` 不污染原型（现代 JS），但仍加白名单纵深防御 | 采纳（加固） |
| A23-B-3 | add/patch/remove 无并发控制（丢失更新） | medium | 逻辑成立，但需文件锁/CAS，改动大 | 记决定问题（D-07），本轮不修 |
| A23-B-8 | Unicode homoglyph 绕过 | low | 探针：全宽字符被 COMMAND_RE 拒（fail-closed），组合字符 confidence low | 驳回 |

## 二、TDD 判据与修复

- 判据 `candidates/a23-mcp-client.candidate.ts`：9 项（B-5/6/7 + B-2 四项红基线 + B-1/B-4 + 3 回归保护）。
- 修复前红基线：**4 FAIL + 5 PASS**；修复后：**9/9 绿**。
- 修复（仅 3 源码，红线 `tests/` 零改动）：
  - `mcp-command.ts`：`baseName` 加 ADS 冒号剥离 + 尾随点/空格去除 + NFKC 归一化；`INTERPRETER_DENYLIST` 补 20+ Unix 解释器；新增 `INTERPRETER_STEM_RE` 覆盖版本后缀（lua5.4/php8.2…）。
  - `mcp-config.store.ts`：`save` 改「临时文件 + rename 原子替换」；`load` 加逐条 schema 校验剔除畸形条目；`patch` 加字段白名单防注入。
  - `mcp-manager.service.ts`：connect 加 `connecting` in-flight Promise map 串行化并发；失败 catch 关 transport + 回滚工具注册；scrubEnv 改词边界正则。
- 验证：typecheck 通过；现有 MCP 测试 42/42 + 45/45 绿（env 卫生/连接失败隔离/幂等/命令校验全覆盖）。

## 三、验收与红线

- **全量验收**：Node 22.23.5 + GOROOT=/opt/go1.25 环境（见 D-06），结果见 `a23-acceptance.log`。
- **红线核对**：仅改 3 源码（mcp-command 85→~110 行、mcp-config.store 100→~125 行、mcp-manager 135→~165 行，均 <300）+ 1 新判据；`tests/`、账本、tasks.json、CI 基线/尺子零改动。

## 四、进度

- ✅ A-2.3 MCP Client 双开审计 + 督导探针裁决 + 修复 + TDD 判据 + 复验
- ⬜ 推送仓库（闭环收尾）
- ✅ **L4 基础设施层 3 部分全部完成**（A-2.1 DataLayer / A-2.2 Provider / A-2.3 MCP Client）
- ⬜ L3 Agent 编排层 → L2 API 代理层 → L1 表现层（自底向上）

> 待决问题见 `codelens-decisions-log.md`：D-02 key 轮换、D-03 判据 promote、D-04 锁协议重写、D-05 观察项、D-07 config.store 并发控制。
