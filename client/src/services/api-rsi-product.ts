/**
 * 进化产品 API —— 四维覆盖读数 + Update 链路证据。
 * 独立文件：避免 api-rsi.ts（518 行，存量豁免）加代码超 300 行棘轮上限。
 * D2（前端 stores/services，首次需人批）。
 */
import { ApiError, parseErrorResponse } from './api-http';
import { REQUEST_TIMEOUT_MS } from './api-http';

/** 四维覆盖读数：Act / Judge / Memory / Update 题数分布。 */
export interface DimensionCoverage {
  act: number;
  judge: number;
  memory: number;
  update: number;
  total: number;
}

/** Update 链路证据：判决 → π' → 下一次 Act 是否真的改了。 */
export interface UpdateChainEvidence {
  judgeRunId: number;
  policyVersionBefore: number | null;
  policyVersionAfter: number | null;
  nextActChanged: boolean | null;
  detail: string;
}

/** 四维覆盖读数：GET /api/v1/rsi/product/coverage。 */
export async function getProductCoverage(): Promise<DimensionCoverage> {
  let res: Response;
  try {
    res = await fetch('/api/v1/rsi/product/coverage', { cache: 'no-store', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch {
    throw new ApiError('BACKEND_UNREACHABLE', '无法连接后端服务（可能未启动或端口不通），启动后点「重试」即可。', 0);
  }
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as DimensionCoverage;
}

/** Update 链路证据：GET /api/v1/rsi/product/update-chain?session=。 */
export async function getUpdateChainEvidence(sessionId: string): Promise<UpdateChainEvidence> {
  let res: Response;
  try {
    res = await fetch(`/api/v1/rsi/product/update-chain?session=${encodeURIComponent(sessionId)}`, { cache: 'no-store', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch {
    throw new ApiError('BACKEND_UNREACHABLE', '无法连接后端服务（可能未启动或端口不通），启动后点「重试」即可。', 0);
  }
  if (!res.ok) throw await parseErrorResponse(res);
  return (await res.json()) as UpdateChainEvidence;
}