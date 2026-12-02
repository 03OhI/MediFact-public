import { useEffect, useRef, useState } from 'react';
import { request } from './api';
import Icon from './Icon';
import { ResultIntroduction } from './ResultCompanion';
import { pending, validSource } from './model';
import type { Accepted, Analysis } from './model';
import s from './App.module.css';

export default function AnalysisView({ data, refresh, interrupted, onExample }: {
  data: Analysis; refresh: () => void; interrupted: boolean; onExample: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [activeClaim, setActiveClaim] = useState<string | null>(null);
  const [retryError, setRetryError] = useState('');
  const [retrying, setRetrying] = useState(false);
  const locked = useRef(false);
  const retryKey = useRef<string | null>(null);
  const alive = useRef(true);
  const retryController = useRef<AbortController | null>(null);
  const source = useRef<HTMLDivElement>(null);
  const highlight = useRef<HTMLElement>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; retryController.current?.abort(); }; }, []);
  const direct = data.input.input_mode === 'claim';
  const busy = pending(data);
  const failed = data.stages.claim_extraction === 'failed';
  const claim = data.claims.find((item) => item.claim_id === activeClaim);
  const points = Array.from(data.input.text);
  const span = claim?.source_span;
  const validSpan = span && Number.isInteger(span[0]) && Number.isInteger(span[1])
    && span[0] >= 0 && span[1] > span[0] && span[1] <= points.length
    && points.slice(span[0], span[1]).join('') === claim.source_sentence;

  function revealSource(claimId: string) {
    setActiveClaim(claimId);
    window.requestAnimationFrame(() => {
      (highlight.current ?? source.current)?.scrollIntoView?.({ block: 'center' });
      source.current?.focus({ preventScroll: true });
    });
  }

  async function retry() {
    if (locked.current) return;
    locked.current = true; setRetrying(true); setRetryError('');
    retryKey.current ??= crypto.randomUUID();
    retryController.current = new AbortController();
    try {
      await request<Accepted>(`/api/analyses/${data.analysis_id}/retries`, { method: 'POST',
        signal: retryController.current.signal,
        body: JSON.stringify({ stage: 'claim_extraction', target_id: data.analysis_id, request_key: retryKey.current }) });
      if (alive.current) { retryKey.current = null; refresh(); }
    } catch (error) {
      if (alive.current) setRetryError(error instanceof Error ? error.message : '다시 시도하지 못했어요.');
    } finally {
      locked.current = false;
      if (alive.current) setRetrying(false);
    }
  }

  return <>
    <div className={s.resultMeta}>
      <span className={s.statusTag}><span className={busy ? s.pulse : s.statusDot} />
        {direct ? '직접 입력한 주장' : interrupted ? '조회 일시 중단' : busy ? '주장 찾는 중' : failed ? '추출을 마치지 못했어요' : data.stages.claim_extraction === 'unavailable' ? '주장 찾기 이용 불가' : '주장 찾기 완료'}</span>
      <span>{new Date(data.expires_at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}까지 조회할 수 있어요</span>
    </div>
    <div className={s.resultGrid}>
      <section className={s.card} aria-labelledby="claims-title">
        <div className={s.cardHeading}><div><p className={s.eyebrow}>살펴볼 내용</p>
          <h2 id="claims-title">{direct ? '입력한 주장' : '기사에서 찾은 주장'}</h2></div><Icon name="search" size={26} /></div>
        {busy && <div className={s.waiting} role="status"><span className={s.spinner} />
          <p>{interrupted ? '분석 상태를 다시 확인해 주세요.' : '기사 속 주장을 찾고 있어요.'}</p>
          <span>이 화면에서 준비된 후보를 보여드릴게요.</span></div>}
        {!busy && failed && <div className={s.message} role="alert"><strong>주장 찾기를 마치지 못했어요.</strong>
          <p>{data.claim_extraction_error?.message ?? '잠시 후 다시 확인해 주세요.'}</p>
          {data.claim_extraction_error?.retryable && <button className={s.secondary} disabled={retrying} onClick={() => void retry()}>{retrying ? '다시 요청하는 중…' : '주장 찾기 다시 시도'}</button>}
          {retryError && <p>{retryError}</p>}</div>}
        {!busy && data.stages.claim_extraction === 'unavailable' && <div className={s.message}>현재 주장 찾기를 이용할 수 없어요. 입력한 내용은 오른쪽에서 확인할 수 있어요.</div>}
        {!busy && data.stages.claim_extraction === 'succeeded' && data.claims.length === 0 && <div className={s.empty}>
          <Icon name="search" size={34} /><h3>검증할 주장 후보를 찾지 못했어요.</h3><p>의학적 주장과 관련된 다른 본문을 입력해 보세요. 이 결과는 기사 내용의 사실 여부를 뜻하지 않아요.</p></div>}
        {data.claims.length > 0 && <>
          {!direct && <p className={s.description}>확인하고 싶은 주장을 선택해 보세요. 후보는 기사 일부이며, 아직 사실 여부를 검증한 결과가 아니에요.</p>}
          <div className={s.claims}>{data.claims.map((item, index) => <article className={`${s.claim} ${selected.includes(item.claim_id) ? s.chosen : ''}`} key={item.claim_id}>
            <div className={s.claimTop}>{!direct ? <label className={s.claimLabel}>
              <input type="checkbox" aria-label={`주장 ${index + 1} 선택`} checked={selected.includes(item.claim_id)} onChange={() => setSelected((old) => old.includes(item.claim_id) ? old.filter((id) => id !== item.claim_id) : old.length < 3 ? [...old, item.claim_id] : old)} />
              <span>주장 {String(index + 1).padStart(2, '0')}</span></label> : <span className={s.eyebrow}>직접 입력</span>}
              {!direct && <span className={s.quietTag}>규칙으로 찾은 후보</span>}</div>
            <p>{item.text}</p>
            {!direct && <button className={s.textButton} onClick={() => revealSource(item.claim_id)}>원문 보기 <Icon name="arrow" size={16} /></button>}
          </article>)}</div>
          {!direct && <p className={s.selection} aria-live="polite">{selected.length}개 선택됨 <span>최대 3개</span></p>}
          <button className={s.primary} disabled>문헌 검증 준비 중 <Icon name="book" /></button>
          <p className={s.smallNote}>관련 문헌과 주장을 대조하는 기능은 준비하고 있어요.</p>
        </>}
      </section>
      <aside className={`${s.card} ${s.sourceCard}`} aria-labelledby="source-title">
        <div className={s.cardHeading}><div><p className={s.eyebrow}>입력한 내용</p><h2 id="source-title">{data.input.title || (direct ? '원문 그대로' : '기사 원문')}</h2></div><Icon name="text" size={23} /></div>
        <p className={s.sourceHint}>{direct ? '직접 입력한 주장에는 기사 속 위치를 표시하지 않아요.' : activeClaim ? '선택한 후보가 나온 부분을 강조했어요.' : '후보의 원문 보기를 누르면 해당 부분을 표시해요.'}</p>
        {activeClaim && !validSpan && <p className={s.fieldError} role="status">원문 위치를 확인할 수 없어요.</p>}
        <div ref={source} className={s.sourceText} data-testid="source-text" tabIndex={0} aria-label="입력 원문">
          {validSpan ? <>{points.slice(0, span[0]).join('')}<mark ref={highlight}>{points.slice(span[0], span[1]).join('')}</mark>{points.slice(span[1]).join('')}</> : data.input.text}
        </div>
        {data.input.source_url && validSource(data.input.source_url) && <a className={s.sourceLink} href={data.input.source_url} target="_blank" rel="noopener noreferrer"><Icon name="link" size={16} />입력한 출처 열기</a>}
      </aside>
    </div>
    <section className={s.stylePanel} aria-labelledby="style-title"><div><p className={s.eyebrow}>또 하나의 관점</p><h2 id="style-title">기사 표현 분석</h2><p>{direct ? '주장 한 문장에는 기사 표현 분석을 적용하지 않아요.' : '표현 방식과 의학적 근거는 서로 다른 관점이에요.'}</p></div>
      <div className={s.styleTypes}>{['광고성', '자극성', '낚시성'].map((label) => <div key={label}><span>{label}</span><strong>{direct ? '적용 안 함' : '준비 중'}</strong></div>)}</div>
    </section>
    <ResultIntroduction onExample={onExample} pending />
  </>;
}
