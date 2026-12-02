import { useCallback, useEffect, useState } from 'react';
import { ApiError, request } from './api';
import { pending } from './model';
import type { Analysis } from './model';

interface Result { id: string | null; data: Analysis | null; error: string | null; missing: boolean }
const initial = (id: string | null): Result => ({ id, data: null, error: null, missing: false });

export function useAnalysis(id: string | null) {
  const [result, setResult] = useState<Result>(() => initial(id));
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    setResult(initial(id));
    if (!id) return;
    let active = true;
    const controller = new AbortController();
    let pollTimer = 0;
    let expiryTimer = 0;
    const expire = () => {
      if (!active) return;
      active = false;
      controller.abort();
      window.clearTimeout(pollTimer);
      setResult({ ...initial(id), missing: true });
    };
    async function load() {
      try {
        const data = await request<Analysis>(`/api/analyses/${encodeURIComponent(id!)}`, { signal: controller.signal });
        if (!active) return;
        const remaining = Date.parse(data.expires_at) - Date.now();
        if (data.analysis_id !== id || !data.input || !data.stages || !Number.isFinite(remaining))
          throw new ApiError(502, 'INVALID_RESPONSE', '결과를 확인하지 못했어요. 다시 조회해 주세요.');
        if (remaining <= 0) { expire(); return; }
        setResult({ id, data, error: null, missing: false });
        window.clearTimeout(expiryTimer);
        expiryTimer = window.setTimeout(expire, Math.min(remaining, 2_147_483_647));
        if (pending(data)) pollTimer = window.setTimeout(() => void load(), 800);
      } catch (error) {
        if (!active) return;
        if (error instanceof ApiError && error.status === 404) expire();
        else setResult((old) => ({ ...old, error: error instanceof Error ? error.message : '조회하지 못했어요.' }));
      }
    }
    void load();
    return () => {
      active = false; controller.abort();
      window.clearTimeout(pollTimer); window.clearTimeout(expiryTimer);
    };
  }, [id, revision]);

  return { ...(result.id === id ? result : initial(id)), refresh };
}
