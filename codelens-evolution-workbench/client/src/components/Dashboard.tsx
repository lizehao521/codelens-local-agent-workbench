import type { Overview } from '../types';

interface Props {
  data: Overview;
  onOpenRound: (id: string) => void;
  onNav: (v: 'timeline' | 'duel' | 'probe') => void;
}

const phaseColor: Record<string, string> = {
  '审计': 'blue', '修复': 'green', '对抗裁决': 'purple', '架构扩展': 'cyan', '落地': 'amber', '收官': 'gray',
};
const statusColor: Record<string, string> = {
  completed: 'green', 'candidate-only': 'amber', landed: 'cyan',
};

export default function Dashboard({ data, onOpenRound, onNav }: Props) {
  const t = data.totals;
  const phaseMax = Math.max(...data.phaseDistribution.map(d => d.count), 1);
  const verdictMax = Math.max(...data.verdictDistribution.map(d => d.count), 1);

  return (
    <>
      <div className="page-head">
        <h1>推演总览</h1>
        <p>{data.meta.project} · 数据截至 {new Date(data.meta.generatedAt).toLocaleString('zh-CN')}</p>
      </div>

      <div className="grid stats">
        <div className="card stat"><div className="label">审计轮次</div><div className="value accent">{t.rounds}</div></div>
        <div className="card stat"><div className="label">累计 findings</div><div className="value">{t.findings}</div></div>
        <div className="card stat"><div className="label">写真确认真 bug</div><div className="value red">{t.realBugs}</div></div>
        <div className="card stat"><div className="label">promote 判据</div><div className="value green">{t.promoted}</div></div>
        <div className="card stat"><div className="label">写真探针断言</div><div className="value amber">{t.probes}</div></div>
        <div className="card stat"><div className="label">推送 commit</div><div className="value">{t.commits}</div></div>
      </div>

      <div className="grid two-col" style={{ marginTop: 16 }}>
        <div className="card">
          <h3>轮次阶段分布</h3>
          {data.phaseDistribution.map(d => (
            <div className="bar-row" key={d.phase}>
              <div className="bar-label">{d.phase}</div>
              <div className="bar-track"><div className="bar-fill" style={{ width: `${(d.count / phaseMax) * 100}%`, background: 'var(--accent)' }} /></div>
              <div className="bar-num">{d.count}</div>
            </div>
          ))}
        </div>
        <div className="card">
          <h3>写真裁决分布</h3>
          {data.verdictDistribution.map(d => (
            <div className="bar-row" key={d.verdict}>
              <div className="bar-label">{d.verdict}</div>
              <div className="bar-track"><div className="bar-fill" style={{ width: `${(d.count / verdictMax) * 100}%`, background: d.verdict === '真 bug' || d.verdict === '修复' ? 'var(--red)' : 'var(--cyan)' }} /></div>
              <div className="bar-num">{d.count}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>最近轮次</h3>
          <button className="badge blue" style={{ border: 'none', cursor: 'pointer' }} onClick={() => onNav('timeline')}>查看全部 →</button>
        </div>
        <table>
          <thead><tr><th>轮次</th><th>主题</th><th>层次</th><th>阶段</th><th>真 bug</th><th>状态</th></tr></thead>
          <tbody>
            {data.recentRounds.map(r => (
              <tr className="clickable" key={r.id} onClick={() => onOpenRound(r.id)}>
                <td><span className="mono" style={{ color: 'var(--accent)' }}>{r.id}</span></td>
                <td>{r.title}</td>
                <td>{r.layer}</td>
                <td><span className={`badge ${phaseColor[r.phase] || 'gray'}`}>{r.phase}</span></td>
                <td>{r.real_bugs}</td>
                <td><span className={`badge ${statusColor[r.status] || 'gray'}`}>{r.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid two-col" style={{ marginTop: 16 }}>
        <div className="card" style={{ cursor: 'pointer' }} onClick={() => onNav('duel')}>
          <h3 style={{ margin: 0 }}>⚔ 对抗矩阵</h3>
          <p style={{ color: 'var(--muted)', margin: '6px 0 0' }}>查看 A/B 双开逐轮互攻的 finding 数与写真确认数</p>
        </div>
        <div className="card" style={{ cursor: 'pointer' }} onClick={() => onNav('probe')}>
          <h3 style={{ margin: 0 }}>◎ 写真探针</h3>
          <p style={{ color: 'var(--muted)', margin: '6px 0 0' }}>查看核心断言用例与 fail-closed 覆盖</p>
        </div>
      </div>
    </>
  );
}
