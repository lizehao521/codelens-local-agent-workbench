// E2：会话详情竞态护栏 —— 并发 selectSession 只认最后一次请求，过期响应/失败不得覆盖新状态。
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/services/api', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, getSessionDetail: vi.fn(), createSession: vi.fn() };
});

import { useServerSessionStore } from '../src/stores/serverSessionStore';
import { getSessionDetail, createSession } from '../src/services/api';

const mockedDetail = vi.mocked(getSessionDetail as unknown as (id: string, token?: string | null) => Promise<{ messages: unknown[]; session: unknown; toolCalls?: unknown[] }>);

beforeEach(() => {
  mockedDetail.mockReset();
  useServerSessionStore.setState({ messages: [], detailLoading: false, lastError: null, sessions: [] });
});

function detailOf(id: string) {
  return { messages: [{ id: `${id}-m` }], session: { id }, toolCalls: [] };
}

describe('E2 selectSession 竞态', () => {
  it('后发请求胜出：先慢后快，慢响应不覆盖', async () => {
    let resolveA: (v: unknown) => void = () => {};
    mockedDetail.mockImplementation((id: string) => {
      if (id === 'a') return new Promise((res) => { resolveA = res; }) as never;
      return Promise.resolve(detailOf(id)) as never;
    });
    const p1 = useServerSessionStore.getState().selectSession('a');
    const p2 = useServerSessionStore.getState().selectSession('b');
    await p2;
    expect(useServerSessionStore.getState().messages).toEqual(detailOf('b').messages);
    resolveA(detailOf('a'));
    await p1;
    // 过期响应必须被丢弃
    expect(useServerSessionStore.getState().messages).toEqual(detailOf('b').messages);
    expect(useServerSessionStore.getState().detailLoading).toBe(false);
  });

  it('过期失败不覆盖：慢失败时已切到新会话', async () => {
    let rejectA: (e: Error) => void = () => {};
    mockedDetail.mockImplementation((id: string) => {
      if (id === 'a') return new Promise((_res, rej) => { rejectA = rej; }) as never;
      return Promise.resolve(detailOf(id)) as never;
    });
    const p1 = useServerSessionStore.getState().selectSession('a');
    const p2 = useServerSessionStore.getState().selectSession('b');
    await p2;
    rejectA(new Error('网络断了'));
    await p1;
    expect(useServerSessionStore.getState().lastError).toBeNull();
    expect(useServerSessionStore.getState().messages).toEqual(detailOf('b').messages);
  });
});

const mockedCreate = vi.mocked(createSession as unknown as (input: unknown) => Promise<{ session: { id: string }; recoveryCode: string; deviceToken?: string }>);

describe('E4-F1 新建/删除会话作废在途详情（A/B 双开一致）', () => {
  it('createOnServer 后旧 selectSession 的迟到响应不得覆盖新会话视图', async () => {
    let resolveOld: (v: unknown) => void = () => {};
    mockedDetail.mockImplementation((id: string) => {
      if (id === 'old') return new Promise((res) => { resolveOld = res; }) as never;
      return Promise.resolve(detailOf(id)) as never;
    });
    mockedCreate.mockResolvedValue({ session: { id: 'new' }, recoveryCode: 'rc', deviceToken: undefined } as never);
    const p1 = useServerSessionStore.getState().selectSession('old');
    await useServerSessionStore.getState().createOnServer({ title: 't' } as never);
    resolveOld(detailOf('old'));
    await p1;
    expect(useServerSessionStore.getState().messages).toEqual([]);
    expect(useServerSessionStore.getState().activeSessionId).toBe('new');
  });
});

describe('X1 持久指针失败回退（E4-B-F3 闭环）', () => {
  it('失败后 localStorage 指针不落在坏会话上', async () => {
    localStorage.setItem('codelens.activeSession.v2', 'good');
    mockedDetail.mockRejectedValue(new Error('boom'));
    await useServerSessionStore.getState().selectSession('bad');
    expect(localStorage.getItem('codelens.activeSession.v2')).toBe('good');
  });

  it('成功后指针更新为新会话', async () => {
    localStorage.setItem('codelens.activeSession.v2', 'old');
    mockedDetail.mockResolvedValue(detailOf('new') as never);
    await useServerSessionStore.getState().selectSession('new');
    expect(localStorage.getItem('codelens.activeSession.v2')).toBe('new');
  });
});
