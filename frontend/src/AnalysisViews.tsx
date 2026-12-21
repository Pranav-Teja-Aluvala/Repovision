import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, ArrowUpRight, CircleAlert, Flame, LoaderCircle, Terminal } from 'lucide-react'
import { api, locationOf, type Answer, type Evidence, type Model, type Repository } from './model'

export function Thermal({ data, select }: { data: Repository; select: (id: string) => void }) {
  const [sort, setSort] = useState<'complexity' | 'coupling'>('complexity')
  const counts = new Map<string, number>()
  for (const edge of data.edges) {
    if (edge.kind === 'contains') continue
    counts.set(edge.source, (counts.get(edge.source) ?? 0) + 1)
    counts.set(edge.target, (counts.get(edge.target) ?? 0) + 1)
  }
  const functions = data.nodes.filter(node => node.complexity !== undefined).map(node => ({
    node, complexity: node.complexity ?? 1, coupling: counts.get(node.id) ?? 0,
  })).sort((a, b) => b[sort] - a[sort] || a.node.qualified.localeCompare(b.node.qualified))
  const max = Math.max(1, functions[0]?.[sort] ?? 0)
  return <div className="thermal">
    <div className="thermal-top"><Flame size={19} /><div><h2>Function heatmap</h2><p>{sort === 'complexity' ? 'Estimated decision points plus one.' : 'Indexed incoming and outgoing relationships.'}</p></div>
      <select aria-label="Heatmap metric" value={sort} onChange={event => setSort(event.target.value === 'coupling' ? 'coupling' : 'complexity')}><option value="complexity">Complexity</option><option value="coupling">Coupling</option></select>
    </div>
    {!functions.length && <p className="muted">No indexed Python functions.</p>}
    <div className="heat-grid">{functions.slice(0, 260).map(({ node, [sort]: value }) => {
      const level = Math.round(184 + value / max * 180)
      return <button key={node.id} style={{ borderColor: 'hsl(' + level + ' 65% 59% / .5)', background: `light-dark(hsl(${level} 83% 95%), hsl(${level} 46% 16%))` }} title={locationOf(node)} onClick={() => select(node.id)}>
        <strong style={{ color: `light-dark(hsl(${level} 75% 25%), hsl(${level} 92% 80%))` }}>{value}</strong><span>{node.qualified}</span><small>{node.path}</small>
      </button>
    })}</div>
    {functions.length > 260 && <p className="muted">Showing the 260 highest-scoring functions.</p>}
  </div>
}

export function Investigation({ repo, selected, citation }: { repo: Repository; selected: string; citation: (value: Evidence) => void }) {
  const [model, setModel] = useState<Model>()
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [answer, setAnswer] = useState<Answer>()
  const [error, setError] = useState('')
  const [statusError, setStatusError] = useState('')
  const [statusAttempt, setStatusAttempt] = useState(0)

  useEffect(() => {
    const request = new AbortController()
    setModel(undefined)
    setStatusError('')
    api<Model>('/model', undefined, request.signal)
      .then(value => { if (!request.signal.aborted) setModel(value) })
      .catch(error => { if (!request.signal.aborted) setStatusError(error.message) })
    return () => request.abort()
  }, [statusAttempt])

  function check() {
    setStatusAttempt(value => value + 1)
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setAnswer(undefined)
    setBusy(true)
    try {
      setAnswer(await api<Answer>('/repositories/' + repo.id + '/investigate', { question, node: selected || null }))
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Investigation failed.')
      check()
    } finally { setBusy(false) }
  }
  return <section className="investigation" aria-label="Investigation console">
    <div className="investigation-head"><Terminal size={16} /><strong>Investigation console</strong><span>{model?.ready ? model.model + ' · Local' : 'Local AI'}</span></div>
    <div className="investigation-body" aria-live="polite">
      {!model && !statusError && <p className="muted" role="status">Checking Ollama…</p>}
      {statusError && <div className="model-setup"><CircleAlert size={17}/><div>
        <p role="alert">{statusError}</p><button className="text-button" onClick={check}>Check again</button>
      </div></div>}
      {model && !model.ready && <div className="model-setup">
        <CircleAlert size={17} /><div><strong>{model.running ? 'Install the configured model' : 'Start Ollama to investigate'}</strong><p>Run <code>ollama pull {model.model}</code> after installing and starting Ollama.</p><button className="text-button" onClick={check}>Check again</button></div>
      </div>}
      {model?.ready && !answer && !busy && !error && <p className="muted">Ask about an indexed symbol, a dependency path, or the potential impact of a change.</p>}
      {busy && <p className="muted inline"><LoaderCircle className="spin" size={15} /> Investigating repository evidence…</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
      {answer && <>
        {answer.events.length > 0 && <div className="tool-events">{answer.events.map((event, i) => <span key={i}><Terminal size={12} />{event.tool} · {event.count}</span>)}</div>}
        <p className="answer-text">{answer.answer}</p>
        <div className="citations">{Object.entries(answer.citations).map(([name, value]) => <button key={name} onClick={() => citation(value)}><ArrowUpRight size={12} /> {name} · {value.path}:{value.line}</button>)}</div>
      </>}
    </div>
    <form className="investigation-form" onSubmit={submit}><input aria-label="Question about this repository" placeholder="Ask about this repository…" value={question} maxLength={1400} disabled={busy || !model?.ready} onChange={event => setQuestion(event.target.value)} /><button className="button primary" disabled={busy || !model?.ready || question.trim().length < 2} aria-label="Run investigation"><ArrowRight size={17} /></button></form>
  </section>
}
