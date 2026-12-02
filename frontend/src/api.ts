import type { ApiProblem } from './model';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (options.signal?.aborted) abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  const timeout = window.setTimeout(abort, 10_000);
  try {
    const response = await fetch(path, { ...options, credentials: 'same-origin', signal: controller.signal,
      headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers } });
    const data = await response.json().catch(() => null) as T & { error?: ApiProblem };
    if (!response.ok) throw new ApiError(response.status, data?.error?.code ?? 'HTTP_ERROR',
      data?.error?.message ?? '요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.');
    if (!data) throw new ApiError(502, 'INVALID_RESPONSE', '서버의 응답을 확인하지 못했어요. 다시 시도해 주세요.');
    return data;
  } catch (error) {
    if (options.signal?.aborted || error instanceof ApiError) throw error;
    throw new ApiError(0, controller.signal.aborted ? 'TIMEOUT' : 'NETWORK', controller.signal.aborted
      ? '응답이 지연되고 있어요. 같은 내용으로 다시 시도할 수 있어요.'
      : '서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.');
  } finally {
    window.clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abort);
  }
}
