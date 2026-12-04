/** 完整测试调用判定：完整 vitest / npm test 必须走 agent.verify，而不是 sys.exec。 */
import type { ExecCommandVerdict } from './sys-exec.policy.js';

export function fullTestVerdict(command: string, args: readonly string[]): ExecCommandVerdict | null {
  const name = command.trim().toLowerCase();
  const raw = args.map((a) => String(a));
  // npm 的 test 家族脚本（test / test:ci / test:unit …）默认都是全量跑，一律不放行。
  const script = raw[0]?.toLowerCase() === 'run' ? raw[1]?.toLowerCase() : raw[0]?.toLowerCase();
  const isNpmTest =
    (name === 'npm' || name === 'npm.cmd') && typeof script === 'string' && /^test(:.*)?$/.test(script);
  const isVitestToken = (a: string): boolean => /(^|[\\/])vitest(\.mjs)?$/i.test(a) || a.toLowerCase() === 'vitest';
  const vitestAt = raw.findIndex((a) => isVitestToken(a));
  // command 本身就是 vitest（如 command="vitest"）时，参数表直接就是它的 argv。
  const after = vitestAt >= 0 ? raw.slice(vitestAt + 1) : isVitestToken(command.trim()) ? raw : [];
  // `run` 与 `--run`（含 `--run=true`）等价：两者都会跑全量并撞工具超时。
  const runAt = after.findIndex((a) => {
    const token = a.toLowerCase();
    return token === 'run' || token === '--run' || token.startsWith('--run=');
  });
  const target = runAt >= 0 ? after.slice(runAt + 1).find((a) => !a.startsWith('-') && /\.(test|spec)\.(ts|tsx|js|jsx)$/i.test(a)) : undefined;
  if (!isNpmTest && !(runAt >= 0 && !target)) return null;
  const hit = isNpmTest ? `npm 脚本 "${script ?? ''}"` : `${after[runAt] ?? 'run'} 全量运行`;
  return {
    ok: false,
    code: 'INVALID_ARGS',
    message: `sys.exec 不允许运行完整 vitest / npm test：会撞工具超时（命中：${hit}）`,
    suggestion: '改用 agent.verify(package="server", checks=["test"])；单文件测试用 test.run',
  };
}
