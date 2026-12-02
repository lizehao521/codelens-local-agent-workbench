/**
 * 进化产品 · Update 维读数卡 —— 四维覆盖 + Update 链路证据。
 * D1（client/src/components，可自动）。
 * 消费 /api/v1/rsi/product/coverage + /api/v1/rsi/product/update-chain。
 * 不编造数据：后端未就绪时显示错误与重试（C4 unexec≠pass）。
 */
import { Layers, ArrowRight, TriangleAlert, RefreshCw } from 'lucide-react';
import { getProductCoverage, getUpdateChainEvidence } from '../../services/api-rsi-product';
import { useAsyncData } from '../../hooks/useAsyncData';
import { cn } from '../../lib/cn';

interface EvolutionProductCoverageProps {
  sessionId: string | null;
}

export function EvolutionProductCoverage({ sessionId }: EvolutionProductCoverageProps) {
  const { data: coverage, error: covError, loading: covLoading, reload: covReload } = useAsyncData(
    () => getProductCoverage(),
    [],
    { enabled: !!sessionId, errorMessage: '加载四维覆盖读数失败' },
  );
  const { data: chain, error: chainError, loading: chainLoading, reload: chainReload } = useAsyncData(
    () => (sessionId ? getUpdateChainEvidence(sessionId) : Promise.reject(new Error('未选择会话'))),
    [sessionId],
    { enabled: !!sessionId, errorMessage: '加载 Update 链路证据失败' },
  );
  return (
    <div className="space-y-2">
      <section className="rounded-md border border-border bg-bg-primary p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Layers size={16} className="shrink-0 text-text-secondary" />
          <h3 className="text-sm font-semibold text-text-primary">四维覆盖 · Act/Judge/Memory/Update</h3>
        </div>
        {covLoading ? (
          <p className="mt-2 text-xs text-text-tertiary">读取中…</p>
        ) : covError ? (
          <ErrorLine error={covError} onRetry={covReload} />
        ) : coverage ? (
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <DimTile label="Act" value={coverage.act} total={coverage.total} />
            <DimTile label="Judge" value={coverage.judge} total={coverage.total} />
            <DimTile label="Memory" value={coverage.memory} total={coverage.total} />
            <DimTile label="Update" value={coverage.update} total={coverage.total} highlight={coverage.update === 0} />
          </div>
        ) : null}
      </section>
      <section className="rounded-md border border-border bg-bg-primary p-3">
        <div className="flex flex-wrap items-center gap-2">
          <ArrowRight size={16} className="shrink-0 text-text-secondary" />
          <h3 className="text-sm font-semibold text-text-primary">Update 链路 · 判决→π&apos;→下一 Act</h3>
        </div>
        {chainLoading ? (
          <p className="mt-2 text-xs text-text-tertiary">读取中…</p>
        ) : chainError ? (
          <ErrorLine error={chainError} onRetry={chainReload} />
        ) : chain ? (
          <div className="mt-2 space-y-1 text-xs">
            <p className="font-mono text-text-secondary">
              判决 r{chain.judgeRunId} → π&apos; v{chain.policyVersionAfter ?? '—'}{' '}
              {chain.nextActChanged ? '→ 下一 Act 已用新 π' : '→ 无后续 Act'}
            </p>
            <p className="text-text-tertiary">{chain.detail}</p>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function DimTile({ label, value, total, highlight }: { label: string; value: number; total: number; highlight?: boolean }) {
  return (
    <div className={cn('rounded-md border bg-bg-secondary px-2.5 py-2', highlight ? 'border-warning bg-warning-subtle' : 'border-border')}>
      <p className="text-[11px] text-text-tertiary">{label}</p>
      <p className={cn('mt-0.5 truncate text-base font-semibold', highlight ? 'text-warning' : 'text-text-primary')}>{value}</p>
      <p className="mt-0.5 text-[11px] text-text-tertiary">/ {total} 题</p>
    </div>
  );
}

function ErrorLine({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="mt-2 flex items-center gap-2 rounded border border-danger bg-danger-subtle px-2 py-1.5 text-xs text-danger">
      <TriangleAlert size={13} />
      <span className="flex-1 break-words">{error}</span>
      <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 rounded border border-danger px-1.5 py-0.5 text-[11px]">
        <RefreshCw size={11} /> 重试
      </button>
    </div>
  );
}