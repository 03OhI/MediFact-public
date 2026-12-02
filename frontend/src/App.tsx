import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import AnalysisView from './AnalysisView';
import ResultCompanion, { ResultIntroduction } from './ResultCompanion';
import { exampleResult } from './resultDemo';
import { request } from './api';
import Icon from './Icon';
import SpotIllustration, { ReadingIllustration } from './SpotIllustration';
import { count, emptyDraft, normalize, validSource, validate } from './model';
import type { Accepted, Draft, Mode } from './model';
import { useAnalysis } from './useAnalysis';
import s from './App.module.css';

function readId() {
  if (import.meta.env.VITE_PREVIEW_ONLY === 'true') return null;
  const id = new URLSearchParams(window.location.hash.slice(1)).get('analysis');
  return id && id.length <= 64 ? id : id ? '__invalid__' : null;
}

export default function App() {
  const previewOnly = import.meta.env.VITE_PREVIEW_ONLY === 'true';
  const [id, setId] = useState(readId);
  const [example, setExample] = useState(() => window.location.hash === '#example-result');
  const [step, setStep] = useState<'input' | 'review'>('input');
  const [mode, setMode] = useState<Mode>('article');
  const [method, setMethod] = useState<'paste' | 'url'>('paste');
  const [drafts, setDrafts] = useState<Record<Mode, Draft>>({ article: emptyDraft(), claim: emptyDraft() });
  const [url, setUrl] = useState('');
  const [urlError, setUrlError] = useState('');
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const submission = useRef(0);
  const submitController = useRef<AbortController | null>(null);
  const lastRequest = useRef<{ signature: string; key: string } | null>(null);
  const guide = useRef<HTMLDialogElement>(null);
  const guideOpener = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const result = useAnalysis(id);
  const draft = drafts[mode];
  const phase = example ? 'example' : id ? 'analysis' : step;
  const currentStep = phase === 'input' ? 0 : phase === 'review' ? 1 : 2;
  const displayedMode = result.data?.input.input_mode ?? mode;

  useEffect(() => {
    const restore = () => {
      submission.current += 1; submitController.current?.abort(); submitLock.current = false;
      setSubmitting(false); setSubmitError(''); setId(readId()); setStep('input');
      setExample(window.location.hash === '#example-result');
    };
    window.addEventListener('hashchange', restore); window.addEventListener('popstate', restore);
    return () => {
      submission.current += 1; submitController.current?.abort();
      window.removeEventListener('hashchange', restore); window.removeEventListener('popstate', restore);
    };
  }, []);
  useEffect(() => { heading.current?.focus(); }, [phase]);

  function navigate(next: string | null) {
    window.history.pushState({}, '', `${window.location.pathname}${window.location.search}${next ? `#analysis=${encodeURIComponent(next)}` : ''}`);
    setId(next); setExample(false);
  }
  function openExample() {
    if (submitLock.current) return;
    window.history.pushState({}, '', `${window.location.pathname}${window.location.search}#example-result`);
    setId(null); setExample(true);
  }
  function newInput() { if (submitLock.current) return; navigate(null); setStep('input'); setSubmitError(''); setErrors({}); }
  function openGuide(opener: HTMLButtonElement) { guideOpener.current = opener; guide.current?.showModal(); }
  function chooseInput(nextMode: Mode, nextMethod: 'paste' | 'url' = 'paste') {
    if (submitLock.current) return;
    setMode(nextMode); setMethod(nextMethod); setErrors({}); setSubmitError('');
    window.requestAnimationFrame(() => document.getElementById(nextMethod === 'url' ? 'article-url' : 'field-text')?.focus());
  }
  function startInput() {
    if (submitLock.current) return;
    newInput(); setMethod('paste');
    window.requestAnimationFrame(() => document.getElementById('field-text')?.focus());
  }
  function update(field: keyof Draft, value: string) {
    setDrafts((old) => ({ ...old, [mode]: { ...old[mode], [field]: value } }));
    setErrors((old) => ({ ...old, [field]: undefined })); setSubmitError('');
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitLock.current) return;
    const found = validate(draft, mode); setErrors(found);
    const first = (['title', 'text', 'sourceUrl'] as const).find((field) => found[field]);
    if (first) { document.getElementById(`field-${first}`)?.focus(); return; }
    if (step === 'input') { setStep('review'); return; }
    if (previewOnly) return;
    const body = { input_mode: mode, source_type: 'paste', title: mode === 'article' && draft.title.trim() ? normalize(draft.title) : null,
      text: normalize(draft.text), source_url: draft.sourceUrl || null };
    const signature = JSON.stringify(body);
    if (lastRequest.current?.signature !== signature) lastRequest.current = { signature, key: crypto.randomUUID() };
    submitLock.current = true; setSubmitting(true); setSubmitError('');
    const generation = ++submission.current;
    submitController.current = new AbortController();
    try {
      const accepted = await request<Accepted>('/api/analyses', { method: 'POST', signal: submitController.current.signal,
        body: JSON.stringify({ ...body, request_key: lastRequest.current.key }) });
      if (generation !== submission.current) return;
      if (!accepted.analysis_id) throw new Error('접수 결과를 확인하지 못했어요. 다시 시도해 주세요.');
      lastRequest.current = null;
      navigate(accepted.analysis_id);
    } catch (error) { if (generation === submission.current) setSubmitError(error instanceof Error ? error.message : '요청하지 못했어요.'); }
    finally { if (generation === submission.current) { submitLock.current = false; setSubmitting(false); } }
  }

  return <div className={s.app}>
    <a className={s.skip} href="#main" onClick={(event) => { event.preventDefault(); document.getElementById('main')?.focus(); }}>본문으로 건너뛰기</a>
    {previewOnly && <div className={s.previewBanner}><strong>화면 미리보기</strong><span>입력한 내용은 전송되지 않으며, 분석 기능은 연결되어 있지 않아요.</span></div>}
    <header className={s.header}><div className={s.headerInner}>
      <button className={s.brand} aria-label="MediFact 홈" onClick={newInput} disabled={submitting}><span className={s.brandMark}><Icon name="search" size={23} /></span>Medi<span>Fact</span></button>
      <button className={s.guideButton} onClick={(event) => openGuide(event.currentTarget)}><Icon name="info" size={19} />입력·데이터 처리 안내</button>
    </div></header>
    <main id="main" className={s.main} tabIndex={-1}>
      {example && <button className={s.resultBack} onClick={newInput}><Icon name="back" size={18} />입력 화면으로 돌아가기</button>}
      <section className={`${s.hero} ${example ? s.exampleHero : ''}`}>
        <div><p className={s.kicker}><span />{example ? '결과 화면 예시' : '건강뉴스, 근거를 향한 첫걸음'}</p>
          <h1 ref={heading} tabIndex={-1}>{example ? <>어려운 근거도,<br />이제 쉽게 읽어요.</> : phase === 'input' ? <>건강뉴스,<br />한 번 더 살펴보세요.</> : phase === 'review' ? '이 내용으로 시작할까요?' : '주장을 차근차근 살펴보세요.'}</h1>
          <p className={s.heroText}>{example ? '쉽게 읽고, 가족과 나누고, 궁금한 점을 물어보세요.' : phase === 'input' ? '기사 속 주장을 찾고, 표현과 의학적 근거를 나누어 읽어보세요.' : phase === 'review' ? '입력한 내용을 확인하고 필요한 부분을 수정해 주세요.' : '찾은 후보를 원문과 함께 읽어보세요. 사실 여부를 판정한 결과는 아니에요.'}</p></div>
        {id ? <button className={s.secondary} onClick={newInput}>새 입력 <Icon name="arrow" size={17} /></button> : <div className={s.heroArt}><ReadingIllustration /></div>}
      </section>
      {phase === 'input' && <nav className={s.shortcuts} aria-label="빠른 입력 메뉴">
        <button aria-label="기사 본문 입력" disabled={submitting} onClick={() => chooseInput('article')}><SpotIllustration kind="article" /><span>기사 본문</span></button>
        <button aria-label="주장 한 문장 입력" disabled={submitting} onClick={() => chooseInput('claim')}><SpotIllustration kind="claim" /><span>주장 한 문장</span></button>
        <button aria-label="기사 URL 입력" disabled={submitting} onClick={() => chooseInput('article', 'url')}><SpotIllustration kind="link" /><span>기사 URL</span></button>
        <button aria-label="이용 안내 보기" onClick={(event) => openGuide(event.currentTarget)}><SpotIllustration kind="guide" /><span>이용 안내</span></button>
      </nav>}
      {!example && <ol className={s.steps} aria-label="진행 단계">{['내용 입력', '내용 확인', displayedMode === 'claim' ? '주장 확인' : '주장 살펴보기'].map((label, index) => <li key={label} aria-current={index === currentStep ? 'step' : undefined} className={index <= currentStep ? s.activeStep : ''}><span>{index < currentStep ? <Icon name="check" size={16} /> : `0${index + 1}`}</span>{label}{index < 2 && <i />}</li>)}</ol>}

      {example ? <ResultCompanion result={exampleResult} /> : id ? <>
        {result.missing ? <section className={`${s.card} ${s.unavailable}`}><Icon name="search" size={38} /><h2>이 결과를 불러올 수 없어요</h2><p>보관 시간이 지났거나 현재 세션에서 조회할 수 없는 결과예요.</p><button className={s.primary} onClick={newInput}>새로 입력하기 <Icon name="arrow" /></button></section>
          : <>{result.error && <div className={s.errorBanner} role="alert"><p>{result.error}</p><button className={s.textButton} onClick={result.refresh}>다시 조회하기 <Icon name="arrow" size={16} /></button></div>}
            {result.data ? <AnalysisView key={id} data={result.data} refresh={result.refresh} interrupted={!!result.error} onExample={openExample} />
              : !result.error && <section className={`${s.card} ${s.waiting}`} role="status"><span className={s.spinner} /><p>결과를 불러오고 있어요.</p></section>}</>}
      </> : <div className={s.inputGrid}>
        <section className={s.card} aria-labelledby="input-title">
          <div className={s.cardHeading}><div><p className={s.eyebrow}>{step === 'input' ? '직접 읽은 내용을 담아주세요' : mode === 'article' ? '기사 본문 · 직접 입력' : '주장 한 문장 · 직접 입력'}</p><h2 id="input-title">{step === 'input' ? '어떤 내용을 살펴볼까요?' : '분석할 내용 확인'}</h2></div><Icon name="text" size={26} /></div>
          {step === 'input' && <div className={s.tabs} aria-label="입력 방법"><button aria-pressed={method === 'paste'} onClick={() => setMethod('paste')}><Icon name="text" size={17} />본문 붙여넣기</button><button aria-pressed={method === 'url'} onClick={() => setMethod('url')}><Icon name="link" size={17} />기사 URL</button></div>}
          {method === 'url' && step === 'input' ? <div className={s.urlPanel}>
            <label htmlFor="article-url">기사 주소</label><input id="article-url" type="url" placeholder="https://" value={url} onChange={(event) => { setUrl(event.target.value); setUrlError(''); }} aria-describedby="url-help" />
            <div className={s.notice} id="url-help"><Icon name="info" /><div><strong>기사 가져오기는 준비 중이에요.</strong><p>공개된 기사 주소를 출처로 남기고, 본문을 직접 붙여넣어 주세요. 내부망·로컬 주소는 지원하지 않아요.</p></div></div>
            {urlError && <p className={s.fieldError} role="alert">{urlError}</p>}
            <button className={s.primary} onClick={() => { if (url && !validSource(url)) { setUrlError('올바른 http 또는 https 기사 주소를 입력해 주세요.'); return; } setDrafts((old) => ({ ...old, article: { ...old.article, sourceUrl: url } })); setMode('article'); setMethod('paste'); }}>본문 직접 입력하기 <Icon name="arrow" /></button>
          </div> : <form onSubmit={(event) => void submit(event)} noValidate>
            <fieldset disabled={submitting} className={s.fields}>
              {step === 'input' && <fieldset className={s.modes}><legend>분석 대상</legend>{(['article', 'claim'] as const).map((value) => <label key={value}><input type="radio" name="mode" checked={mode === value} onChange={() => { setMode(value); setErrors({}); setSubmitError(''); }} />{value === 'article' ? '기사 본문' : '주장 한 문장'}</label>)}</fieldset>}
              <div className={s.field}><div className={s.labelRow}><label htmlFor="field-text">{mode === 'article' ? '기사 본문' : '확인할 주장'}</label><span className={count(draft.text) > (mode === 'article' ? 20_000 : 500) ? s.overLimit : ''}>{count(draft.text).toLocaleString('ko-KR')} / {mode === 'article' ? '20,000' : '500'}자</span></div>
                <textarea id="field-text" rows={mode === 'article' ? 7 : 4} value={draft.text} onChange={(event) => update('text', event.target.value)} placeholder={mode === 'article' ? '확인하고 싶은 기사 본문을 여기에 붙여넣어 주세요.' : '문헌으로 확인하고 싶은 주장을 한 문장으로 입력해 주세요.'} aria-invalid={!!errors.text} aria-describedby={errors.text ? 'error-text' : 'text-help'} />
                {errors.text ? <p className={s.fieldError} id="error-text" role="alert">{errors.text}</p> : <p className={s.fieldHint} id="text-help">{mode === 'article' ? '한국어 기사에서 검증할 만한 주장을 최대 3개 찾아요.' : '주장 입력에는 기사 표현 분석을 적용하지 않아요.'}</p>}</div>
              <div className={s.optionalFields}>{mode === 'article' && <div className={s.field}><label htmlFor="field-title">기사 제목 <span>선택</span></label><input id="field-title" value={draft.title} onChange={(event) => update('title', event.target.value)} placeholder="제목이 있다면 입력해 주세요" aria-invalid={!!errors.title} aria-describedby={errors.title ? 'error-title' : undefined} />{errors.title && <p className={s.fieldError} id="error-title" role="alert">{errors.title}</p>}</div>}
                <div className={s.field}><label htmlFor="field-sourceUrl">출처 URL <span>선택</span></label><input id="field-sourceUrl" type="url" value={draft.sourceUrl} onChange={(event) => update('sourceUrl', event.target.value)} placeholder="https://" aria-invalid={!!errors.sourceUrl} aria-describedby={errors.sourceUrl ? 'error-sourceUrl' : 'source-help'} />{errors.sourceUrl ? <p className={s.fieldError} id="error-sourceUrl" role="alert">{errors.sourceUrl}</p> : <p className={s.fieldHint} id="source-help">공개된 기사 주소만 지원해요. 내부망·로컬 주소는 제외해 주세요.</p>}</div></div>
            </fieldset>
            {submitError && <p className={s.errorBanner} role="alert">{submitError}</p>}
            <div className={s.formFooter}>{step === 'review' ? <button type="button" className={s.textButton} disabled={submitting} onClick={() => setStep('input')}><Icon name="back" size={17} />입력으로 돌아가기</button> : <span><Icon name="info" size={15} />다음 화면에서 내용을 확인해요</span>}
              <button type="submit" className={s.primary} disabled={submitting || (previewOnly && step === 'review')}>{submitting ? '입력을 보내는 중…' : step === 'input' ? '입력 내용 확인' : previewOnly ? '미리보기에서는 분석할 수 없어요' : mode === 'article' ? '주장 후보 찾기' : '주장 확인하기'}{submitting ? <span className={s.spinnerSmall} /> : <Icon name="arrow" size={18} />}</button></div>
          </form>}
        </section>
        <aside className={s.readingGuide} aria-labelledby="reading-title"><p className={s.eyebrow}>MediFact와 함께 읽기</p><h2 id="reading-title">표현과 근거는<br /> 따로 살펴봐요.</h2>
          <div className={s.guideItem}><span><SpotIllustration kind="article" /></span><div><h3>어떻게 쓰인 기사인가요?</h3><p>광고성·자극성·낚시성 등 기사의 표현 방식을 살펴보는 관점이에요.</p><small>기사 표현 분석 · 준비 중</small></div></div>
          <div className={s.guideItem}><span><SpotIllustration kind="guide" /></span><div><h3>연구가 뒷받침하나요?</h3><p>기사 속 주장과 의학 문헌의 조건·결론을 비교하는 관점이에요.</p><small>문헌 검증 · 준비 중</small></div></div>
          <div className={s.availableNote}><span className={s.statusDot} /><p><strong>지금은 주장 찾기부터</strong><br />본문에서 후보를 찾고 원문과 함께 읽어볼 수 있어요.</p></div>
        </aside>
      </div>}
      {phase === 'input' && <ResultIntroduction onExample={openExample} />}
      <footer className={s.footer}><span>MediFact</span><p>표현을 살피고, 근거를 확인하는 건강뉴스 읽기.</p><a href="https://github.com/03OhI/MediFact-public">소스 코드 · AGPL v3</a></footer>
    </main>
    <nav className={s.mobileNav} aria-label="모바일 메뉴">
      <button onClick={newInput} disabled={submitting} aria-current={phase === 'input' ? 'page' : undefined}><Icon name="home" size={24} /><span>홈</span></button>
      <button className={s.newAnalysis} onClick={startInput} disabled={submitting}><span className={s.plusCircle}><Icon name="plus" size={28} /></span><span>새 분석</span></button>
      <button onClick={(event) => openGuide(event.currentTarget)}><Icon name="book" size={24} /><span>이용 안내</span></button>
    </nav>
    <dialog ref={guide} className={s.dialog} aria-labelledby="guide-title" onClose={() => guideOpener.current?.focus()} onClick={(event) => { if (event.target === event.currentTarget) guide.current?.close(); }}><div>
      <div className={s.cardHeading}><h2 id="guide-title">입력·데이터 처리 안내</h2><button className={s.iconButton} aria-label="안내 닫기" onClick={() => guide.current?.close()}><Icon name="close" /></button></div>
      <h3>입력은 언제 전송되나요?</h3><p>{previewOnly ? '이 페이지는 화면만 살펴보는 미리보기예요. 입력한 내용을 서버로 전송하지 않아요.' : '내용 확인 다음의 시작 버튼을 눌렀을 때 서버로 전송해요. 작성 중인 본문은 브라우저 저장소에 남기지 않아요.'}</p>
      <h3>{previewOnly ? '입력한 내용은 남나요?' : '결과는 얼마나 보관되나요?'}</h3><p>{previewOnly ? '입력한 내용은 현재 화면의 메모리에만 있어요. 브라우저 저장소에 기록하지 않고, 새로고침하면 사라져요.' : '서버에서 입력과 결과를 최대 1시간 임시 보관해요. 같은 브라우저 세션에서는 새로고침 후에도 유효한 결과를 볼 수 있어요. 다시 조회해도 보관 시간이 늘어나지는 않아요.'}</p>
      <h3>지금 확인할 수 있는 범위</h3><p>{previewOnly ? '입력 화면, 내용 확인, 결과 화면 예시와 이용 안내를 둘러볼 수 있어요. 이 공개 미리보기에는 주장 추출·문체 분석·문헌 검증을 연결하지 않았어요.' : '현재는 규칙으로 주장 후보를 찾아요. 후보는 의학적 사실 판정이 아니며, 외부 AI 서비스나 문헌 판독기로 입력을 보내지 않아요. 문체 분석과 문헌 검증은 준비 중이에요.'}</p>
      <h3>결과 화면 예시는 무엇인가요?</h3><p>가상 자료로 쉽게 읽기, 요약 카드 저장·복사, 준비된 질문 답변을 체험하는 화면이에요. 실제 입력의 결과가 아니며 질문은 전송하거나 저장하지 않아요. 새로고침하거나 화면을 나가면 질문 내역이 사라져요.</p>
      <button className={s.primary} onClick={() => guide.current?.close()}>확인했어요 <Icon name="check" /></button>
    </div></dialog>
  </div>;
}
