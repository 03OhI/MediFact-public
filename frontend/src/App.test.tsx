import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { ARTICLE, ID, SENTENCE, analysis } from './test/fixtures';

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { 'Content-Type': 'application/json' },
});

beforeEach(() => window.history.replaceState({}, '', '/'));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

async function review(text = ARTICLE) {
  fireEvent.change(screen.getByLabelText('기사 본문', { selector: 'textarea' }), { target: { value: text } });
  await userEvent.click(screen.getByRole('button', { name: '입력 내용 확인' }));
}

describe('input and confirmation', () => {
  it('keeps the public preview local even with an analysis hash or form submission', async () => {
    vi.stubEnv('VITE_PREVIEW_ONLY', 'true');
    window.history.replaceState({}, '', `/#analysis=${ID}`);
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    render(<App />);
    expect(screen.getByText('화면 미리보기')).toBeVisible();
    await review();
    const disabled = screen.getByRole('button', { name: '미리보기에서는 분석할 수 없어요' });
    expect(disabled).toBeDisabled();
    fireEvent.submit(disabled.closest('form')!);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('does not submit during confirmation, preserves drafts across modes', async () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    render(<App />);
    fireEvent.change(screen.getByLabelText('기사 본문', { selector: 'textarea' }), { target: { value: ARTICLE } });
    await userEvent.click(screen.getByLabelText('주장 한 문장'));
    fireEvent.change(screen.getByLabelText('확인할 주장'), { target: { value: SENTENCE } });
    await userEvent.click(screen.getByLabelText('기사 본문', { selector: 'input' }));
    expect(screen.getByLabelText('기사 본문', { selector: 'textarea' })).toHaveValue(ARTICLE);
    await userEvent.click(screen.getByRole('button', { name: '입력 내용 확인' }));
    expect(screen.getByRole('heading', { name: '이 내용으로 시작할까요?' })).toBeVisible();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('counts code points and rejects excess claim input without truncation', async () => {
    vi.stubGlobal('fetch', vi.fn()); render(<App />);
    await userEvent.click(screen.getByLabelText('주장 한 문장'));
    const field = screen.getByLabelText('확인할 주장');
    fireEvent.change(field, { target: { value: '가'.repeat(499) + '🙂' } });
    expect(screen.getByText('500 / 500자')).toBeVisible();
    fireEvent.change(field, { target: { value: '가'.repeat(500) + '🙂' } });
    await userEvent.click(screen.getByRole('button', { name: '입력 내용 확인' }));
    expect(field).toHaveValue('가'.repeat(500) + '🙂');
    expect(screen.getByText('주장은 500자까지 입력할 수 있어요.')).toBeVisible();
    expect(field).toHaveFocus();
  });

  it('keeps one request in flight and reuses its key after an uncertain network failure', async () => {
    let rejectFirst!: (reason: Error) => void;
    const bodies: string[] = [];
    const fetcher = vi.fn((_url: string, options?: RequestInit) => {
      if (options?.method === 'POST') {
        bodies.push(String(options.body));
        if (bodies.length === 1) return new Promise<Response>((_resolve, reject) => { rejectFirst = reject; });
        return Promise.resolve(json({ analysis_id: ID, expires_at: analysis().expires_at }, 202));
      }
      return Promise.resolve(json(analysis()));
    });
    vi.stubGlobal('fetch', fetcher); render(<App />); await review();
    const button = screen.getByRole('button', { name: '주장 후보 찾기' });
    fireEvent.click(button); fireEvent.click(button);
    expect(bodies).toHaveLength(1);
    await act(async () => rejectFirst(new TypeError('offline')));
    expect(await screen.findByText('서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: '주장 후보 찾기' }));
    await screen.findByRole('heading', { name: '기사에서 찾은 주장' });
    expect(bodies).toHaveLength(2);
    expect(JSON.parse(bodies[0]).request_key).toBe(JSON.parse(bodies[1]).request_key);
    expect(JSON.parse(bodies[1]).text).toBe(ARTICLE);
  });

  it('does not reopen a submitted result after browser navigation', async () => {
    let resolve!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((done) => { resolve = done; })));
    render(<App />); await review();
    fireEvent.click(screen.getByRole('button', { name: '주장 후보 찾기' }));
    act(() => { window.history.replaceState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')); });
    await act(async () => resolve(json({ analysis_id: ID }, 202)));
    expect(window.location.hash).toBe('');
    expect(screen.getByRole('button', { name: '입력 내용 확인' })).toBeVisible();
  });
});

describe('analysis lifecycle', () => {
  it('does not claim extraction completed when the extractor is unavailable', async () => {
    window.history.replaceState({}, '', `/#analysis=${ID}`);
    const value = analysis();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ ...value, claims: [],
      stages: { ...value.stages, claim_extraction: 'unavailable', claim_verification: {} } })));
    render(<App />);
    expect(await screen.findByText('주장 찾기 이용 불가')).toBeVisible();
    expect(screen.queryByText('주장 찾기 완료')).not.toBeInTheDocument();
  });

  it('starts unselected and highlights the exact second occurrence after an emoji', async () => {
    window.location.hash = `analysis=${ID}`;
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(analysis())));
    render(<App />);
    await screen.findByRole('heading', { name: '기사에서 찾은 주장' });
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(2);
    checkboxes.forEach((checkbox) => expect(checkbox).not.toBeChecked());
    await userEvent.click(screen.getAllByRole('button', { name: '원문 보기' })[1]);
    const source = screen.getByTestId('source-text');
    const mark = source.querySelector('mark')!;
    expect(mark.textContent).toBe(SENTENCE);
    expect(mark.previousSibling?.textContent).toContain(SENTENCE);
    expect(within(source).getByText(SENTENCE, { selector: 'mark' })).toBeVisible();
    expect(screen.getByRole('button', { name: '문헌 검증 준비 중' })).toBeDisabled();
  });

  it('discards a delayed response after leaving an analysis', async () => {
    window.location.hash = `analysis=${ID}`;
    let resolve!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((done) => { resolve = done; })));
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: '새 입력' }));
    await act(async () => resolve(json(analysis())));
    expect(screen.getByLabelText('기사 본문', { selector: 'textarea' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: '기사에서 찾은 주장' })).not.toBeInTheDocument();
  });

  it('shows an unavailable result on 404 and stops fetching', async () => {
    window.location.hash = `analysis=${ID}`;
    const fetcher = vi.fn().mockResolvedValue(json({ error: { code: 'NOT_FOUND', message: '없음' } }, 404));
    vi.stubGlobal('fetch', fetcher); render(<App />);
    expect(await screen.findByRole('heading', { name: '이 결과를 불러올 수 없어요' })).toBeVisible();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('stops polling when queued work finishes with zero candidates', async () => {
    window.location.hash = `analysis=${ID}`;
    const ready = analysis(); ready.claims = [];
    const queued = { ...ready, stages: { ...ready.stages, claim_extraction: 'queued' } };
    const fetcher = vi.fn().mockResolvedValueOnce(json(queued)).mockResolvedValueOnce(json(ready));
    vi.stubGlobal('fetch', fetcher); render(<App />);
    expect(await screen.findByText('기사 속 주장을 찾고 있어요.')).toBeVisible();
    await waitFor(() => expect(screen.getByText('검증할 주장 후보를 찾지 못했어요.')).toBeVisible(), { timeout: 2500 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('removes an already-expired result without showing its text', async () => {
    window.location.hash = `analysis=${ID}`;
    const expired = { ...analysis(), expires_at: new Date(Date.now() - 1000).toISOString() };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(expired))); render(<App />);
    expect(await screen.findByRole('heading', { name: '이 결과를 불러올 수 없어요' })).toBeVisible();
    expect(screen.queryByText(SENTENCE)).not.toBeInTheDocument();
  });

  it('removes terminal results when their lifetime ends without another fetch', async () => {
    window.history.replaceState({}, '', `/#analysis=${ID}`);
    const expiring = { ...analysis(), expires_at: new Date(Date.now() + 500).toISOString() };
    const fetcher = vi.fn().mockResolvedValue(json(expiring));
    vi.stubGlobal('fetch', fetcher); render(<App />);
    await screen.findByRole('heading', { name: '기사에서 찾은 주장' });
    expect(await screen.findByRole('heading', { name: '이 결과를 불러올 수 없어요' })).toBeVisible();
    expect(screen.queryByTestId('source-text')).not.toBeInTheDocument();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('retries failed extraction once with the API target and resumes loading', async () => {
    window.history.replaceState({}, '', `/#analysis=${ID}`);
    const ready = analysis();
    const failed = { ...ready, claims: [], stages: { ...ready.stages, claim_extraction: 'failed' },
      claim_extraction_error: { code: 'EXTRACTION_FAILED', message: '다시 시도해 주세요.', retryable: true } };
    const fetcher = vi.fn().mockResolvedValueOnce(json(failed))
      .mockResolvedValueOnce(json({ analysis_id: ID }, 202)).mockResolvedValueOnce(json(ready));
    vi.stubGlobal('fetch', fetcher); render(<App />);
    const retry = await screen.findByRole('button', { name: '주장 찾기 다시 시도' });
    fireEvent.click(retry); fireEvent.click(retry);
    await screen.findByRole('checkbox', { name: '주장 1 선택' });
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls[1][0]).toBe(`/api/analyses/${ID}/retries`);
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ stage: 'claim_extraction', target_id: ID });
  });
});
