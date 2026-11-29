import { useEffect, useState } from 'react';
import { api } from '../api';
import type { AgentRun, CandidateModule, OpsHealth, ParsedVerdict } from '../types';

const VERDICT_FILES = [
  'codelens-a14-landing-verdict.md', 'codelens-a14-verdict.md',
  'codelens-a13-verdict.md', 'codelens-a12-verdict.md',
  'codelens-a11-closure-verdict.md', 'codelens-a9a-verdict.md',
];

export default function OpsConsole() {
  const [health, setHealth] = useState<OpsHealth | null>(null);
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [cands, setCands] = useState<CandidateModule[]>([]);
  const [file, setFile] = useState(VERDICT_FILES[0]);
  const [parsed, setParsed] = useState<ParsedVerdict | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [taskRole, setTaskRole] = useState<'A' | 'B'>('A');
  const [taskBook, setTaskBook] = useState('');

  const load = () => {
    api.opsHealth().then(setHealth).catch(() => {});
    api.agentRuns().then(setRuns).catch(() => {});
    api.candidates().then(setCands).catch(() => {});
  };
  useEffect(load, []);

  const doParse = async () => {
    setBusy(true); setMsg('');
    try { const p = await api.parseVerdict(file); setParsed(p); setMsg(`解析成功：${p.findings.length} 条 finding`); }
    catch (e) { setMsg(`解析失败：${e}`); }
    setBusy(false);
  };
  const doImport = async () => {
    setBusy(true); setMsg('');
    try { const r = await api.importVerdict(file); setMsg(`已导入 ${r.roundId}：${r.imported} 条 finding`); load(); }
    catch (e) { setMsg(`导入失败：${e}`); }
    setBusy(false);
  };
  const doBuild = async () => {
    setBusy(true); setMsg('');
    try {
      const r = await api.buildTaskBook({ round: 'A-15', topic: '权限契约治理层演进', targetModule: 'governance/contract-v2.ts', sourceCode: '// 目标源码占位（真实派单时注入）', role: taskRole });
      setTaskBook(r.taskBook); setMsg(`任务书生成：${r.chars} 字符`);
    } catch (e) { setMsg(`生成失败：${e}`); }
    setBusy(false);
  };
  const doStatus = async (id: string, status: string) => {
    setBusy(true); setMsg('');
    try { await api.setCandidateStatus(id, status); setMsg(`${id} → ${status}`); load(); }
    catch (e) { setMsg(`流转失败：${e}`); }
    setBusy(false);
  };

  const nextStatus = (s: string) => s === 'candidate' ? 'promoted' : s === 'promoted' ? 'landed' : null;

  return (
    <div className="ops-console">
      <div className="view-head">
        <div><h2>可操作控制台</h2><p className="sub">展示型 → 可操作型：裁决解析入库、任务书生成、候选三态流转</p></div>
        {health && <div className="health-chip">● 编排健康 ｜ runs {health.tables.agent_runs} · events {health.tables.pipeline_events} · candidates {health.tables.candidate_modules}</div>}
      </div>
      {msg && <div className="msg">{msg}</div>}

      <div className="ops-grid">
        <section className="panel">
          <h3>① 裁决报告解析 / 入库</h3>
          <div className="row">
            <select value={file} onChange={e => { setFile(e.target.value); setParsed(null); }}>
              {VERDICT_FILES.map(f => <option key={f} value={f}>{f}</option>)}
            </select>
            <button onClick={doParse} disabled={busy}>解析</button>
            <button onClick={doImport} disabled={busy} className="primary">导入入库</button>
          </div>
          {parsed && <div className="parse-result">
            <div className="parse-title">{parsed.title}</div>
            <div className="badges">{Object.entries(parsed.counts).filter(([, n]) => n > 0).map(([k, n]) => <span key={k} className="badge">{k} {n}</span>)}</div>
            <table><thead><tr><th>ID</th><th>严重度</th><th>裁决</th><th>摘要</th></tr></thead><tbody>
              {parsed.findings.slice(0, 12).map(f => <tr key={f.id}><td>{f.id}</td><td>{f.severity}</td><td><span className={`kind kind-${f.kind}`}>{f.kind}</span></td><td>{f.summary}</td></tr>)}
            </tbody></table>
          </div>}
        </section>

        <section className="panel">
          <h3>② 零工具派单任务书生成</h3>
          <div className="row">
            <select value={taskRole} onChange={e => setTaskRole(e.target.value as 'A' | 'B')}>
              <option value="A">角色 A（实现者）</option><option value="B">角色 B（审判者）</option>
            </select>
            <button onClick={doBuild} disabled={busy} className="primary">生成任务书</button>
          </div>
          {taskBook && <pre className="taskbook">{taskBook}</pre>}
        </section>

        <section className="panel">
          <h3>③ 候选模块三态流转（单向棘轮）</h3>
          <table><thead><tr><th>候选</th><th>轮次</th><th>状态</th><th>说明</th><th>操作</th></tr></thead><tbody>
            {cands.map(c => {
              const nxt = nextStatus(c.status);
              return <tr key={c.id}><td className="mono">{c.id}</td><td>{c.round_id}</td><td><span className={`cand cand-${c.status}`}>{c.status}</span></td><td>{c.note}</td>
                <td>{nxt ? <button onClick={() => doStatus(c.id, nxt)} disabled={busy}>→ {nxt}</button> : <span className="muted">终态</span>}</td></tr>;
            })}
          </tbody></table>
        </section>

        <section className="panel">
          <h3>④ 派单执行记录（真实归档）</h3>
          <table><thead><tr><th>轮次</th><th>侧</th><th>阶段</th><th>模型</th><th>状态</th><th>结果</th></tr></thead><tbody>
            {runs.slice(0, 12).map(r => <tr key={r.id}><td>{r.round_id}</td><td>{r.side}</td><td>{r.phase}</td><td className="mono tiny">{r.model}</td><td><span className="cand cand-landed">{r.status}</span></td><td>{r.note}</td></tr>)}
          </tbody></table>
        </section>
      </div>
    </div>
  );
}
