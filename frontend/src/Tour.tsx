import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, ScanLine } from 'lucide-react'
import { Graph } from './Graph'
import { api, kinds, type Briefing, type Neighborhood, type Node, type Repository } from './model'
import { LessonSource } from './LessonSource'

const visible = new Set(Object.keys(kinds) as Node['kind'][])

export function Tour({ repo, briefing }: { repo: Repository; briefing?: Briefing }) {
  const entries = repo.nodes.filter(node => node.kind === 'endpoint')
  const starts = entries.length ? entries : (briefing?.highlights ?? []).flatMap(item => {
    const node = repo.nodes.find(candidate => candidate.id === item.source.node || candidate.id === 'file:' + item.source.path)
    return node ? [node] : []
  })
  const options = [...new Map(starts.map(node => [node.id, node])).values()].sort((a, b) => Number(!a.name.startsWith("POST ")) - Number(!b.name.startsWith("POST "))).slice(0, 24)
  const [entry, setEntry] = useState('')
  const root = options.find(node => node.id === entry) ?? options[0]
  const [result, setResult] = useState<{ reach?: Neighborhood; error?: string }>()
  const [step, setStep] = useState(0)
  const [focus, setFocus] = useState(true)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!root) return
    const controller = new AbortController()
    setResult(undefined)
    api<Neighborhood>('/repositories/' + repo.id + '/neighborhood?trace=true&node=' + encodeURIComponent(root.id), undefined, controller.signal)
      .then(reach => { if (!controller.signal.aborted) setResult({ reach }) })
      .catch(error => { if (!controller.signal.aborted) setResult({ error: error.message }) })
    return () => controller.abort()
  }, [repo.id, root?.id, retry])

  const reach = result?.reach?.root === root?.id ? result?.reach : undefined
  const matches = reach?.matches ?? []
  const stops = root ? [root, ...matches.map(match => match.node)] : []
  const current = stops[step] ?? root
  const path = matches.find(match => match.node.id === current?.id)?.path ?? []
  const branch = reach && focus ? { ...reach, matches: matches.filter(match => path.includes(match.path.at(-1) ?? '')) } : reach
  return <main className="reading-view"><div className="reading-content">
    <header className="review-intro"><h1>Architecture tour</h1><p>Follow inferred Python calls from an entry point and read the source at each stop.</p></header>
    {!root ? <p>{briefing ? 'No indexed entry points are available.' : 'Waiting for repository highlights…'}</p> : <>
      <div className="review-form"><label>Entry point<select value={root.id} onChange={event => { setEntry(event.target.value); setStep(0); setResult(undefined) }}>
        {options.map(node => <option value={node.id} key={node.id}>{node.qualified} — {node.path}</option>)}
      </select></label></div>
      <div className="tour-grid">
        <section className="review-impact">
          <div className="review-toolbar"><h2 aria-live="polite">Stop {step + 1} of {stops.length}</h2><button className="button secondary" aria-pressed={focus} onClick={() => setFocus(value => !value)}><ScanLine size={16}/> Focus</button></div>
          {result?.error ? <p role="alert">{result.error} <button className="text-button" onClick={() => setRetry(value => value + 1)}>Retry</button></p>
            : !reach ? <p role="status">Tracing calls…</p>
            : <><div className="review-graph"><Graph key={root.id + ':' + step} data={repo} selection={current.id} onSelect={id => { const next = stops.findIndex(node => node.id === id); if (next >= 0) setStep(next) }} visible={visible} relations zoomTo={0} reach={branch} focus={focus}/></div>
              {matches.length === 0 && <p>No outgoing calls were resolved for this entry.</p>}
              {reach.truncated && <p>The call graph reached its result limit.</p>}
            </>}
          <div className="hero-actions"><button className="button secondary" disabled={step === 0} onClick={() => setStep(step - 1)}><ArrowLeft size={16}/> Previous stop</button><button className="button primary" disabled={step + 1 >= stops.length} onClick={() => setStep(step + 1)}>Next stop <ArrowRight size={16}/></button></div>
        </section>
        <section className="review-impact"><h2>{current.qualified}</h2>{current.summary && <p>{current.summary}</p>}<LessonSource key={current.id} repoId={repo.id} path={current.path} node={current.id} line={current.line ?? 1}/></section>
      </div>
    </>}
  </div></main>
}
