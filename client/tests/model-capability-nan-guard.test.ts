// R33 判据：ModelCapabilityPanel 调用限制 NaN/Infinity 格式化泄漏
// 缺陷：fmtCount 无 Number.isFinite 守卫；LimitItem 只检查 null/undefined，
//       limits.maxOutputTokens = NaN/Infinity（number 类型，脏数据可达）→ 显示 "NaN"/"InfinityK"。
// 修复方向：LimitItem 将 NaN/Infinity 归入「未标注」分支（与 null/undefined 同待遇）。
// 反向断言：基线（未修复）渲染文本含 NaN/Infinity → 本判据红；修复后不含 → 绿。

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { ModelCapabilityPanel } from '../src/components/settings/ModelCapabilityPanel';
import { useSettingsStore } from '../src/stores/settingsStore';
import type { Provider } from '../src/types';

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false, media: query, onchange: null,
    addListener: () => undefined, removeListener: () => undefined,
    addEventListener: () => undefined, removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BASE: Provider = {
  id: 'relay',
  name: 'OpenAI 兼容上游',
  baseUrl: 'https://relay.example/v1',
  defaultModel: 'm-nan',
  docsUrl: '',
  models: [
    {
      id: 'm-nan',
      name: '脏数据模型',
      capabilities: {
        nativeTools: true,
        toolChoiceValues: ['auto'],
        contextWindow: 65536,
        retainReasoningContent: false,
        requireToolStreamFlag: false,
        explicitParallelToolCalls: false,
      },
      limits: { maxOutputTokens: NaN, rateLimitRpm: NaN, rateLimitTpm: NaN, maxConcurrent: NaN },
      probeStatus: 'supported',
    },
  ],
};

const INF_PROVIDER: Provider = {
  ...BASE,
  id: 'relay-inf',
  models: [
    {
      ...BASE.models[0],
      id: 'm-inf',
      limits: { maxOutputTokens: Infinity, rateLimitRpm: Infinity, rateLimitTpm: Infinity, maxConcurrent: Infinity },
    },
  ],
};

let container: HTMLDivElement;
let root: Root;

function mountWithProvider(provider: Provider, modelId: string): void {
  useSettingsStore.setState({
    providers: [provider],
    providersLoaded: true,
    providersLoading: false,
    providersError: null,
    settings: { ...useSettingsStore.getState().settings, provider: provider.id, model: modelId },
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(createElement(ModelCapabilityPanel));
  });
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ sync: { lastStatus: 'success', lastModelCount: 39, lastRunAt: 1 }, recentLogs: [] }),
  })) as unknown as typeof fetch);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  vi.unstubAllGlobals();
});

describe('ModelCapabilityPanel —— 调用限制 NaN/Infinity 守卫（R33）', () => {
  it('limits.maxOutputTokens=NaN 时不显示 NaN（脏数据守卫）', () => {
    mountWithProvider(BASE, 'm-nan');
    const text = container.textContent ?? '';
    expect(text).not.toContain('NaN');
  });

  it('limits.maxOutputTokens=Infinity 时不显示 Infinity（脏数据守卫）', () => {
    mountWithProvider(INF_PROVIDER, 'm-inf');
    const text = container.textContent ?? '';
    expect(text).not.toContain('Infinity');
  });
});