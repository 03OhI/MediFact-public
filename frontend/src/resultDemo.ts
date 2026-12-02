import type { ResultReadout } from './resultTools';

export const exampleResult: ResultReadout = {
  id: 'example-scope', example: true,
  claim: '한 연구에서 관찰한 결과가 모든 사람에게 똑같이 해당한다.',
  verdict: '범위 초과 · 가상 예시',
  confirmed: '이 가상 자료는 특정 참여자와 정해진 조건에서 관찰한 결과만 설명해요.',
  unknown: '다른 나이대나 다른 조건에서도 같은 결과가 나타나는지는 이 자료로 알 수 없어요.',
  audience: '이 예시에서는 연구에 참여한 사람들과 조사한 조건에만 결과가 해당해요. 실제 나이·인원·기간 정보는 넣지 않았어요.',
  explanation: '기사의 표현은 모든 사람에게 해당한다고 하지만, 자료는 특정 참여자와 조건만 다뤄요. 이 차이를 설명하기 위한 가상 예시예요.',
  checkedAt: '2026-11-09',
  evidence: [{ id: 'example-note', title: '연구 조건 메모 · 가상 자료',
    excerpt: '관찰한 결과는 이 연구의 참여자와 조사 조건에 한정한다.',
    explanation: '실제 논문의 인용문이 아니라 화면 설명을 위해 만든 문장이에요. 실제 논문 링크는 없어요.', url: null }],
};
