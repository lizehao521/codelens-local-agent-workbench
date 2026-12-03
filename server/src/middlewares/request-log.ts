/** Minimal request logging: method/path/status/duration only. Never logs body, headers, or keys. */

import type { NextFunction, Request, Response } from 'express';
import { config } from '../config/env.js';

/** D23：查询串里可能带密钥/恢复码；日志只保留路径与脱敏后的参数。 */
const SENSITIVE_QUERY = /^(token|device_?token|recovery|recovery_?code|code|api_?key|key|secret|password|signature|sig)$/i;

export function redactUrl(url: string): string {
  const queryAt = url.indexOf('?');
  if (queryAt < 0) return url;
  const path = url.slice(0, queryAt);
  const params = new URLSearchParams(url.slice(queryAt + 1));
  let changed = false;
  for (const key of [...params.keys()]) {
    if (SENSITIVE_QUERY.test(key)) {
      params.set(key, '***');
      changed = true;
    }
  }
  return changed ? `${path}?${params.toString()}` : url;
}

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  if (config.nodeEnv === 'test') {
    next();
    return;
  }
  const startedAt = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - startedAt;
    const line = `${req.method} ${redactUrl(req.originalUrl)} ${res.statusCode} ${durationMs}ms`;
    // eslint-disable-next-line no-console
    console.log(line);
  });
  next();
}
