import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import Icon from './Icon';
import SpotIllustration, { ShareIllustration } from './SpotIllustration';
import { answerQuestion, shareSections, shareText } from './resultTools';
import type { ResultAnswer, ResultReadout } from './resultTools';
import { createShareCard, downloadCard } from './shareCard';
import s from './ResultCompanion.module.css';

export function ResultIntroduction({ onExample, pending = false }: { onExample: () => void; pending?: boolean }) {
  return <section className={s.introduction} aria-labelledby="companion-intro">
    <div><p className={s.eyebrow}>읽고, 나누고, 물어보세요</p><h2 id="companion-intro">결과를 조금 더 가깝게.</h2>
      <p>{pending ? '이 입력의 문헌 검증 결과는 아직 없어요. 세 기능은 가상 자료로 먼저 살펴볼 수 있어요.' : '쉽게 이해하고 가족에게 전하는 결과 화면을 미리 만나보세요.'}</p></div>
    <div className={s.features}>
      <div><SpotIllustration kind="article" /><strong>쉽게 읽기</strong><p>쉬운 말로 핵심과 한계 확인</p></div>
      <div><SpotIllustration kind="share" /><strong>가족 공유 카드</strong><p>출처까지 담아 저장·복사</p></div>
      <div><SpotIllustration kind="claim" /><strong>결과에 질문하기</strong><p>궁금한 점을 근거와 함께</p></div>
    </div>
    <button className={s.darkButton} onClick={onExample}>결과 화면 예시 보기 <Icon name="arrow" size={18} /></button>
    <small>가상 자료로 만든 화면 예시 · 실제 결과와 AI 답변은 연결 준비 중</small>
  </section>;
}

const suggestions = ['무슨 뜻이에요?', '누구에게 해당하나요?', '어떤 근거인가요?'];

