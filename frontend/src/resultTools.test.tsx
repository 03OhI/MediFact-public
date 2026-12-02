import { describe, expect, it } from 'vitest';
import { answerQuestion, shareText } from './resultTools';
import { exampleResult } from './resultDemo';

describe('result companion content', () => {
  it('keeps example marking, the claim, uncertainty, sources and date in shared text', () => {
    const text = shareText(exampleResult);
    for (const part of ['화면 예시', exampleResult.claim, exampleResult.verdict, exampleResult.confirmed,
      exampleResult.unknown, exampleResult.checkedAt, exampleResult.evidence[0].title]) expect(text).toContain(part);
    expect(text).not.toContain('http');
  });
  it('answers audience questions only from the current result and links the recorded evidence', () => {
    const answer = answerQuestion(exampleResult, '누구에게 해당하는 연구인가요?');
    expect(answer.supported).toBe(true);
    expect(answer.text).toBe(exampleResult.audience);
    expect(answer.evidenceIds).toEqual(['example-note']);
  });
  it('does not fabricate advice or sources for questions outside the result', () => {
    const answer = answerQuestion(exampleResult, '지금 먹는 약을 끊어도 돼요?');
    expect(answer.supported).toBe(false);
    expect(answer.text).toContain('현재 결과');
    expect(answer.evidenceIds).toEqual([]);
  });
});
