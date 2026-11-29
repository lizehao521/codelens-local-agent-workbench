import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Decision } from '../types';

const statusColor = (s: string) => s.includes('✅') ? 'green' : s.includes('待') ? 'amber' : 'gray';

export default function DecisionsView() {
  const [decisions, setDecisions] = useState<Decision[]>([]);
  useEffect(() => { api.decisions().then(setDecisions).catch(() => {}); }, []);
  return (
    <>
      <div className="page-head"><h1>决策日志</h1><p>需用户拍板 / 授权事项的累积记录 · 督导不等待、继续闭环</p></div>
      <div className="card">
        <table>
          <thead><tr><th>编号</th><th>轮次</th><th>问题</th><th>类型</th><th>督导处置</th><th>状态</th></tr></thead>
          <tbody>
            {decisions.map(d => (
              <tr key={d.id}>
                <td className="mono" style={{ color: 'var(--accent)' }}>{d.id}</td>
                <td>{d.round_id}</td>
                <td>{d.problem}</td>
                <td><span className="badge purple">{d.type}</span></td>
                <td style={{ maxWidth: 420 }}>{d.disposition}</td>
                <td><span className={`badge ${statusColor(d.status)}`}>{d.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
