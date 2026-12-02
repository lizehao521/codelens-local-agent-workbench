/**
 * 进化产品总览 —— RSI 自我演进能力矩阵的产品化面板。
 * 聚合规则契约的变更域/决策/判据/角色/阈值 + 代际与判据读数。
 * 不编造四维覆盖数（tasks.json 属人所有，前端不可读），只展示后端真实暴露的契约与读数。
 */
import {
  Activity, ArrowRight, CircleCheck, GitCompare, Layers, ListChecks,
  RefreshCw, ServerOff, ShieldCheck, TriangleAlert, type LucideIcon,
} from 'lucide-react';
import { getRsiOverview, type RsiOverview, type RsiRulesContract } from '../../services/api';
import { useAsyncData } from '../../hooks/useAsyncData';
import {
  resolveContract, rsiStatePresentation, judgeRunPresentation,
} from '../../lib/rsi-rules';
import { Modal } from '../common/Modal';
import { EvolutionProductCoverage } from './EvolutionProductCoverage';
import { cn } from '../../lib/cn';

interface EvolutionProductPanelProps {
  open: boolean;
  onClose: () => void;
  sessionId: string | null;
}

// 引擎闭环七环 —— CODELENS-MANUAL §1：π --Act--> τ --Judge--> r --Update--> π'
const ENGINE_LOOP: Array<{ node: string; role: string }> = [
  { node: 'π', role: '当前策略' },
  { node: 'Act', role: '执行 · 工具调用' },
  { node: 'τ', role: '轨迹 · 执行记录' },
  { node: 'Judge', role: '判决 · 判据门禁' },
  { node: 'r', role: '结果 · 判决结论' },
  { node: 'Update', role: '更新 · 改写策略' },
  { node: "π'", role: '新策略' },
];

export function EvolutionProductPanel({ open, onClose, sessionId }: EvolutionProductPanelProps) {
  const { data, error, loading, reload } = useAsyncData(
    () => (sessionId ? getRsiOverview(sessionId) : Promise.reject(new Error('未选择会话'))),
    [sessionId],
    { enabled: open && !!sessionId, errorMessage: '加载进化产品读数失败' },
  );
  const contract = resolveContract(data?.rules);
  return (
    <Modal open={open} onClose={onClose} title="进化产品 · RSI 能力矩阵" maxWidth={1000}>
      <div className="space-y-4">
        {!sessionId ? (
          <EmptyBlock title="还没有选中的会话" detail="先在左侧选择或新建一个会话，进化读数按会话归集。" />
        ) : loading ? (
          <p className="py-10 text-center text-sm text-text-secondary">正在读取进化产品读数…</p>
        ) : error ? (
          <ErrorBlock error={error} onRetry={reload} />
        ) : !data ? (
          <EmptyBlock title="没有可展示的数据" detail="接口返回为空，请稍后重试。" />
        ) : (
          <>
            <EngineLoopSection />
            <EvolutionProductCoverage sessionId={sessionId} />
            <CapabilityMatrixSection contract={contract} />
            <GenerationSummarySection data={data} contract={contract} />
            <JudgeSummarySection data={data} contract={contract} />
            <AttributionSection data={data} />
          </>
        )}
      </div>
    </Modal>
  );
}

function EngineLoopSection() {
  return (
    <section className="rounded-md border border-border bg-bg-primary p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {ENGINE_LOOP.map((step, i) => (
          <span key={step.node} className="flex items-center gap-1.5">
            <span className="flex flex-col items-center rounded border border-border bg-bg-secondary px-2 py-1">
              <span className="font-mono text-xs font-semibold text-accent">{step.node}</span>
              <span className="text-[10px] text-text-tertiary">{step.role}</span>
            </span>
            {i < ENGINE_LOOP.length - 1 && <ArrowRight size={14} className="shrink-0 text-text-tertiary" />}
          </span>
        ))}
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-text-tertiary">
        判据门禁下的自我演进闭环：r 必须真的改 π&apos;，π&apos; 必须真的改下一次 Act。
      </p>
    </section>
  );
}

