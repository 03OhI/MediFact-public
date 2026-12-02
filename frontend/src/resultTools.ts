export interface ResultEvidence { id: string; title: string; excerpt: string; explanation: string; url: string | null }
export interface ResultReadout {
  id: string; example: boolean; claim: string; verdict: string; confirmed: string; unknown: string;
  audience: string; explanation: string; checkedAt: string; evidence: ResultEvidence[];
}
export interface ResultAnswer { text: string; evidenceIds: string[]; supported: boolean }
export function shareSections(result: ResultReadout) {
  return [
    { title: '살펴본 주장', text: result.claim },
    { title: '결과', text: result.verdict },
    { title: '확인한 내용', text: result.confirmed },
    { title: '아직 모르는 점', text: result.unknown },
    { title: '출처', text: result.evidence.map((item) => `${item.title}\n${item.explanation}${item.url ? `\n${item.url}` : ''}`).join('\n\n') || '확인된 출처 없음' },
    { title: result.example ? '예시 기준일' : '확인 날짜', text: result.checkedAt },
  ];
}

export function shareText(result: ResultReadout): string {
  return ['MediFact · 가족에게 전하는 요약',
    ...(result.example ? ['화면 예시 · 가상 자료이며 실제 분석 결과가 아니에요.'] : []),
    ...shareSections(result).map(({ title, text }) => `${title}\n${text}`),
  ].join('\n\n');
}

// Only the example's explicitly supported questions have prepared answers.
// This is not a classifier or a connection to a medical question-answering model.
export function answerQuestion(result: ResultReadout, question: string): ResultAnswer {
  const normalized = question.trim().replace(/[?？.!。\s]/g, '');
  const replies: [string[], string][] = [
    [['무슨 뜻이에요', '왜 범위 초과인가요'], result.explanation],
    [['누구에게 해당하나요', '누구에게 해당하는 연구인가요'], result.audience],
    [['어떤 근거인가요', '출처가 무엇인가요'], result.evidence.map((item) => `${item.title}: “${item.excerpt}” ${item.explanation}`).join('\n')],
    [['아직 모르는 점은', '무엇을 알 수 없나요'], result.unknown],
  ];
  const reply = result.example && result.evidence.length > 0
    ? replies.find(([questions]) => questions.some((item) => item.replace(/\s/g, '') === normalized)) : undefined;
  return reply ? { text: reply[1], evidenceIds: result.evidence.map((item) => item.id), supported: true }
    : { text: '현재 결과에서 확인할 수 없는 질문이에요. 이 화면 예시에서는 추천 질문에 준비된 답변만 보여드려요. 개인의 진단이나 치료 방법은 이 자료로 판단할 수 없어요.', evidenceIds: [], supported: false };
}
