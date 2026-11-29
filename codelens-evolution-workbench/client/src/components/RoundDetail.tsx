import { useEffect, useState } from 'react';
import { api } from '../api';
import type { RoundDetail as RD } from '../types';

const sevColor: Record<string, string> = {
  P0: 'red', Critical: 'red', High: 'red', P1: 'amber', Medium: 'amber', P2: 'blue', 观察: 'gray',
};
const verdictColor: Record<string, string> = {
  '真 bug': 'red', '修复': 'green', '对抗真 finding': 'purple', '驳回': 'gray',
  '降级观察': 'amber', '设计确认': 'blue', '误报': 'gray',
};

export default function RoundDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const [d, setD] = useState<RD | null>(null);
  useEffect(() => { api.round(id).then(setD).catch(() => {}); }, [id]);
  if (!d) return <div className="loading">加载轮次详情…</div>;
  const r = d.round;
  return (
    <>
      <button className="detail-back" onClick={onBack}>← 返回时间线</button>
      <div className="page-head">
        <h1><span className="mono" style={{ color: 'var(--accent)' }}>{r.id}</span> · {r.title}</h1>
        <p>{r.layer} · {r.phase} · {r.date}</p>
      </div>
      <div className="card"><p style={{ margin: 0 }}>{r.summary}</p></div>

      <div className="grid stats" style={{ marginTop: 16 }}>
        <div className="card stat"><div className="label">真 bug</div><div className="value red">{r.real_bugs}</div></div>
        <div className="card stat"><div className="label">promote 判据</div><div className="value green">{r.promoted}</div></div>
        <div className="card stat"><div className="label">写真断言</div><div className="value amber">{d.probes.reduce((s, p) => s + p.total, 0)}</div></div>
        <div className="card stat"><div className="label">commit</div><div className="value mono" style={{ fontSize: 18 }}>{r.commit_hash?.slice(0, 7) ?? '-'}</div></div>
      </div>

      {d.findings.length > 0 && <div className="card" style={{ marginTop: 16 }}>
        <h3>Findings 与裁决</h3>
        <table>
          <thead><tr><th>编号</th><th>方</th><th>严重度</th><th>问题</th><th>裁决</th></tr></thead>
          <tbody>
            {d.findings.map(f => (
              <tr key={f.id}>
                <td className="mono" style={{ color: 'var(--accent)' }}>{f.id}</td>
                <td><span className={`badge ${f.side === 'A' ? 'blue' : f.side === 'B' ? 'purple' : 'cyan'}`}>{f.side}</span></td>
                <td><span className={`badge ${sevColor[f.severity] || 'gray'}`}>{f.severity}</span></td>
                <td>{f.summary}{f.detail && <div style={{ color: 'var(--muted)', fontSize: 11, marginTop: 3 }}>{f.detail}</div>}</td>
                <td><span className={`badge ${verdictColor[f.verdict] || 'gray'}`}>{f.verdict}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}

      {d.probes.length > 0 && <div className="card" style={{ marginTop: 16 }}>
        <h3>写真探针</h3>
        <table><thead><tr><th>探针组</th><th>PASS</th><th>总数</th><th>通过率</th></tr></thead><tbody>
          {d.probes.map((p, i) => (
            <tr key={i}><td>{p.name}</td><td style={{ color: 'var(--green)' }}>{p.pass}</td><td>{p.total}</td>
              <td><div className="bar-track" style={{ maxWidth: 160 }}><div className="bar-fill" style={{ width: `${(p.pass / p.total) * 100}%`, background: 'var(--green)' }} /></div></td></tr>
          ))}
        </tbody></table>
      </div>}

      {d.duels.length > 0 && <div className="card" style={{ marginTop: 16 }}>
        <h3>对抗互审</h3>
        <table><thead><tr><th>方向</th><th>主题</th><th>findings</th><th>写真确认</th></tr></thead><tbody>
          {d.duels.map((x, i) => (
            <tr key={i}><td><span className={`badge ${x.from_side === 'A' ? 'blue' : 'purple'}`}>{x.from_side} → {x.to_side}</span></td>
              <td>{x.topic}</td><td>{x.finding_count}</td><td style={{ color: 'var(--amber)' }}>{x.true_count}</td></tr>
          ))}
        </tbody></table>
      </div>}
    </>
  );
}
