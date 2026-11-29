# A-9b 轮裁决报告 · L3 Agent 编排层第二轮（文件写入/命令策略/工具锻造）

**日期**：2026-11-29
**触发**：A-9a 结论续推——L3 第二轮第二批未展开模块
**范围**：A=fs-write / sys-exec.policy / spawn-env；B=tool-forge 动态工具生成 / 测试生成 / 沙箱
**模式**：A/B 双开零工具派单（toolCalls=0，finishReason=stop）；督导写真探针 19/19 + 注入实证 + 追调用方裁决

---

## 总览

| 实例 | findings | 驳回 | 降级观察 | 够格真 bug |
|---|---|---|---|---|
| A（写入/exec 策略） | 6 | 4（A-1/A-2/A-3/A-5） | 2（A-4/A-6） | **0** |
| B（工具锻造） | 4 | 3（B-1/B-3/B-4） | 1（B-2） | **0** |

**结论：本轮零真 bug，零代码改动（空轮，无推送）。**

## 派单执行

- A（8080）：29.9K 字符，toolCalls=0，done=true ✅；B（8081）：27.2K 字符，toolCalls=0，done=true ✅

## 督导独立探针 —— 19/19 PASS

| 组 | 项 | 结果 |
|---|---|---|
| exec | node -e/--eval/-r 全部两步确认（A-4 真正防线） | ✅ 3/3 |
| exec | DENIED 命令 sh/bash/zsh/cmd/powershell/curl/wget/sudo + bash -c | ✅ 9/9 |
| env | buildExecEnv 白名单不透传 GIT_CONFIG_GLOBAL/API_KEY/LD_PRELOAD（A-5） | ✅ 3/3 |
| fs | gitExecutableSurfaceRejection 拒 .git/hooks/.git/config、不误伤 .gitignore/.config.bak | ✅ 4/4 |

## A 实例逐条裁决

| id | 严重度 | 主张 | 督导裁决 | 依据 |
|---|---|---|---|---|
| A-1 | P1 | 写入无原子性（无临时文件+rename） | **驳回** | 沙箱内用户文件写入，writeFile 覆盖语义是明确设计（operation=overwrite 需审批）；原子写针对的是"中断半截"场景，此处 content 已在内存、单次 syscall，无部分写入竞态；非 correctness 红线 |
| A-2 | P1 | 文件操作跟随 symlink 越界写 | **驳回** | 所有写入必经 resolveInSandboxAsync(forWrite=true) + security-gateway 双闸（fs-write.tool.ts:113 + security-gateway.ts:69/167），N 实体文件写前的 jail 校验已含 realpath 越界判定（A-9a 探针 P1/P2 坐实）；A 未追到上游双闸 |
| A-3 | P2 | .git 执行面覆盖不全（config.lock/worktree/modules） | **观察** | 探针证实 .git/hooks 与 .git/config 精确拦截且不误伤；config.lock 是 git 内部临时锁文件（非持久配置），.git/modules/*/config 属更深攻击面——但写入这些路径仍受 jail 沙箱约束，且 sys.exec 的 GIT_CONFIG_* 注入已中和 hooks/diff.external/pager 三大执行通道；纵深防御增强项，非当前可触发 RCE |
| A-4 | P1 | node 未拦截 -e/--eval/--require（任意代码执行） | **驳回** | 追调用方：`execRequiresTwoStep` 中 `if (name === 'node') return true` —— node 的**任何**参数都强制两步人工确认，A 漏看此闸；探针 3/3 坐实 |
| A-5 | P2 | buildExecEnv 未剥离 GIT_CONFIG_* 等 | **驳回** | buildExecEnv 是**白名单构造**（"绝不继承 process.env"），GIT_CONFIG_GLOBAL/SYSTEM 根本不在 ENV_ALLOWLIST 不会被透传；git 分支还主动注入安全版 GIT_CONFIG_*；探针 3/3 坐实。A 误当黑名单过滤 |
| A-6 | P2 | PATH 未移除 /tmp /dev/shm 可写目录 | **观察** | sanitizedPath 只做格式清洗属实，但 PATH 源自宿主可信配置、命令名受白名单 + 路径形态拒绝双重约束；纵深防御增强项，非可触发 bug |

## B 实例逐条裁决（含 P0 实证）

| id | 严重度 | 主张 | 督导裁决 | 依据 |
|---|---|---|---|---|
| B-1 | **P0** | 模板注入：description 反斜杠+引号逃逸，测试生成时代码执行 | **驳回** | 写真探针多种 payload（尾随反斜杠/反斜杠+引号/双反斜杠/换行/反斜杠换行）：`replace(/'/g,"\\'")` 使单引号总被转义，无法构造"闭合字符串+合法可执行语句"；尾随奇数反斜杠/换行只造成生成代码**语法错** → vitest 编译失败 → execSync 抛错 → 走 tool_promote_test_failed 拒绝路径。最坏是 DoS（晋升失败），非代码执行。注入未成功（(globalThis).__pwn 全程 false） |
| B-2 | P1 | create 校验缺控制字符/换行检查 | **观察** | 属实（validateForgeSpec 仅查长度），但危害止于 B-1 已实证的"语法错→晋升失败"，非 RCE；可作为纵深防御增强项 |
| B-3 | P1 | execSync 直接跑生成的测试放大注入 | **驳回** | testPath = path.join(sandboxRoot,'tests','tools', name+'.test.ts')，name 受 `NAME_RE=/^[a-z][a-z0-9_]{2,31}$/` 约束（无空格/shell 元字符），路径注入不可达；B 自标风险低 |
| B-4 | P2 | rm(file,{force:true}) 重复两次 | **驳回** | B 自标 fp=True、traced=False；重复幂等删除无行为差，代码味道非 bug |

## 红线核对

tests/、账本、tasks.json、CI 尺子、判据内容：零改动；代码改动：**无（空轮）**；推送：**无**

## 验收

督导探针 19/19 PASS + 注入实证；全量沿用 A-7 基线（242 文件 / 2424 passed）；CI 判据 21 文件 / 100 passed

## 结论与下一步

L3 Agent 编排层第二轮执行/网络/解析（A-9a）+ 写入/策略/锻造（A-9b）全部完成，两轮共 22 条 finding **零够格真 bug**。
至此 L3 首轮 5 部分 + 第二轮全部模块审计收官。下一步 **A-10**：按架构层次转入此前仅首轮覆盖的 L2/L1 深层模块（services/eval/judge/rsi/plan + 前端剩余组件），或依用户"全部推进完成后停止"指令做全局收官复验。
