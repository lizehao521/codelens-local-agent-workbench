import { useEffect, useState } from 'react';
import { api } from './api';
import type { Overview } from './types';
import Dashboard from './components/Dashboard';
import Timeline from './components/Timeline';
import DuelBoard from './components/DuelBoard';
import ProbePipeline from './components/ProbePipeline';
import RoundDetail from './components/RoundDetail';
import DecisionsView from './components/DecisionsView';
import OpsConsole from './components/OpsConsole';

type View = 'dashboard' | 'timeline' | 'duel' | 'probe' | 'orchestration' | 'decisions' | 'ops' | 'detail';

const NAV: Array<{ key: View; ico: string; label: string }> = [
  { key: 'dashboard', ico: '◫', label: '总览看板' },
  { key: 'timeline', ico: '⟲', label: '轮次时间线' },
  { key: 'duel', ico: '⚔', label: '对抗矩阵' },
  { key: 'probe', ico: '◎', label: '写真探针' },
  { key: 'orchestration', ico: '⛓', label: '编排状态机' },
  { key: 'ops', ico: '⚙', label: '可操作控制台' },
  { key: 'decisions', ico: '▤', label: '决策日志' },
];

export default function App() {
  const [view, setView] = useState<View>('dashboard');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [selectedRound, setSelectedRound] = useState<string | null>(null);

  useEffect(() => {
    api.overview().then(setOverview).catch(e => setError(String(e)));
    // 支持 URL hash 直达视图（便于分享/截图/深链）
    const sync = () => {
      const h = location.hash.replace('#/', '');
      if (NAV.some(n => n.key === h)) setView(h as View);
      else if (h.startsWith('round/')) { setSelectedRound(h.slice(6)); setView('detail'); }
    };
    sync();
    addEventListener('hashchange', sync);
    return () => removeEventListener('hashchange', sync);
  }, []);

  const openRound = (id: string) => { setSelectedRound(id); setView('detail'); location.hash = `#/round/${id}`; };
  const go = (v: View) => { if (v === 'detail') return; setView(v); location.hash = `#/${v}`; };

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">Rπ</div><div className="brand-name">CodeLens 推演工作台</div></div>
        <div className="brand-sub">Rsi/π 自迭代闭环 · v1.0</div>
        <nav className="nav">
          {NAV.map(n => (
            <button key={n.key} className={view === n.key || (view === 'detail' && n.key === 'timeline') ? 'active' : ''} onClick={() => go(n.key)}>
              <span className="ico">{n.ico}</span>{n.label}
            </button>
          ))}
        </nav>
        <div className="side-foot">数据源：A-1 → A-14-L 真实裁决产物<br />双开对抗 · 督导仲裁 · 写真验收</div>
      </aside>
      <main className="main">
        {error && <div className="error">后端未连接：{error}（请先启动 API :5174）</div>}
        {!overview && !error && <div className="loading">加载推演数据…</div>}
        {overview && view === 'dashboard' && <Dashboard data={overview} onOpenRound={openRound} onNav={go} />}
        {overview && view === 'timeline' && <Timeline onOpenRound={openRound} />}
        {view === 'duel' && <DuelBoard />}
        {view === 'probe' && <ProbePipeline />}
        {view === 'orchestration' && <OrchestrationView />}
        {view === 'ops' && <OpsConsole />}
        {view === 'decisions' && <DecisionsView />}
        {view === 'detail' && selectedRound && <RoundDetail id={selectedRound} onBack={() => setView('timeline')} />}
      </main>
    </div>
  );
}

// 编排状态机视图（内联，结构简单）
import { useEffect as useEff } from 'react';
import type { Stage } from './types';
function OrchestrationView() {
  const [stages, setStages] = useState<Stage[]>([]);
  useEff(() => { api.stages().then(setStages).catch(() => {}); }, []);
  return (
    <>
      <div className="page-head"><h1>编排状态机</h1><p>一轮对抗审计的六阶段流水线 · 所有轮次共用此状态机</p></div>
      <div className="card">
        <h3>标准流程</h3>
        <div className="pipeline">
          {stages.map((s, i) => (
            <div className="stage" key={s.key}>
              <div className="stage-num">STEP {i + 1}</div>
              <div className="stage-label">{s.label}</div>
              <div className="stage-desc">{s.description}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="grid two-col" style={{ marginTop: 16 }}>
        <div className="card">
          <h3>流转规则</h3>
          <table><tbody>
            <tr><td><span className="badge blue">派单</span></td><td>零工具任务书 + KEYFILE 注入 A(8080)/B(8081)，plan 模式省 reasoning</td></tr>
            <tr><td><span className="badge purple">编写</span></td><td>Rsi/π 自编写；模型吞键名时督导兜底落代码</td></tr>
            <tr><td><span className="badge amber">对抗</span></td><td>A 攻 B / B 攻 A，各出 finding，诚实标注误报</td></tr>
            <tr><td><span className="badge cyan">仲裁</span></td><td>不采信自报；写真探针实测 + 追调用方 + 红基线 TDD</td></tr>
            <tr><td><span className="badge green">验收</span></td><td>全量 / CI 判据 / typecheck / 行数棘轮 / 红线核对</td></tr>
            <tr><td><span className="badge gray">推送</span></td><td>同步 repo-push 镜像 → commit → push（promote 需单独授权）</td></tr>
          </tbody></table>
        </div>
        <div className="card">
          <h3>红线约束</h3>
          <p style={{ color: 'var(--muted)', margin: 0 }}>
            不改 <span className="mono">tests/</span>、账本、<span className="mono">tasks.json</span>、CI 判据尺子；
            新判据先放 <span className="mono">server/candidates/</span>；promote 需单独授权；问题先记录继续推进。
          </p>
          <div className="section-title">仲裁纪律</div>
          <p style={{ color: 'var(--muted)', margin: 0 }}>写真探针实跑才算数（A-13 曾抓出不可编译语法错误、A-14 抓出 4 个不可解析 JSON）；追调用方判断真伪；驳回误报不硬报。</p>
        </div>
      </div>
    </>
  );
}
