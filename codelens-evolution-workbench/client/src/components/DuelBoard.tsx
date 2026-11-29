import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Duel } from '../types';

export default function DuelBoard() {
  const [duels, setDuels] = useState<Duel[]>([]);
  useEffect(() => { api.duels().then(setDuels).catch(() => {}); }, []);
  const byRound = duels.reduce<Record<string, Duel[]>>((m, d) => {
    (m[d.round_id] ||= []).push(d); return m;
  }, {});
  return (
    <>
      <div className="page-head"><h1>对抗矩阵</h1><p>A 攻 B / B 攻 A · 逐轮 finding 数与写真确认真 finding 数</p></div>
      <div className="card">
        <div className="duel-grid" style={{ marginBottom: 12, color: 'var(--muted)', fontSize: 12 }}>
          <div>轮次</div><div style={{ color: 'var(--accent)' }}>A → B</div><div style={{ color: '#a98bff' }}>B → A</div>
        </div>
        {Object.entries(byRound).map(([round, ds]) => {
          const a = ds.find(d => d.from_side === 'A');
          const b = ds.find(d => d.from_side === 'B');
          return (
            <div className="duel-grid" key={round} style={{ marginBottom: 10, alignItems: 'stretch' }}>
              <div style={{ display: 'flex', alignItems: 'center', fontWeight: 700, color: 'var(--accent)' }}>{round}</div>
              <div className="duel-cell duel-A">
                <div style={{ fontWeight: 600 }}>{a?.topic ?? '-'}</div>
                <div style={{ color: 'var(--muted)', marginTop: 4 }}>
                  finding {a?.finding_count ?? 0} · 写真确认 <span style={{ color: 'var(--amber)' }}>{a?.true_count ?? 0}</span>
                </div>
              </div>
              <div className="duel-cell duel-B">
                <div style={{ fontWeight: 600 }}>{b?.topic ?? '-'}</div>
                <div style={{ color: 'var(--muted)', marginTop: 4 }}>
                  finding {b?.finding_count ?? 0} · 写真确认 <span style={{ color: 'var(--amber)' }}>{b?.true_count ?? 0}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h3>对抗纪律</h3>
        <p style={{ color: 'var(--muted)', margin: 0 }}>
          双方各出 finding 需给具体可构造输入；诚实标注误报可能性；追调用方判断真伪。督导不采信自报——写真探针实跑 + 红基线 TDD + 追调用方三重校验后才裁决。
          A-12/A-13 双方 finding 互补（各自 fail-open 恰被对方抓到），印证对抗价值。
        </p>
      </div>
    </>
  );
}
