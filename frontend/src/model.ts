export type Mode = 'article' | 'claim';
export type Status = 'not_started' | 'queued' | 'running' | 'succeeded' | 'failed' | 'unavailable' | 'not_applicable' | 'partial';
export interface Draft { title: string; text: string; sourceUrl: string }
export interface ApiProblem { code: string; message: string; retryable?: boolean; request_id?: string }
export interface Claim {
  claim_id: string; text: string; source_sentence: string | null;
  source_span: [number, number] | null; origin: 'direct' | 'extracted'; extraction_method: string;
}
export interface Analysis {
  analysis_id: string;
  input: { input_mode: Mode; title: string | null; text: string; source_url: string | null };
  claims: Claim[]; selected_claim_ids: string[];
  stages: { style: Status; claim_extraction: Status; claim_verification: Record<string, Status> };
  claim_extraction_error: ApiProblem | null;
  style_results: { type: string; status: Status; score: number | null }[];
  expires_at: string;
}
export interface Accepted { analysis_id: string; expires_at: string }
export const emptyDraft = (): Draft => ({ title: '', text: '', sourceUrl: '' });
export const normalize = (text: string) => text.replace(/\r\n?/g, '\n');
export const count = (text: string) => Array.from(normalize(text)).length;
export const pending = (analysis: Analysis) => [analysis.stages.style, analysis.stages.claim_extraction,
  ...Object.values(analysis.stages.claim_verification)].some((value) => value === 'queued' || value === 'running');

export function validSource(value: string): boolean {
  try {
    const url = new URL(value);
    return value.length <= 2048 && !/\s/.test(value) && ['http:', 'https:'].includes(url.protocol)
      && !url.username && !url.password;
  } catch { return false; }
}

export function validate(draft: Draft, mode: Mode): Partial<Record<keyof Draft, string>> {
  const errors: Partial<Record<keyof Draft, string>> = {};
  if (!draft.text.trim()) errors.text = mode === 'article' ? '기사 본문을 입력해 주세요.' : '확인할 주장을 입력해 주세요.';
  else if (count(draft.text) > (mode === 'article' ? 20_000 : 500))
    errors.text = mode === 'article' ? '본문은 20,000자까지 입력할 수 있어요.' : '주장은 500자까지 입력할 수 있어요.';
  else {
    const letters = draft.text.match(/\p{L}/gu)?.length ?? 0;
    const korean = draft.text.match(/[가-힣ㄱ-ㅎㅏ-ㅣ\u1100-\u11ff]/gu)?.length ?? 0;
    if (!letters || korean / letters < 0.2) errors.text = '현재는 한국어 입력을 지원해요.';
  }
  if (mode === 'article' && count(draft.title) > 300) errors.title = '제목은 300자까지 입력할 수 있어요.';
  if (draft.sourceUrl && !validSource(draft.sourceUrl)) errors.sourceUrl = '올바른 http 또는 https 출처 주소를 입력해 주세요.';
  return errors;
}
