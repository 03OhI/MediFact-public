import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';

beforeEach(() => { window.history.replaceState({}, '', '/'); vi.stubEnv('VITE_PREVIEW_ONLY', 'true'); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('result experience example', () => {
  it('opens without sending an input and keeps the uncertainty when switching reading modes', () => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher); render(<App />);
    fireEvent.click(screen.getByRole('button', { name: '결과 화면 예시 보기' }));
    const readout = screen.getByRole('region', { name: '결과 읽어보기' });
    expect(screen.getByRole('heading', { name: '아직 모르는 점' })).toBeVisible();
    expect(screen.getByText('연구 조건 메모 · 가상 자료')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '자세히 보기' }));
    expect(within(readout).getByText(/실제 논문의 인용문이 아니라/)).toBeVisible();
    expect(within(readout).getByText(/다른 나이대나 다른 조건에서도/)).toBeVisible();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('answers only example questions and does not execute submitted markup or transmit questions', () => {
    window.history.replaceState({}, '', '/#example-result');
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher); render(<App />);
    fireEvent.click(screen.getByRole('button', { name: '누구에게 해당하나요?' }));
    const answers = screen.getByRole('log', { name: '결과 질문과 답변' });
    expect(within(answers).getByText(/실제 나이·인원·기간 정보는 넣지 않았어요/)).toBeVisible();
    fireEvent.change(screen.getByRole('textbox', { name: '결과에 대해 질문하기' }), { target: { value: '<script>alert(1)</script> 약을 끊어도 되나요?' } });
    fireEvent.click(screen.getByRole('button', { name: '질문하기' }));
    expect(within(answers).getByText(/현재 결과에서 확인할 수 없는 질문/)).toBeVisible();
    expect(answers.querySelector('script')).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('preserves the user draft when visiting the example and returning home', () => {
    render(<App />);
    fireEvent.change(screen.getByRole('textbox', { name: '기사 본문' }), { target: { value: '사용자가 입력한 기사 본문이에요.' } });
    fireEvent.click(screen.getByRole('button', { name: '결과 화면 예시 보기' }));
    expect(screen.queryByText('사용자가 입력한 기사 본문이에요.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '입력 화면으로 돌아가기' }));
    expect(screen.getByRole('textbox', { name: '기사 본문' })).toHaveValue('사용자가 입력한 기사 본문이에요.');
  });
});
