import { ReaderDialog } from './SourceReader'
import { SourceReader } from './SourceReader'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Commit } from './GitHubActivity'
import { ArrowRight, GitCompare, ScanLine } from 'lucide-react'
import { Graph } from './Graph'
import { api, kinds, type Neighborhood, type Node, type Repository, type Source } from './model'

type Side = 'base' | 'head'
type Target = { node: Node; side: Side }
type Change = { added: number; removed: number; preview: { line: number; side: Side; text: string }[]; path: string; status: string; line: number; file: Target; symbols: Target[] }
type Comparison = Record<Side, Repository> & { changes: Change[] }
const includes = new Set(Object.keys(kinds) as Node['kind'][])

export function Review({ repo, rehearse, initial, original, consumed }: {
  repo: Repository; rehearse: (name: string, revision: string, dependents: number) => void
  original?: string; initial?: { commit: Commit; path?: string }; consumed: () => void
}) {
  const sample = repo.id === 'sample'
  const [copy, setCopy] = useState(original !== undefined)
  const [location, setLocation] = useState(original ?? '')
  const [kind, setKind] = useState('github')
  const [ref, setRef] = useState('')
  const [reading, setReading] = useState<{ line: number; path: string; repoId: string }>()
  const [selection] = useState(initial)
  const [base, setBase] = useState(initial?.commit.parent ?? '')
  const [head, setHead] = useState(initial?.commit.sha ?? (repo.repository.ref === 'working tree' ? 'HEAD' : repo.repository.ref))
  const automatic = useRef(Boolean(initial))
  const selectedCommit = !copy && selection && head === selection.commit.sha && base === selection.commit.parent
  const [comparison, setComparison] = useState<Comparison>()
  const [target, setTarget] = useState<Target>()
  const [preview, setPreview] = useState<{ node: Node; line?: number }>()
  const [reach, setReach] = useState<Neighborhood>()
  const [source, setSource] = useState<Source>()
  const [busy, setBusy] = useState(false)
  const [focus, setFocus] = useState(true)
  const [error, setError] = useState('')
  const [detailError, setDetailError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const graph = target && comparison?.[target.side]

  useEffect(() => {
    if (original !== undefined) consumed()
    if (!automatic.current) return
    automatic.current = false
    consumed()
    void run()
  }, [])

  const change = comparison?.changes.find(c => c.path === target?.node.path)
  function switchMode(next: boolean) {
    setCopy(next)
    setComparison(undefined)
    setTarget(undefined)
    setError('')
  }

  async function run(event?: FormEvent) {
    event?.preventDefault()
    setBusy(true); setError(''); setComparison(undefined); setTarget(undefined)
    try {
      const result = await api<Comparison>('/repositories/' + repo.id + '/compare', copy ? { original: { source: kind, location, ref: kind === 'github' ? ref : '' } } : sample ? {} : { base, head })
      setComparison(result)
      const first = (selectedCommit && result.changes.find(change => change.path === selection.path)) ||
        (copy && result.changes.find(c => c.status === 'modified' && c.symbols.length)) || result.changes[0]
      if (first) select(first.symbols[0] ?? first.file, first.symbols.length ? undefined : first.line)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not compare revisions.')
    } finally { setBusy(false) }
  }

  function select(next: Target, start?: number) {
    setTarget(next); setPreview({ node: next.node, line: start }); setReach(undefined); setSource(undefined); setDetailError('')
  }

  useEffect(() => {
    if (!target || !graph) return
    const request = new AbortController()
    const query = '?node=' + encodeURIComponent(target.node.id)
    api<Neighborhood>('/repositories/' + graph.id + '/neighborhood' + query + '&direction=incoming&include_endpoints=true', undefined, request.signal).then(impact => {
      if (!request.signal.aborted) setReach(impact)
    }).catch(failure => { if (!request.signal.aborted) setDetailError(failure.message) })
    return () => request.abort()
  }, [target, graph, attempt])

  useEffect(() => {
    if (!preview || !graph) return
    const request = new AbortController()
    const query = '?node=' + encodeURIComponent(preview.node.id) + (preview.line ? '&start=' + Math.max(1, preview.line - 3) : '')
    setSource(undefined)
    api<Source>('/repositories/' + graph.id + '/source' + query + '&limit=24', undefined, request.signal)
      .then(result => { if (!request.signal.aborted) setSource(result) })
      .catch(failure => { if (!request.signal.aborted) setDetailError(failure.message) })
    return () => request.abort()
  }, [preview, graph, attempt])

  return <main className="reading-view review-view"><div className="reading-content">
    <header className="review-intro"><GitCompare size={25}/><h1>Review changes</h1><p>{copy ? 'Compare indexed files by path against ' + repo.repository.name + '. The projects can have separate Git histories.' : 'Compare two revisions and see which parts of the project might be affected.'}</p></header>
    {!sample && <div className="segmented review-modes">
      <button className={!copy ? 'active' : ''} disabled={busy} aria-pressed={!copy} onClick={() => switchMode(false)}>Two revisions</button>
      <button className={copy ? 'active' : ''} disabled={busy} aria-pressed={copy} onClick={() => switchMode(true)}>Original vs copy</button>
    </div>}
    {selectedCommit && <p className="commit-context"><strong>{selection.commit.title}</strong>Compared with first parent · {base.slice(0, 7)} → {head.slice(0, 7)}</p>}
    <form className="review-form" onSubmit={run}>
      {copy ? <>
        <label>Original source<select value={kind} disabled={busy} onChange={e => { setKind(e.target.value); setLocation('') }}>
          <option value="github">Public GitHub</option><option value="local">Local folder</option>
        </select></label>
        <label className="original-field">{kind === 'github' ? 'Original repository' : 'Original folder'}
          <input disabled={busy} value={location} required maxLength={700} placeholder={kind === 'github' ? 'owner/repo or GitHub URL' : 'Full folder path'} onChange={e => setLocation(e.target.value)}/></label>
        {kind === 'github' && <label>Revision (optional)<input disabled={busy} maxLength={120} value={ref} placeholder="Default branch" onChange={e => setRef(e.target.value)}/></label>}
      </> : sample ? <p>Try a bundled comparison that changes the Waypoint route planner.</p> : <>
        <label>Base revision<input disabled={busy} required maxLength={120} value={base} placeholder="v0.1.0" onChange={event => setBase(event.target.value)}/></label>
        <label>Head revision<input disabled={busy} required maxLength={120} value={head} onChange={event => setHead(event.target.value)}/></label>
      </>}
      <button className="button primary" disabled={busy}><ArrowRight size={16}/>{busy ? 'Comparing…' : copy ? 'Compare projects' : sample ? 'Compare Waypoint sample' : 'Compare revisions'}</button>
    </form>
    {error && <p className="error-text" role="alert">{error}</p>}
    {comparison && <>
      {copy && <p className="origin-summary">Original · {comparison.base.repository.name} ({comparison.base.repository.commit?.slice(0, 7) || comparison.base.repository.ref}) → Copy · {comparison.head.repository.name} ({comparison.head.repository.commit?.slice(0, 7) || comparison.head.repository.ref})</p>}
      <h2>{comparison.changes.length} changed indexed {comparison.changes.length === 1 ? 'file' : 'files'}</h2>
      {copy && <p className="origin-summary">{['added', 'modified', 'removed'].map(status =>
        comparison.changes.filter(c => c.status === status).length + ' ' + status).join(' · ')} · {comparison.head.stats.files - comparison.changes.filter(c => c.status !== 'removed').length} unchanged</p>}
      {reading && <ReaderDialog whole repoId={reading.repoId} initial={reading} close={() => setReading(undefined)}/>}
      {[...new Set([...comparison.base.warnings, ...comparison.head.warnings])].map(warning => <p className="muted" key={warning}>{warning}</p>)}
      {!comparison.changes.length && <p>No indexed source differences were found.</p>}
      {target && graph && <div className="review-grid">
        <aside className="review-changes" aria-label="Changed files and symbols">
          {comparison.changes.map(change => <section key={change.path}>
            <button aria-pressed={target.node.id === change.file.node.id && target.side === change.file.side} onClick={() => select(change.file, change.line)}><strong>{change.path}</strong><small>{change.status}</small></button>
            {change.symbols.map(item => <button className="review-symbol" key={item.node.id} aria-pressed={target.node.id === item.node.id && target.side === item.side} onClick={() => select(item)}>{item.node.qualified} <small>{copy ? item.side === 'base' ? 'original' : 'copy' : item.side}</small></button>)}
          </section>)}
        </aside>
        <section className="review-impact" aria-label="Potential change impact">
          <div className="review-toolbar"><div><h2>{target.node.qualified}</h2><p>{graph.repository.ref} · Static analysis</p></div><button className="button secondary" aria-pressed={focus} onClick={() => setFocus(!focus)}><ScanLine size={16}/> Focus</button></div>
          {change && <div className="change-excerpt">
            <div><strong>File changes</strong> <span>+{change.added} −{change.removed}</span>
              {(['base','head'] as const).map(side => (side === 'base' ? change.status !== 'added' : change.status !== 'removed') &&
                <button key={side} className="text-button" onClick={() => setReading({ repoId: comparison[side].id, path: change.path,
                  line: side === target.side && target.node.line && !['file','config'].includes(target.node.kind) ? target.node.line
                    : change.preview.find(p => p.side === side)?.line ?? 1 })}>
                  {copy ? side === 'base' ? 'Read original' : 'Read copy' : side === 'base' ? 'Before' : 'After'}</button>)}
            </div>
            {change.preview.map((p,i) => <button className={'edit-row ' + p.side} key={i} onClick={() => setReading({ path: change.path, line: p.line, repoId: comparison[p.side].id })}>
              <span>{p.side === 'base' ? '−' : '+'} {p.line}</span><code>{p.text}</code></button>)}
            {change.preview.length < change.added + change.removed && <small>Showing {change.preview.length} of {change.added + change.removed} changed lines.</small>}
          </div>}
          {detailError ? <p role="alert" className="error-text">{detailError} <button className="text-button" onClick={() => { setDetailError(''); setAttempt(value => value + 1) }}>Retry</button></p> : reach ? <>
            <button className="button secondary" onClick={() => rehearse(target.node.qualified, graph.repository.ref, reach.matches.length)}>Rehearse this change</button>
            <p>{reach.matches.length} potential {reach.matches.length === 1 ? 'dependent' : 'dependents'}. Follow the arrows to see what to check.</p>
            <div className="review-graph"><Graph key={graph.id} data={graph} selection={target.node.id} onSelect={id => {
              const node = graph.nodes.find(item => item.id === id)
              if (node?.path && node.kind !== 'directory') setPreview({ node, line: node.line ?? 1 })
            }} visible={includes} relations zoomTo={0} reach={reach} focus={focus}/></div>
            {reach.matches.length > 0 && <div className="review-evidence">{reach.matches.map(match => {
              const evidence = graph.edges.find(edge => edge.id === match.path.at(-1))?.evidence[0]
              return evidence && <button className="source-link" key={match.node.id} onClick={() => {
                const file = graph.nodes.find(node => node.id === 'file:' + evidence.path)
                if (file) setPreview({ node: file, line: evidence.line || 1 })
              }}>{match.node.name} · {evidence.path}:{evidence.line || 1}</button>
            })}</div>}
          </> : <p role="status">Finding potential dependents…</p>}
          {source && <><h3>{source.path || 'Source preview'}</h3>{graph && <SourceReader repoId={graph.id} source={source} highlight={preview?.line ?? preview?.node.line}/>}</>}
        </section>
      </div>}
    </>}
  </div></main>
}
