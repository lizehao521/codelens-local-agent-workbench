/**
 * C1 声明：Act 维——把已定义的 code.review / code.annotate / code.merge 三个工具
 * 接入 runtime 并注入服务持有者，避免「工具存在但永远不可用」。
 *
 * 依赖：ReportRepository（Db）、ReviewConfig（env）、共享 OpenAICompatibleAdapter、
 * CheckpointService。静态审查不依赖上游；注释/对抗依赖 deepAssessor 凭据，未配置时
 * handler 返回 LLM_UNAVAILABLE，不阻断其他工具。
 */

import type { Db } from '../../repositories/db.js';
import type { OpenAICompatibleAdapter } from '../../providers/openai-compatible.adapter.js';
import type { CheckpointService } from '../tx/checkpoint.service.js';
import { loadReviewConfig } from './config.js';
import { ReportRepository } from './report.repository.js';
import { ReviewService } from './review.service.js';
import { AnnotateService } from './annotate.service.js';
import { MergeService } from './merge.service.js';
import { AdversaryService } from './adversary.service.js';
import { setReviewService } from '../../tools/builtin/code-review.tool.js';
import { setAnnotateService } from '../../tools/builtin/code-annotate.tool.js';
import { setMergeService } from '../../tools/builtin/code-merge.tool.js';

export interface CodeReviewAssemblyDeps {
  db: Db;
  adapter: OpenAICompatibleAdapter;
  checkpointService: CheckpointService;
  deepAssessorBaseUrl: string;
  serverApiKey: string;
  deepAssessorModel: string;
}

export function assembleCodeReview(deps: CodeReviewAssemblyDeps): void {
  const config = loadReviewConfig(process.env);
  const repo = new ReportRepository(deps.db);
  const creds = {
    baseUrl: deps.deepAssessorBaseUrl || 'https://api.openai.com',
    apiKey: deps.serverApiKey,
    model: deps.deepAssessorModel || 'openai-compatible',
  };
  const adversary = new AdversaryService(config, deps.adapter, creds, { concurrentSupported: true });
  setReviewService(new ReviewService(repo, config, adversary));
  setAnnotateService(new AnnotateService(repo, config, deps.adapter, creds, adversary));
  setMergeService(new MergeService(repo, config, deps.checkpointService));
}