/**
 * P3：π′ 细判观测面展示语义（纯函数，供 PolicyVersionsModal 与判据共用）。
 */
export type HeldoutVerdict = 'accept' | 'reject' | 'undecidable';

export function heldoutPresentation(verdict: HeldoutVerdict): { label: string; className: string } {
  switch (verdict) {
    case 'accept':
      return { label: '评估通过', className: 'text-success' };
    case 'reject':
      return { label: '评估未过（已回滚）', className: 'text-danger' };
    default:
      return { label: '评估待定', className: 'text-warning' };
  }
}

export function formatScoreDelta(delta: number | null): string {
  if (delta === null || !Number.isFinite(delta)) return '—';
  return `${delta > 0 ? '+' : ''}${delta.toFixed(2)}`;
}