function CapabilityMatrixSection({ contract }: { contract: RsiRulesContract }) {
  const domains = contract?.domains;
  const decisions = contract?.decisions;
  const criteria = contract?.iterationCriteria;
  const roles = contract?.roles;
  const thresholds = contract?.thresholds;
  const hasMatrix = !!(domains || decisions || criteria || roles || thresholds);
  return (
    <section className="rounded-md border border-border bg-bg-primary p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Layers size={18} className="shrink-0 text-text-secondary" />
        <h3 className="text-sm font-semibold text-text-primary">能力矩阵 · 规则契约</h3>
        <span className="rounded border border-border px-1.5 py-0.5 text-[11px] text-text-tertiary">
          {contract?.version ?? '—'}
        </span>
      </div>
      {!hasMatrix ? (
        <p className="mt-2 text-[11px] leading-relaxed text-text-tertiary">
          契约未下发能力矩阵字段（domains / decisions / iterationCriteria / roles / thresholds）——旧后端或兜底契约不含这些可选字段，不据此推断能力缺失。
        </p>
      ) : (
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {domains && <MatrixBlock title="变更域" icon={ShieldCheck} rows={domains.map((d) => ({ key: d.id, text: `${d.label} · ${d.requiresHumanApproval ? '需人批' : '可自动'} · 上限 ${d.maxFiles} 文件` }))} />}
          {decisions && <MatrixBlock title="迭代决策" icon={GitCompare} rows={decisions.map((d) => ({ key: d.decision, text: `${d.label} · ${d.action}` }))} />}
          {criteria && <MatrixBlock title="迭代判据" icon={ListChecks} rows={criteria.map((c) => ({ key: c.id, text: `${c.name} · 阈值 ${c.threshold}${c.onFail ? ` · 违则 ${c.onFail}` : ''}` }))} />}
          {roles && <MatrixBlock title="角色" icon={Activity} rows={roles.map((r) => ({ key: r.role, text: `${r.label} · ${r.requirement}` }))} />}
          {thresholds && (
            <MatrixBlock title="阈值" icon={CircleCheck} rows={[
              { key: 'minToolSuccessRate', text: `最低工具成功率 ${thresholds.minToolSuccessRate}` },
              { key: 'maxApprovalRejectionRate', text: `最高审批拒绝率 ${thresholds.maxApprovalRejectionRate}` },
              { key: 'maxBudgetUsageRate', text: `最高预算使用率 ${thresholds.maxBudgetUsageRate}` },
              { key: 'coverageThreshold', text: `覆盖率阈值 ${thresholds.coverageThreshold}` },
            ]} />
          )}
        </div>
      )}
    </section>
  );
}

