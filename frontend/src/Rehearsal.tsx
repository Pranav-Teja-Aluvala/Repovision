import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { LessonSource } from './LessonSource'
import type { Evidence, PracticeQuestion } from './model'

export function Rehearsal({ questions, repoId, initialQuestion, close }: {
  questions: PracticeQuestion[]; repoId: string; initialQuestion?: PracticeQuestion; close: () => void
}) {
  const queue = initialQuestion ? [initialQuestion, ...questions] : questions
  const [index, setIndex] = useState(0)
  const [answer, setAnswer] = useState('')
  const [followup, setFollowup] = useState('')
  const [revealed, setRevealed] = useState(false)
  const [evidence, setEvidence] = useState<Evidence>()
  const current = queue[index]
  function advance(next: number) {
    setIndex(next)
    setAnswer('')
    setFollowup('')
    setRevealed(false)
    setEvidence(undefined)
  }
  return <section className="brief-section review-impact rehearsal" aria-labelledby="rehearsal-heading">
    <div className="review-toolbar"><h2 id="rehearsal-heading">Interview rehearsal</h2><button className="button secondary" onClick={close}>Back to practice notes</button></div>
    {current ? <>
      <p role="status">Question {index + 1} of {queue.length}</p>
      <h3>{current.question}</h3>
      <label>Your answer<textarea rows={4} maxLength={4000} value={answer} onChange={event => setAnswer(event.target.value)} placeholder="Answer as you would in an interview."/></label>
      {!revealed ? <div className="hero-actions"><button className="button primary" disabled={!answer.trim()} onClick={() => setRevealed(true)}>Reveal talking points</button><button className="text-button" onClick={() => setRevealed(true)}>Reveal without drafting</button></div> : <>
        <div className="rehearsal-answer" aria-live="polite"><h4>Talking points</h4><p>{current.answer}</p></div>
        <div className="review-evidence">{[...new Map(current.sources.map(item => [item.path + ':' + item.line, item])).values()].map(item =>
          <button className="source-link" key={item.path + ':' + item.line} onClick={() => setEvidence(item)}>{item.path}:{item.line}</button>
        )}</div>
        {evidence && <LessonSource repoId={repoId} path={evidence.path} line={evidence.line}/>}
        {current.followup && <label>{current.followup}<textarea rows={3} maxLength={4000} value={followup} onChange={event => setFollowup(event.target.value)}/></label>}
        <button className="button primary" onClick={() => advance(index + 1)}>{index + 1 === queue.length ? 'Finish rehearsal' : 'Next question'} <ArrowRight size={16}/></button>
      </>}
    </> : <><h3>Rehearsal complete</h3><p>You reached the end of this question set.</p><button className="button primary" onClick={() => advance(0)}>Start again</button></>}
  </section>
}
