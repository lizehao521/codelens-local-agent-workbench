// R35 判据：ModelMarket fmtCount NaN/Infinity 守卫
// 缺陷：fmtCount(n: number) 无 Number.isFinite 守卫；limits.maxOutputTokens=NaN（!== null 守卫不拦 NaN）→ "NaN"；= Infinity → "InfinityK"。
// 修复方向：fmtCount 加 Number.isFinite 守卫 → "—"。
// 反向断言：基线（未修复）渲染文本含 NaN/Infinity → 本判据红；修复后不含 → 绿。

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { ModelMarket } from '../src/components/settings/ModelMarket';
import { useSettingsStore } from '../src/stores/settingsStore';
import type { Provider } from '../src/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NAN_PROVIDER: Provider = {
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
  ...NAN_PROVIDER,
  id: 'relay-inf',
  models: [
    {
      ...NAN_PROVIDER.models[0],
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
    root.render(createElement(ModelMarket));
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

describe('ModelMarket —— fmtCount NaN/Infinity 守卫（R35）', () => {
  it('limits.maxOutputTokens=NaN 时不显示 NaN（脏数据守卫）', () => {
    mountWithProvider(NAN_PROVIDER, 'm-nan');
    const text = container.textContent ?? '';
    expect(text).not.toContain('NaN');
  });

  it('limits.maxOutputTokens=Infinity 时不显示 Infinity（脏数据守卫）', () => {
    mountWithProvider(INF_PROVIDER, 'm-inf');
    const text = container.textContent ?? '';
    expect(text).not.toContain('Infinity');
  });
});