function MatrixBlock({ title, icon: Icon, rows }: { title: string; icon: LucideIcon; rows: Array<{ key: string; text: string }> }) {
  return (
    <div className="rounded border border-border bg-bg-secondary p-2.5">
      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-text-secondary">
        <Icon size={13} /> {title}
      </p>
      <ul className="space-y-0.5">
        {rows.map((r) => (
          <li key={r.key} className="break-words font-mono text-[10px] text-text-tertiary">
            <span className="text-text-secondary">{r.key}</span>: {r.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

function GenerationSummarySection({ data, contract }: { data: RsiOverview; contract: RsiRulesContract }) {
  const runs = [...data.rsiRuns].sort((a, b) => a.generation - b.generation);
  return (
    <section className="rounded-md border border-border bg-bg-primary p-3">
      <div className="flex flex-wrap items-center gap-2">
        <GitCompare size={16} className="shrink-0 text-text-secondary" />
        <h3 className="text-sm font-semibold text-text-primary">代际进展</h3>
        <span className="text-[11px] text-text-tertiary">{runs.length} 代 · 详细走势见「RSI 曲线」面板</span>
      </div>
      {runs.length === 0 ? (
        <p className="mt-2 text-xs text-text-tertiary">还没有 RSI 代际记录。</p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-xs">
            <thead className="text-text-tertiary">
              <tr className="border-b border-border">
                <th className="py-1 font-normal">代际</th>
                <th className="py-1 font-normal">对比</th>
                <th className="py-1 font-normal">判决</th>
                <th className="py-1 font-normal">退出码</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => {
                const pres = rsiStatePresentation(run.verdict, contract);
                return (
                  <tr key={run.generation} className="border-b border-border/60">
                    <td className="py-1 text-text-primary">g{run.generation}</td>
                    <td className="py-1 text-text-secondary">{run.prevGeneration === null ? '—' : `g${run.prevGeneration} → g${run.generation}`}</td>
                    <td className={cn('py-1 font-medium', pres.toneClass)}>{pres.label}</td>
                    <td className="py-1 text-text-secondary">{run.exitCode ?? '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function JudgeSummarySection({ data, contract }: { data: RsiOverview; contract: RsiRulesContract }) {
  const latest = data.judgeRuns[data.judgeRuns.length - 1];
  return (
    <section className="rounded-md border border-border bg-bg-primary p-3">
      <div className="flex flex-wrap items-center gap-2">
        <ListChecks size={16} className="shrink-0 text-text-secondary" />
        <h3 className="text-sm font-semibold text-text-primary">判据塔摘要</h3>
        <span className="text-[11px] text-text-tertiary">{data.judgeRuns.length} 次判决 · 详细历史见「判据塔」面板</span>
      </div>
      {!latest ? (
        <p className="mt-2 text-xs text-text-tertiary">这个会话还没有判据塔判决。</p>
      ) : (
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Tile label="最新判决" value={judgeRunPresentation(latest.verdict, contract).label} tone={judgeRunPresentation(latest.verdict, contract).toneClass} detail={`第 ${data.judgeRuns.length} 次`} />
          <Tile label="得分" value={pct(latest.score)} detail={`覆盖率 ${pct(latest.coverage)}`} />
          <Tile label="执行" value={`${latest.executed}/${latest.total}`} detail="判据数" />
          <Tile label="时间" value={fmtTime(latest.createdAt)} detail="判决时刻" />
        </div>
      )}
    </section>
  );
}

function AttributionSection({ data }: { data: RsiOverview }) {
  return (
    <section className="rounded-md border border-border bg-bg-primary p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Activity size={16} className="shrink-0 text-text-secondary" />
        <h3 className="text-sm font-semibold text-text-primary">归因经验</h3>
        <span className="text-[11px] text-text-tertiary">{data.attributions.length} 条</span>
      </div>
      {data.attributions.length === 0 ? (
        <p className="mt-2 text-xs text-text-tertiary">还没有归因经验记录。</p>
      ) : (
        <ul className="mt-2 space-y-1">
          {data.attributions.slice(0, 8).map((a) => (
            <li key={a.id} className="rounded border border-border bg-bg-secondary px-2 py-1 text-xs">
              <span className="font-mono text-text-tertiary">v{a.policyVersion ?? '—'}</span>
              <span className="ml-2 text-text-secondary">{a.lesson}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Tile({ label, value, detail, tone }: { label: string; value: string; detail: string; tone?: string }) {
  return (
    <div className="rounded-md border border-border bg-bg-secondary px-2.5 py-2">
      <p className="text-[11px] text-text-tertiary">{label}</p>
      <p className={cn('mt-0.5 truncate text-base font-semibold text-text-primary', tone)}>{value}</p>
      <p className="mt-0.5 break-words text-[11px] text-text-tertiary">{detail}</p>
    </div>
  );
}

function EmptyBlock({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex flex-col items-center gap-2 py-12 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-bg-tertiary">
        <Layers size={18} className="text-text-tertiary" />
      </div>
      <p className="text-sm font-medium text-text-primary">{title}</p>
      <p className="max-w-md text-xs leading-relaxed text-text-tertiary">{detail}</p>
    </div>
  );
}

function ErrorBlock({ error, onRetry }: { error: string; onRetry: () => void }) {
  const offline = error.includes('无法连接后端服务');
  return (
    <div role="alert" className="rounded-md border border-danger bg-danger-subtle px-3 py-3">
      <div className="flex items-start gap-2">
        {offline ? <ServerOff size={15} className="mt-0.5 shrink-0 text-danger" /> : <TriangleAlert size={15} className="mt-0.5 shrink-0 text-danger" />}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-danger">{offline ? '后端未启动或不可达' : '进化产品接口请求失败'}</p>
          <p className="mt-1 break-words text-xs leading-relaxed text-text-secondary">{error}</p>
        </div>
        <button type="button" onClick={onRetry} className="flex shrink-0 items-center gap-1 rounded border border-danger px-2 py-1 text-xs text-danger transition-colors duration-150 hover:bg-danger hover:text-bg-primary">
          <RefreshCw size={11} /> 重试
        </button>
      </div>
    </div>
  );
}

function pct(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const percent = value * 100;
  return `${Number.isInteger(percent) ? percent : percent.toFixed(1)}%`;
}

function fmtTime(ts: number): string {
  if (!ts) return '时间未知';
  return new Date(ts).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}