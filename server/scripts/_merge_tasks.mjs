import fs from 'node:fs';
const p = 'C:\\Users\\Administrator\\Desktop\\Codelens\\server\\self-upgrade\\tasks.json';
const bak = p + '.bak';
fs.copyFileSync(p, bak);
const data = JSON.parse(fs.readFileSync(p, 'utf8'));
const newTasks = [
  {id:'context-compaction-retry',title:'压缩摘要一次性失败即 context_full 回退，缺可恢复重试窗口',strengthens:'Memory',allowed:['src/services/agent/context-manager.service.ts','src/services/agent/fidelity-checker.ts'],judge:'tests/self-upgrade/context-compaction-retry.test.ts',status:'pending'},
  {id:'fs-write-json-escape-recovery',title:'fs_write 参数 JSON 解析失败回执无定位信息，模型原样重试形成失败循环',strengthens:'Act',allowed:['src/tools/builtin/fs-write.tool.ts','src/services/tools/observation-render.ts'],judge:'tests/self-upgrade/fs-write-json-escape-recovery.test.ts',status:'pending'},
  {id:'checkpoint-disabled-noise',title:'CHECKPOINT_ENABLED 未开启时每轮工具执行刷屏且中文乱码',strengthens:'Act',allowed:['src/services/tx/checkpoint.service.ts'],judge:'tests/self-upgrade/checkpoint-disabled-noise.test.ts',status:'pending'},
  {id:'convergence-blind-to-failure-loops',title:'收敛判定把工具持续失败的空转误报为 converged（0 改动 + 320 万 prompt token）',strengthens:'Judge',allowed:['src/services/agent/run-state.service.ts','src/services/agent/agent-loop.service.ts','src/types/agent-events.ts'],judge:'tests/self-upgrade/convergence-blind-to-failure-loops.test.ts',status:'pending'}
];
const existing = new Set(data.tasks.map(t=>t.id));
const toAdd = newTasks.filter(t=>!existing.has(t.id));
data.tasks.push(...toAdd);
fs.writeFileSync(p, JSON.stringify(data,null,2)+'\n','utf8');
console.log('merged tasks count=',data.tasks.length,'added=',toAdd.length);