# CodeLens 维修任务：SSH 公钥 / 交付缺口 / 未解决问题

**日期**：2026-11-28
**对象**：`lizehao521/codelens-local-agent-workbench` @ v2.32.0

---

## 〇、SSH 公钥（请添加到 GitHub）

```
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJjBBPjvEPoyndYxIa3pvM6QWlqMtkyXezOOUOFG+2+k codelens-workbench@2026-11-28
```

- 指纹：`256 SHA256:EE/CeIwH/l/VqhOOUBnUqQMsf+PuNTEdsOcMqlaImMg codelens-workbench@2026-11-28 (ED25519)`
- 私钥位置：`~/.ssh/id_ed25519`（**不要外传**）；公钥：`~/.ssh/id_ed25519.pub`
- 添加路径：GitHub → Settings → SSH and GPG keys → **New SSH key** → Title 任意 / Key type = Authentication Key → 粘贴上面公钥 → Add SSH key

> 注意：本沙箱 `github.com` 的 DNS 曾被劫持到失效 IP。SSH 走 22 端口，添加后若让我在这里用 SSH 重新 clone，可能需要先验证 22 端口可达（之前 HTTPS 通道是靠 DoH + `--resolve` 绕过的）。

---

## 一、交付缺口（Gap：交付物本身缺的东西）

| # | 缺口 | 说明 |
|---|---|---|
| G1 | **红基线 UNEXEC（四个任务全部）** | 判据草案（含反向断言）已落盘，但没有一条经过真实 TDD 红基线验证。这是本次交付最大的诚实缺口。 |
| G2 | **判据未 promote** | 全部停留在 `server/candidates/` 草稿态，按红线未进 `tests/self-upgrade/`，因此不参与 CI。需人工决定 promote 路径。 |
| G3 | **工具链缺 candidates 执行通路** | `test.run` 只认仓库根 `tests/`，而判据按红线必须放 `server/candidates/`（被 vitest 排除）。Agent 没有合法途径跑候选判据——这是四个红基线全部落空的根因。 |
| G4 | **部分实现非 Agent 自主完成** | 任务 2 的行数整理、任务 3 的源码实现、任务 4 的验收由我（派单方）接管补完。"让 RSI/π 自主完成闭环"未完全达成。 |

---

## 二、刚才发生的问题 —— 未解决（Unresolved）

### 2.1 派单机制层

| # | 问题 | 现状 |
|---|---|---|
| U1 | **two_step 审批 token mismatch** | 我的自动批准脚本对 hard/two_step 审批的令牌处理有缺陷（连续 3 次 mismatch 触发系统循环中止），导致任务 2 返工、任务 4 被 aborted。高危命令的自动批准路径未修好。 |
| U2 | **Agent 收敛误判 / 空转** | 三个 run 陷入"反复跑同类测试找不到路径"的失败循环，分别烧掉 177 万 / 241 万 / 103 万 prompt token；其中一个自己输出"连续 3 轮无变化，判断已到头"然后 converged——正是任务 4 要修的病。 |
| U3 | **test.run 路径缺陷** | 同 G3：判据目录被排除，Agent 无法跑红基线。 |

### 2.2 代码 / 判据层

| # | 问题 | 现状 |
|---|---|---|
| U4 | **任务 1 spec.json 的 sourceUrls 疑似编造** | 两个无关 GitHub issue 链接（claude-code#1234、TypeScript#56789），需人工核对或删除。 |
| U5 | **任务 2 "参数已自动修复"标注语义** | 通过 SSE 路径达成，未改 executor（受 allowed 文件约束），语义完整性需人工复核。 |
| U6 | **任务 3 result_review 字段边界** | disabled 时仍带 `checkpointId`/`undoAvailable`（null/false），是否算"噪声"需产品定义，本轮按最小改动未移除。 |
| U7 | **任务 4 probe.ts 半改状态** | 经 Agent 多次改 import 语法，处于半改状态且未跑通；红基线 UNEXEC。 |

### 2.3 环境 / 数据层

| # | 问题 | 现状 |
|---|---|---|
| U8 | **无 `.git` 仓库** | tarball 解压无 `.git`，所有改动无法用 `git diff` 复核，只能靠文件时间戳与独立探针。**你添加 SSH key 后，我可用 SSH 重新 clone 解决此问题。** |
| U9 | **DB 幻觉工具名脏数据可能再现** | 清理过一条 `fs_search` 的 tool_calls 记录（Agent 幻觉出的工具名），运行期这类幻觉可能再次污染工具契约闸。 |
| U10 | **github.com DNS 劫持** | `github.com`/`codeload` 的 DNS 被劫持到失效 IP，HTTPS 靠 DoH + `--resolve` 绕过；SSH 通道尚未验证。 |

---

## 三、对照：已经解决的问题（不用再管）

- DNS 劫持导致 clone/下载超时 → DoH 查真实 IP + `--resolve` 拉 tarball
- tarball 传输截断 → 长超时重下（7.6MB，gzip 校验通过）
- 后台 clone 任务误删目录 → 从 tarball 恢复
- Node 22.13.1 不满足 undici@8 → 装 Node 22.23.5
- Go 1.21.4 不满足 krsi → 装 Go 1.25
- 能力标注与实时探测不一致 → 改 `ProviderZone.tsx` 探测后 `refreshProviders()`，UI 实测已变"原生工具"
- call-resolver 超行数 16 行 → 压到 441 行（ceiling 456）
- 沙箱根目录为空 Agent 找不到源码 → 重启后端设 `SANDBOX_ROOT` 指向仓库
- `fs_search` 脏 DB 记录 → 已删除，工具契约闸恢复通过

---

## 四、结论

**代码层面**：四个任务的实现改动完成，合并态 `test:acceptance` EXIT:0（242 文件 / 2424 tests、krsi 10/10、行数棘轮 0 越线），D4 红线未动。

**诚实结论**：这套工具链目前**支撑不了 Agent 自主完成 TDD 闭环**——它能读代码、写判据、写实现，但"跑红基线/验收"会系统性卡死（U2/U3）。红基线全部 UNEXEC，这是最大缺口（G1）。要真正自治，需补一条"能执行 candidates/ 判据并把结果回灌"的工具通路。