export default function ResultCompanion({ result }: { result: ResultReadout }) {
  const [detailed, setDetailed] = useState(false);
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<{ id: number; question: string; answer: ResultAnswer }[]>([]);
  const [status, setStatus] = useState('');
  const [copyFallback, setCopyFallback] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const sequence = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const questionField = useRef<HTMLTextAreaElement>(null);
  const questionLength = Array.from(question).length;

  function ask(value: string) {
    const trimmed = value.trim();
    if (!trimmed || Array.from(value).length > 500) { questionField.current?.focus(); return; }
    const message = { id: ++sequence.current, question: trimmed, answer: answerQuestion(result, trimmed) };
    setMessages((previous) => [...previous.slice(-9), message]); setQuestion('');
  }
  function submit(event: FormEvent) { event.preventDefault(); ask(question); }
  function moveTo(id: string) {
    const target = document.getElementById(id);
    target?.scrollIntoView({ block: 'center', behavior: 'instant' }); target?.focus({ preventScroll: true });
  }
  function showEvidence(id: string) {
    const evidence = document.getElementById(`evidence-${id}`);
    evidence?.scrollIntoView({ block: 'center', behavior: 'instant' }); evidence?.focus({ preventScroll: true });
  }
  async function saveImage() {
    if (saveLock.current) return;
    saveLock.current = true; setSaving(true); setStatus('');
    try { downloadCard(await createShareCard(result)); setStatus('이미지 저장을 요청했어요. 브라우저의 다운로드 목록을 확인해 주세요.'); }
    catch (error) { setStatus(error instanceof Error ? error.message : '이미지를 저장하지 못했어요. 요약 복사를 이용해 주세요.'); }
    finally { saveLock.current = false; setSaving(false); }
  }
  async function copy() {
    setStatus(''); setCopyFallback(false);
    try { await navigator.clipboard.writeText(shareText(result)); setStatus('요약을 복사했어요. 원하는 곳에 붙여넣어 주세요.'); }
    catch { setCopyFallback(true); setStatus('자동 복사를 사용할 수 없어요. 아래 내용을 선택해 복사해 주세요.'); }
  }

  return <div className={s.companion}>
    {result.example && <div className={s.exampleNotice}><Icon name="info" size={20} /><p><strong>가상 자료로 구성한 화면 예시</strong><span>입력한 기사에 대한 분석이 아니에요. 실제 논문과 의학적 판정은 포함하지 않았어요.</span></p></div>}
    <nav className={s.resultMenu} aria-label="결과 활용 메뉴">
      <button aria-label="쉽게 읽기 영역으로 이동" onClick={() => { setDetailed(false); moveTo('readout-title'); }}><SpotIllustration kind="article" /><span>쉽게 읽기</span></button>
      <button aria-label="가족에게 공유 영역으로 이동" onClick={() => moveTo('family-title')}><SpotIllustration kind="share" /><span>가족에게 공유</span></button>
      <button aria-label="결과에 질문 영역으로 이동" onClick={() => moveTo('result-question')}><SpotIllustration kind="claim" /><span>결과에 질문</span></button>
    </nav>
    <div className={s.layout}>
      <section className={s.reading} aria-labelledby="readout-title">
        <div className={s.readingHeader}><h2 id="readout-title" tabIndex={-1}>결과 읽어보기</h2>
          <div className={s.toggle} aria-label="결과 읽기 방식"><button aria-pressed={!detailed} onClick={() => setDetailed(false)}>쉽게 읽기</button><button aria-pressed={detailed} onClick={() => setDetailed(true)}>자세히 보기</button></div></div>
        <div className={s.claim}><div><span>살펴본 주장</span><strong>{result.verdict}</strong></div><p>{result.claim}</p></div>
        <section className={s.answerBlock}><span className={`${s.answerIcon} ${s.green}`}><Icon name="check" size={19} /></span><div><h3>확인한 내용</h3><p>{result.confirmed}</p>{detailed && <p className={s.detail}>{result.explanation}</p>}</div></section>
        <section className={s.answerBlock}><span className={`${s.answerIcon} ${s.yellow}`}><Icon name="info" size={19} /></span><div><h3>아직 모르는 점</h3><p>{result.unknown}</p>{detailed && <p className={s.detail}>{result.audience}</p>}</div></section>
        <section className={s.sources} aria-labelledby="evidence-title"><h3 id="evidence-title">출처도 함께 살펴봐요</h3>
          {result.evidence.map((evidence, index) => <article key={evidence.id} id={`evidence-${evidence.id}`} tabIndex={-1}>
            <div className={s.sourceTitle}><SpotIllustration kind="guide" /><h4>{evidence.title}</h4><span>{String(index + 1).padStart(2, '0')}</span></div>
            {detailed ? <><blockquote>{evidence.excerpt}</blockquote><p>{evidence.explanation}</p></> : <p>실제 논문이 아닌, 연구 조건을 설명하기 위한 가상 메모예요.</p>}
          </article>)}
          <small>{result.example ? '예시 기준일' : '확인 날짜'} · {result.checkedAt}</small>
        </section>
      </section>
      <aside className={s.sharePrompt} aria-labelledby="family-title"><p className={s.shareTag}>함께 읽는 건강뉴스</p><div className={s.familyArt}><ShareIllustration /></div>
        <h2 id="family-title" tabIndex={-1}>좋은 정보는<br />가족과 함께.</h2><p>핵심부터 아직 모르는 점까지.<br />출처를 담은 한 장으로 전해보세요.</p>
        <button ref={opener} className={s.darkButton} onClick={() => { setStatus(''); setCopyFallback(false); dialog.current?.showModal(); }}>가족 공유 카드 만들기 <Icon name="arrow" size={17} /></button>
        <small>저장·복사 전에 내용을 확인할 수 있어요.</small>
      </aside>
    </div>
    <section className={s.questions} aria-labelledby="question-title">
      <div className={s.questionHeading}><SpotIllustration kind="claim" /><h2 id="question-title">이 결과에<br />물어보세요.</h2><p>작은 궁금증도 괜찮아요.<br />근거를 함께 살펴봐요.</p></div>
      <div className={s.questionBody}>
      <p className={s.questionHelp} id="question-help">이 예시에서는 추천 질문에 준비된 답변을 보여줘요. 실제 AI 답변은 연결 준비 중이며, 입력한 질문은 전송하거나 저장하지 않아요.</p>
      <div className={s.suggestions}>{suggestions.map((item) => <button key={item} onClick={() => ask(item)}>{item} <Icon name="plus" size={15} /></button>)}</div>
      <div className={s.conversation} role="log" aria-label="결과 질문과 답변" aria-live="polite" aria-relevant="additions">
        {messages.map((message) => <article key={message.id}><p className={s.userQuestion}><span>내 질문</span>{message.question}</p><div className={s.reply}><strong>예시 답변</strong><p>{message.answer.text}</p>
          {message.answer.evidenceIds.map((id) => <button className={s.citation} key={id} onClick={() => showEvidence(id)}><Icon name="book" size={15} />근거 보기 · {result.evidence.findIndex((item) => item.id === id) + 1}<Icon name="arrow" size={14} /></button>)}</div></article>)}
      </div>
      <form onSubmit={submit} className={s.questionForm}><label htmlFor="result-question">결과에 대해 질문하기</label><textarea ref={questionField} id="result-question" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="예: 누구에게 해당하는 연구인가요?" rows={2} aria-describedby="question-help question-count" aria-invalid={questionLength > 500} />
        <div><span id="question-count">{questionLength} / 500자{questionLength > 500 ? ' · 질문을 줄여 주세요.' : ''}</span><button className={s.darkButton} disabled={!question.trim() || questionLength > 500}>질문하기 <Icon name="arrow" size={17} /></button></div>
      </form>
      </div>
    </section>
    <dialog ref={dialog} className={s.dialog} aria-labelledby="share-title" onClose={() => opener.current?.focus()} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}><div>
      <div className={s.dialogHeading}><h2 id="share-title">가족에게 전할 요약 카드</h2><button aria-label="공유 카드 닫기" onClick={() => dialog.current?.close()}><Icon name="close" /></button></div>
      <p className={s.dialogHelp}>내용을 확인한 뒤 이미지로 저장하거나 복사해 주세요.</p>
      <div className={s.shareCard} data-testid="share-card"><strong className={s.cardBrand}>MediFact</strong>{result.example && <p className={s.exampleLabel}>화면 예시 · 가상 자료 · 실제 분석 결과 아님</p>}
        <dl>{shareSections(result).map((section) => <div key={section.title}><dt>{section.title}</dt><dd>{section.text}</dd></div>)}</dl>
      </div>
      <div className={s.shareActions}><button className={s.darkButton} disabled={saving} onClick={() => void saveImage()}>{saving ? '이미지 만드는 중…' : '이미지 저장'}</button><button className={s.outlineButton} onClick={() => void copy()}>요약 복사</button></div>
      <p className={s.shareStatus} role="status">{status}</p>
      {copyFallback && <label className={s.copyFallback}>복사할 요약<textarea readOnly rows={7} value={shareText(result)} onFocus={(event) => event.target.select()} /></label>}
      <small>이 화면에서는 메시지를 전송하거나 공개 링크를 만들지 않아요.</small>
    </div></dialog>
  </div>;
}
