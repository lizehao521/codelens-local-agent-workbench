// P1-1（RSI/π·全栈·前端 D1）：ToolsZone 未知 risk 枚举不得静默空白。
// 缺陷：ToolsZone.tsx 第 12-17 行 RISK_LABEL/RISK_CLASS 为 Record<RiskLevel, ...>，
//       第 102-104 行直接 RISK_CLASS[tool.risk] / RISK_LABEL[tool.risk] 渲染无兜底。
//       后端工具注册表 risk 枚举先行演进（如新增 critical）而前端未更新时，
//       RISK_LABEL[unknown] = undefined → 工具卡风险标签渲染空白、样式丢失（安全提示静默消失）。
// 修复方向：riskLabel = RISK_LABEL[tool.risk] ?? '未知风险'；
//           riskClass = RISK_CLASS[tool.risk] ?? 'bg-bg-tertiary text-text-tertiary'（中性色 Token）。
// 反向断言：已知 low/medium/high 的标签与颜色保持不变。

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { RiskLevel, ToolDefinitionPublic } from '../src/types';

vi.mock('../src/services/api', () => ({
  listTools: vi.fn(),
  patchTool: vi.fn(),
}));

import { listTools } from '../src/services/api';
import { ToolsZone } from '../src/components/settings/ToolsZone';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function baseTool(overrides: Record<string, unknown> = {}): ToolDefinitionPublic {
  return {
    name: 'demo.tool',
    wireName: 'demo_tool',
    displayName: '示例工具',
    category: 'compute',
    description: '用于渲染测试',
    risk: 'low',
    approvalMode: 'none',
    enabled: true,
    source: 'builtin',
    ...overrides,
  } as unknown as ToolDefinitionPublic;
}

async function renderOne(tool: ToolDefinitionPublic): Promise<void> {
  vi.mocked(listTools).mockResolvedValue({
    tools: [tool],
    grouped: { low: [], medium: [], high: [] },
  });
  await act(async () => {
    root.render(createElement(ToolsZone));
  });
  // 等 load() 内 listTools().then 链跑完（setLoading(false)）
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

/** 找到风险标签那个 span（其文本恰为标签文案），用于断言 className 颜色 Token。 */
function riskSpan(label: string): HTMLElement | null {
  const spans = Array.from(container.querySelectorAll('span'));
  return (spans.find((s) => (s.textContent ?? '').trim() === label) as HTMLElement | undefined) ?? null;
}

describe('ToolsZone —— 未知 risk 枚举兜底（P1-1）', () => {
  it('前置条件 + 未知 risk（critical）必须渲染兜底文案与中性色，不得空白', async () => {
    // 后端枚举先行演进：注入未知枚举 critical
    const futureTool = baseTool({ name: 'future.tool', displayName: '未来工具', risk: 'critical' as unknown as RiskLevel });
    await renderOne(futureTool);

    const span = riskSpan('未知风险');
    // 基线（未修复）：RISK_LABEL['critical'] = undefined → 空白，找不到该 span → 红
    expect(span).not.toBeNull();
    // 兜底样式须为中性色 Token（design-tokens 存在 --color-text-tertiary / --color-bg-tertiary）
    expect(span?.className).toContain('text-text-tertiary');
    expect(span?.className).toContain('bg-bg-tertiary');
  });

  it('已知 low 风险标签与颜色保持不变', async () => {
    await renderOne(baseTool({ risk: 'low' }));
    const span = riskSpan('低风险');
    expect(span).not.toBeNull();
    expect(span?.className).toContain('text-success');
    expect(span?.className).toContain('bg-success-subtle');
  });

  it('已知 medium 风险标签与颜色保持不变', async () => {
    await renderOne(baseTool({ risk: 'medium' }));
    const span = riskSpan('中风险');
    expect(span).not.toBeNull();
    expect(span?.className).toContain('text-warning');
    expect(span?.className).toContain('bg-warning-subtle');
  });

  it('已知 high 风险标签与颜色保持不变', async () => {
    await renderOne(baseTool({ risk: 'high' }));
    const span = riskSpan('高风险');
    expect(span).not.toBeNull();
    expect(span?.className).toContain('text-danger');
    expect(span?.className).toContain('bg-danger-subtle');
  });
});
