# 归档 draft（自主递回归 R2 / R3）

本目录归档经 CodeLens 自主判定为 `obsolete` / `already-resolved` 的 draft 候选，保留历史、不删除。

## R2（2026-12-05）

| draft | 判定 | 依据 |
|---|---|---|
| `code-check-column-defect.draft.ts` | already-resolved → 归档 | 红基线已过时：生产 `code-check.tool.ts:62` 已用 `position.character + 1` 计算列号，实测 `const x = 1 2;` → column=13；正式测试 `tests/self-upgrade/code-check-column.test.ts` 已覆盖。 |
| `sys-exec-settleguard-ignores-abort.draft.ts` | obsolete → 归档 | 空文件（1 字节、无内容），无任何判据意图或测试用例。 |

判定来源：`/workspace/codelens-rsi-pi-review/autonomous-regression-r2/`（CodeLens nemotron 自主判定，5 项）。

## R3（2026-12-05，本体内核架构扩散全栈工程）

| draft | 判定 | 依据 |
|---|---|---|
| `json-pointer-inherited-prop.draft.ts` | obsolete → 归档 | 该缺口已由 R2 以正式判据 `json-pointer-prototype-pollution.candidate.ts` 修复并 promote 到 CI（7 tests 绿），本 draft 为重复提名残留（candidate=N / judge=N）。 |
| `glob-depth-silent-truncate.draft.ts` | obsolete → 归档 | 其 candidate 已在 CI 判据通道常驻（include=1、全绿），本 draft 为已转正提名的残留副本。 |

判定来源：`/workspace/codelens-rsi-pi-review/autonomous-regression-r3/autonomous-results.json`（CodeLens nemotron-3-ultra-550b-a55b 自主判定，12 项，第 9/10 项）。
