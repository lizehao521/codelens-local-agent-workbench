import { useEffect, useState, useMemo } from 'react';
import { api } from '../api';
import type { Duel } from '../types';

export default function DuelBoard() {
  const [duels, setDuels] = useState<Duel[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.duels()
      .then(setDuels)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  // 按轮次分组，轮次 ID 升序排列
  const byRound = useMemo(() => {
    const map = new Map<string, Duel[]>();
    for (const d of duels) {
      const list = map.get(d.round_id) ?? [];
      list.push(d);
      map.set(d.round_id, list);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [duels]);

  // 聚合摘要：轮次数 / 累计 finding / 真确认 / 收敛率
  const stats = useMemo(() => {
    const totalFindings = duels.reduce((s, d) => s + d.finding_count, 0);
    const totalTrue = duels.reduce((s, d) => s + d.true_count, 0);
    const rounds = byRound.length;
    const convergence = totalFindings > 0 ? Math.round((totalTrue / totalFindings) * 100) : 0;
    return { rounds, totalFindings, totalTrue, convergence };
  }, [duels, byRound]);

  // finding 最大值，用于进度条归一化
  const maxFindings = useMemo(
    () => Math.max(...duels.map((d) => d.finding_count), 1),
    [duels],
  );

  if (loading) return <DuelSkeleton />;
  if (duels.length === 0) return <DuelEmpty />;

  return (
    <>
      {/* ── 页面头部 ── */}
      <div className="duel-head">
        <div className="duel-glow" aria-hidden="true" />
        <h1>对抗矩阵</h1>
        <p>A 攻 B / B 攻 A · 逐轮 finding 数与写真确认真 finding 数</p>
      </div>

      {/* ── 摘要统计 ── */}
      <div className="duel-stats" role="group" aria-label="对抗统计摘要">
        <div className="duel-stat">
          <div className="stat-label">对抗轮次</div>
          <div className="stat-value indigo">{stats.rounds}</div>
        </div>
        <div className="duel-stat">
          <div className="stat-label">累计 finding</div>
          <div className="stat-value">{stats.totalFindings}</div>
        </div>
        <div className="duel-stat">
          <div className="stat-label">写真确认真 bug</div>
          <div className="stat-value amber">{stats.totalTrue}</div>
        </div>
        <div className="duel-stat">
          <div className="stat-label">收敛率</div>
          <div className="stat-value green">{stats.convergence}%</div>
        </div>
      </div>

      {/* ── 对抗竞技场 ── */}
      {byRound.map(([round, ds]) => {
        const a = ds.find((d) => d.from_side === 'A');
        const b = ds.find((d) => d.from_side === 'B');
        return (
          <div className="battle-card" key={round}>
            <div className="battle-head">
              <span className="battle-round">
                <span className="battle-dot" aria-hidden="true" />
                {round}
              </span>
              <span className="battle-meta">{ds.length} 条对抗边</span>
            </div>
            <div className="battle-arena">
              <BattleSide side="A" duel={a} maxFindings={maxFindings} />
              <div className="battle-vs" aria-hidden="true">
                <span className="vs-line" />
                <span className="vs-text">VS</span>
                <span className="vs-line" />
              </div>
              <BattleSide side="B" duel={b} maxFindings={maxFindings} />
            </div>
          </div>
        );
      })}

      {/* ── 对抗纪律 ── */}
      <div className="duel-discipline">
        <h3>对抗纪律</h3>
        <p>
          双方各出 finding 需给具体可构造输入；诚实标注误报可能性；追调用方判断真伪。督导不采信自报——写真探针实跑 + 红基线 TDD + 追调用方三重校验后才裁决。
          A-12/A-13 双方 finding 互补（各自 fail-open 恰被对方抓到），印证对抗价值。
        </p>
      </div>
    </>
  );
}

/** 单侧对抗数据卡（A→B 或 B→A） */
function BattleSide({
  side,
  duel,
  maxFindings,
}: {
  side: 'A' | 'B';
  duel: Duel | undefined;
  maxFindings: number;
}) {
  const label = side === 'A' ? 'A → B' : 'B → A';
  const pct = Math.round(((duel?.finding_count ?? 0) / maxFindings) * 100);
  return (
    <div className={`battle-side ${side}`}>
      <div className="side-label">{label}</div>
      <div className="side-topic">{duel?.topic ?? '—'}</div>
      <div className="side-stats">
        <div className="side-stat finding">
          <span className="stat-num">{duel?.finding_count ?? 0}</span>
          <span className="stat-name">finding</span>
        </div>
        <div className="side-stat true">
          <span className="stat-num">{duel?.true_count ?? 0}</span>
          <span className="stat-name">真确认</span>
        </div>
        <div
          className="finding-bar"
          title={`${pct}% of max`}
          role="img"
          aria-label={`finding 占比 ${pct}%`}
        >
          <div className="finding-bar-fill" style={{ width: `${pct}%` }} />
        </div>
      </div>
    </div>
  );
}

/** 加载骨架屏 */
function DuelSkeleton() {
  return (
    <div aria-busy="true" aria-label="加载对抗矩阵">
      <div className="skel-line mid" style={{ marginBottom: 24 }} />
      <div className="duel-stats">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            style={{
              background: 'linear-gradient(135deg, rgba(20,25,34,0.85), rgba(27,34,48,0.6))',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: 12,
              padding: '16px 18px',
            }}
          >
            <div className="skel-line short" />
            <div className="skel-line" style={{ width: '50%', marginTop: 12 }} />
          </div>
        ))}
      </div>
      {Array.from({ length: 3 }).map((_, i) => (
        <div className="skel-card" key={i}>
          <div className="skel-line mid" />
          <div className="skel-row">
            <div className="skel-line" />
            <div className="skel-line" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** 空状态 */
function DuelEmpty() {
  return (
    <div className="duel-empty">
      <div className="empty-icon" aria-hidden="true">⚔</div>
      <h3>暂无对抗数据</h3>
      <p>尚无 A/B 双开对抗记录，完成一轮对抗审计后将在此展示</p>
    </div>
  );
}
