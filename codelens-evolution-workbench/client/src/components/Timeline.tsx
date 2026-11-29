import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Round } from '../types';

export default function Timeline({ onOpenRound }: { onOpenRound: (id: string) => void }) {
  const [rounds, setRounds] = useState<Round[]>([]);
  useEffect(() => { api.rounds().then(setRounds).catch(() => {}); }, []);
  return (
    <>
      <div className="page-head"><h1>轮次时间线</h1><p>A-1 → A-14-L 完整推演轨迹 · 点击任一轮查看详情</p></div>
      <div className="card">
        <div className="timeline">
          {rounds.map(r => (
            <div className={`tl-item ${r.status === 'landed' ? 'landed' : r.status === 'candidate-only' ? 'candidate' : ''}`} key={r.id}>
              <div className="tl-title">
                <span className="mono" style={{ color: 'var(--accent)' }}>{r.id}</span>
                <span style={{ marginLeft: 10 }}>{r.title}</span>
                {r.commit_hash && <span className="badge gray mono" style={{ marginLeft: 8 }}>{r.commit_hash.slice(0, 7)}</span>}
              </div>
              <div className="tl-meta" onClick={() => onOpenRound(r.id)} style={{ cursor: 'pointer' }}>
                {r.layer} · {r.phase} · 真 bug {r.real_bugs} · promote {r.promoted} · {r.date}
              </div>
              <div style={{ color: 'var(--muted)', fontSize: 12, marginTop: 4 }}>{r.summary}</div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
