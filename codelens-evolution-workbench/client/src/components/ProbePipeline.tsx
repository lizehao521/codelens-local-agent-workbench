import { useEffect, useState } from 'react';
import { api } from '../api';
import type { ProbeCase } from '../types';

export default function ProbePipeline() {
  const [cases, setCases] = useState<ProbeCase[]>([]);
  const [filter, setFilter] = useState('全部');
  useEffect(() => { api.probeCases().then(setCases).catch(() => {}); }, []);
  const categories = ['全部', ...Array.from(new Set(cases.map(c => c.category)))];
  const shown = filter === '全部' ? cases : cases.filter(c => c.category === filter);
  const passed = cases.filter(c => c.status === 'pass').length;

  return (
    <>
      <div className="page-head"><h1>写真探针流水线</h1><p>核心断言用例库 · 不采信自报，实跑才算数</p></div>
      <div className="grid stats" style={{ marginBottom: 16 }}>
        <div className="card stat"><div className="label">用例总数</div><div className="value accent">{cases.length}</div></div>
        <div className="card stat"><div className="label">PASS</div><div className="value green">{passed}</div></div>
        <div className="card stat"><div className="label">FAIL</div><div className="value red">{cases.length - passed}</div></div>
      </div>
      <div className="card">
        <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
          {categories.map(c => (
            <button key={c} className={`badge ${filter === c ? 'blue' : 'gray'}`} style={{ border: 'none', cursor: 'pointer' }} onClick={() => setFilter(c)}>{c}</button>
          ))}
        </div>
        <table>
          <thead><tr><th>用例 ID</th><th>轮次</th><th>断言</th><th>分类</th><th>状态</th><th>说明</th></tr></thead>
          <tbody>
            {shown.map(c => (
              <tr key={c.id}>
                <td className="mono" style={{ color: 'var(--accent)' }}>{c.id}</td>
                <td>{c.round_id}</td>
                <td>{c.name}</td>
                <td><span className="badge purple">{c.category}</span></td>
                <td><span className={`badge ${c.status === 'pass' ? 'green' : 'red'}`}>{c.status.toUpperCase()}</span></td>
                <td style={{ color: 'var(--muted)' }}>{c.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h3>写真探针方法论</h3>
        <p style={{ color: 'var(--muted)', margin: 0 }}>
          每条 finding 必须写真探针实测：①构造具体输入复现；②判据红基线先 FAIL 再绿基线 PASS；③行为级复验确认修复有效；④追调用方排除误报。
          实跑中多次抓出文本审查看不出的真 bug——A-13 的不可编译语法、A-14 的不可解析 JSON、落地轮的带点工具名误判，都是"实跑才算数"的印证。
        </p>
      </div>
    </>
  );
}
