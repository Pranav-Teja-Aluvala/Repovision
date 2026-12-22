import { ReaderDialog } from './SourceReader'
import { SourceReader } from './SourceReader'
import { useState } from 'react'
import { ArrowDownRight, ArrowUpLeft, Box, ChevronLeft, ChevronRight, Code2, FileCode2, GitFork, Network, Route, X } from 'lucide-react'
import { NodeIcon } from './Explorer'
import { GitHubActivity, type ReviewCommit } from './GitHubActivity'
import { kinds, locationOf, type Detail, type Edge, type Neighborhood, type Node, type Repository, type Source } from './model'

type Props = {
  data: Repository; node: Node; detail?: Detail; source?: Source; highlightLine?: number; reach?: Neighborhood; reachLabel: string
  detailError: string; sourceError: string; canReadSource: boolean; retry: () => void
  tab: 'details' | 'source' | 'history'; setTab: (tab: Props['tab']) => void; showSource: (start?: number) => void; openSourceLine: (line: number) => void
  review: ReviewCommit
  select: (id: string, zoom?: boolean) => void; close: () => void; impact: () => void; trace: () => void
}

export function Inspector({
  data, node, detail, detailError, source, sourceError, canReadSource, highlightLine, reach, reachLabel,
  tab, setTab, showSource, openSourceLine, retry, select, close, impact, trace, review,
}: Props) {
  const [reading, setReading] = useState(false)
  const [expand, setExpand] = useState(false)
  const [wrap, setWrap] = useState(true)
  const location = highlightLine ? node.path + ':' + highlightLine : locationOf(node)
  const nodes = new Map(data.nodes.map(item => [item.id, item]))
  const related = (edges: Edge[], direction: 'incoming' | 'outgoing') => edges.slice(0, expand ? 100 : 6).map(edge => {
    const target = nodes.get(direction === 'incoming' ? edge.source : edge.target)
    const evidence = edge.evidence[0]
    if (!target) return null
    return <button className="relation-row" key={edge.id} onClick={() => select(target.id, true)} title={edge.status + ' · ' + evidence.path + (evidence.line ? ':' + evidence.line : '')}>
      <NodeIcon kind={target.kind} size={13} /><span><strong>{target.name}</strong><small>{evidence.path + (evidence.line ? ':' + evidence.line : '')}</small></span><em>{edge.kind}</em>
    </button>
  })
  const incoming = detail?.incoming ?? []
  const outgoing = detail?.outgoing ?? []
  const sourceTotal = source?.total ?? 0
  const sourceEnd = source ? source.start + source.lines.length - 1 : 0
  const isGroup = node.kind === 'repository' || node.kind === 'directory'
  const canShowImpact = data.stats.python_files > 0 && (node.kind === 'external' || /\.pyi?$/i.test(node.path))
  const canTrace = canShowImpact && ['endpoint', 'function', 'method'].includes(node.kind)
  const error = tab === 'source' ? sourceError : detailError

  return <aside className="inspector">
    <div className="panel-heading"><Box size={15} /> Node details<button className="bare-button panel-meta" title="Close inspector" aria-label="Close inspector" onClick={close}><X size={15} /></button></div>
    <div className="inspector-node">
      <div className="node-kind" style={{ color: kinds[node.kind].color }}><NodeIcon kind={node.kind} size={13} /> {kinds[node.kind].label}</div>
      <h2>{node.qualified}</h2>
      {node.path && (canReadSource
        ? <button className="path-link monospace" onClick={() => { setTab('source'); showSource(highlightLine ? Math.max(1, highlightLine - 3) : undefined) }} title={location}><FileCode2 size={12}/><span>{location}</span></button>
        : <span className="path-link monospace"><FileCode2 size={12}/><span>{location}</span></span>)}
    </div>
    <div className="inspector-tabs" aria-label="Inspector views">
      <button className={tab === 'details' ? 'active' : ''} aria-pressed={tab === 'details'} onClick={() => setTab('details')}>Connections</button>
      {canReadSource && <button className={tab === 'source' ? 'active' : ''} aria-pressed={tab === 'source'} onClick={() => setTab('source')}><Code2 size={13}/> Source</button>}
      {canReadSource && data.repository.commit && <button className={tab === 'history' ? 'active' : ''} aria-pressed={tab === 'history'} onClick={() => setTab('history')}>History</button>}
    </div>
    <div className={'inspector-body' + (tab === 'source' ? ' showing-source' : '')}>
      {tab === 'history' ? <GitHubActivity repo={data} path={node.path} review={review}/>
      : error ? <div className="inspector-message"><p className="error-text" role="alert">{error}</p><button className="text-button" onClick={retry}>Try again</button></div>
      : tab === 'source' ? <>
        {sourceTotal > 0 && source ? <>
          <div className="source-pagination"><span>Lines {source.start}–{sourceEnd} of {source.total}</span><button className="bare-button wrap-button" aria-pressed={wrap} title="Wrap long source lines" onClick={() => setWrap(value => !value)}>Wrap</button><button className="bare-button" title="Previous lines" aria-label="Previous lines" disabled={source.start === 1} onClick={() => showSource(Math.max(1, source.start - 80))}><ChevronLeft size={15} /></button><button className="bare-button" title="Next lines" aria-label="Next lines" disabled={sourceEnd >= source.total} onClick={() => showSource(sourceEnd + 1)}><ChevronRight size={15} /></button></div>
          <SourceReader repoId={data.id} source={source} highlight={highlightLine ?? node.line} inspector wrap={wrap}/>
        </> : <p className="muted inspector-message" role="status">{source ? 'This file is empty.' : 'Loading source…'}</p>}
      </> : !detail ? <p className="muted inspector-message" role="status">Loading connections…</p> : <>
        {canReadSource && <button className="reader-launch" onClick={() => setReading(true)}><Code2 size={16}/>{['file', 'config'].includes(node.kind) ? 'Read this file' : 'Explain definition'}</button>}
        {reading && <ReaderDialog whole repoId={data.id} initial={{ path: node.path, line: node.line || 1 }} close={() => setReading(false)}/>}
        {node.summary && <p className="node-summary">{node.summary}</p>}
        {node.signature && <code className="signature">{node.signature}</code>}
        {!isGroup ? <>
          <div className="metric-pair">
            <div><span><ArrowUpLeft size={12} /> Incoming</span><strong>{incoming.length}</strong></div>
            <div><span><ArrowDownRight size={12} /> Outgoing</span><strong>{outgoing.length}</strong></div>
            {node.complexity !== undefined && <div title="AST branch estimate for this function"><span><GitFork size={12} /> Complexity</span><strong>{node.complexity}</strong></div>}
          </div>
          {canShowImpact && <div className="inspector-actions"><button onClick={impact}><GitFork size={14} /> Change impact</button>{canTrace && <button onClick={trace}><Route size={14} /> Trace from here</button>}</div>}
        </> : <div className="repo-summary"><strong>{data.stats.files}</strong> indexed files · <strong>{data.stats.symbols}</strong> symbols<br /><strong>{data.stats.lines}</strong> indexed lines · <strong>{data.stats.unresolved}</strong> unresolved references</div>}
        {reach && <div className="inspector-group"><h3><Network size={13} /> {reachLabel}<small>{reach.matches.length}</small></h3>
          {reach.matches.length ? reach.matches.slice(0, 30).map(match => {
            const edge = data.edges.find(item => item.id === match.path.at(-1))
            const evidence = edge?.evidence[0]
            return <button className="relation-row" key={match.node.id} onClick={() => select(match.node.id, true)} title={match.path.length + ' graph steps' + (evidence ? ' · ' + evidence.path + ':' + evidence.line : '')}>
              <NodeIcon kind={match.node.kind} size={13} /><span><strong>{match.node.name}</strong><small>{evidence ? evidence.path + ':' + evidence.line : locationOf(match.node)}</small></span><em>{match.depth} hop{match.depth === 1 ? '' : 's'}</em>
            </button>
          }) : <p className="muted compact">No resolved paths in this direction.</p>}
          {(reach.unresolved > 0 || reach.truncated) && <p className="muted compact">{reach.unresolved} unresolved references in the visited nodes.{reach.truncated ? ' Graph results are capped.' : ''}</p>}
        </div>}
        <div className="inspector-group"><h3><ArrowUpLeft size={13} /> Incoming<small>{incoming.length}</small></h3>
          {incoming.length ? related(incoming, 'incoming') : <p className="muted compact">No incoming relationships indexed.</p>}
        </div>
        <div className="inspector-group"><h3><ArrowDownRight size={13} /> Outgoing<small>{outgoing.length}</small></h3>
          {outgoing.length ? related(outgoing, 'outgoing') : <p className="muted compact">No outgoing relationships indexed.</p>}
        </div>
        {(incoming.length > 6 || outgoing.length > 6) && <button className="text-button" onClick={() => setExpand(!expand)}>{expand ? 'Show fewer relationships' : 'Show all relationships'}</button>}
        {!!detail?.unresolved_count && <details className="unresolved"><summary>{detail.unresolved_count} unresolved references</summary>
          {detail.unresolved.map((ref, index) => <button key={index} className="relation-row" onClick={() => openSourceLine(ref.line)}><Code2 size={13} /><span><strong>{ref.name}</strong><small>{ref.path}:{ref.line}</small></span><em>{ref.kind}</em></button>)}
        </details>}
        {isGroup && data.cycles.length > 0 && <div className="inspector-group"><h3><GitFork size={13} /> Import cycles<small>{data.stats.cycles}</small></h3>
          {data.cycles.map(group => <p className="cycle-row" key={group.join()}>{group.join(' · ')}</p>)}
        </div>}
      </>}
    </div>
  </aside>
}
