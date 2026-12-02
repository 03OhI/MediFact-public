export const ID = '11111111-1111-4111-8111-111111111111';
export const SENTENCE = '규칙적인 운동은 혈압 개선에 도움을 줄 수 있다.';
const prefix = '🙂 건강 소식입니다.\n';
export const ARTICLE = prefix + SENTENCE + '\n' + SENTENCE;

export function analysis() {
  const start = Array.from(prefix).length;
  const length = Array.from(SENTENCE).length;
  return {
    analysis_id: ID,
    input: { analysis_id: ID, input_mode: 'article', source_type: 'paste', title: null,
      text: ARTICLE, source_url: null, content_hash: 'test', created_at: new Date().toISOString() },
    claims: [0, 1].map((index) => ({ claim_id: `claim-${index}`, analysis_id: ID,
      text: SENTENCE, source_sentence: SENTENCE,
      source_span: [start + index * (length + 1), start + index * (length + 1) + length],
      origin: 'extracted', extraction_method: 'medical-relation-rules-v1' })),
    selected_claim_ids: [],
    stages: { style: 'unavailable', claim_extraction: 'succeeded',
      claim_verification: { 'claim-0': 'not_started', 'claim-1': 'not_started' } },
    claim_extraction_error: null,
    style_results: ['광고성', '자극성', '낚시성'].map((type) => ({ type, status: 'unavailable', score: null })),
    fact_results: [], expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    metadata: { extractor_version: 'medical-relation-rules-v1', llm_identifier: null },
  };
}
