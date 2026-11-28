import { useEffect, useMemo, useState } from 'react'
import { Box, Braces, ChevronDown, ChevronRight, FileCode2, FileText, Folder, FolderOpen, Hash, Route, Search, X } from 'lucide-react'
import { api, kinds, type Kind, type Node, type Repository } from './model'

export function NodeIcon({ kind, size = 14, open = false }: { kind: Kind; size?: number; open?: boolean }) {
  const icon = { repository: Box, directory: open ? FolderOpen : Folder, file: FileCode2, config: FileText, class: Box,
    function: Braces, method: Braces, endpoint: Route, external: Hash }[kind]
  const Icon = icon
  return <Icon size={size} style={{ color: kinds[kind].color }} aria-hidden="true" />
}

type SearchResult = { query: string; matches: Node[]; error?: string }

export function Explorer({ data, active, choose, hidden }: { data: Repository; active: string; choose: (id: string) => void; hidden: boolean }) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<SearchResult>()
  const [attempt, setAttempt] = useState(0)
  const needle = query.trim()
  const settled = result?.query === needle ? result : undefined
  const results = settled?.matches ?? []
  const searching = Boolean(needle && !settled)
  const [open, setOpen] = useState(() => new Set(data.nodes.filter(node => node.kind === 'directory' && node.parent === 'repository').map(node => node.id).concat('repository')))
  const children = useMemo(() => {
    const groups = new Map<string, Node[]>()
    for (const node of data.nodes) {
      if (!node.parent) continue
      const items = groups.get(node.parent) ?? []
      items.push(node)
      groups.set(node.parent, items)
    }
    return groups
  }, [data])
  const byId = useMemo(() => new Map(data.nodes.map(node => [node.id, node])), [data])

  useEffect(() => {
    if (!needle) return
    const request = new AbortController()
    const timer = window.setTimeout(() => {
      api<Node[]>('/repositories/' + data.id + '/search?q=' + encodeURIComponent(needle), undefined, request.signal)
        .then(matches => { if (!request.signal.aborted) setResult({ query: needle, matches }) })
        .catch(error => {
          if (!request.signal.aborted) setResult({ query: needle, matches: [], error: error.message })
        })
    }, 120)
    return () => { request.abort(); window.clearTimeout(timer) }
  }, [data.id, needle, attempt])

  useEffect(() => {
    const parents: string[] = []
    let parent = byId.get(active)?.parent
    while (parent) {
      parents.push(parent)
      parent = byId.get(parent)?.parent
    }
    if (parents.length) setOpen(current => new Set([...current, ...parents]))
  }, [active, byId])

  function branch(node: Node, level: number) {
    const hasChildren = children.has(node.id)
    const expanded = hasChildren && open.has(node.id)
    const BoldChevron = expanded ? ChevronDown : ChevronRight
    return <div key={node.id}>
      <div className={'tree-row' + (active === node.id ? ' selected' : '')} style={{ paddingLeft: 8 + level * 12 }}>
        {hasChildren ? <button className="tree-toggle" aria-label={(expanded ? 'Collapse ' : 'Expand ') + node.name} aria-expanded={expanded} onClick={() => {
          setOpen(current => {
            const next = new Set(current)
            if (expanded) next.delete(node.id)
            else next.add(node.id)
            return next
          })
        }}><BoldChevron size={13} /></button> : <span className="tree-toggle" />}
        <button className="tree-label" title={node.path || node.name} onClick={() => choose(node.id)}>
          <NodeIcon kind={node.kind} open={expanded} />
          <span>{node.name}</span>
        </button>
      </div>
      {expanded && children.get(node.id)?.map(item => branch(item, level + 1))}
    </div>
  }

  return <aside className="explorer" hidden={hidden} aria-label="Repository files and search">
    <div className="panel-heading"><Folder size={15} /> Explorer <span className="panel-meta">{data.stats.files} files</span></div>
    <div className="search-field">
      <Search size={15} />
      <input id="symbol-search" placeholder="Search files and symbols" aria-label="Search files and symbols" maxLength={180} value={query}
        onChange={event => { if (event.target.value.trim() !== needle) setResult(undefined); setQuery(event.target.value) }}
        onKeyDown={event => { if (event.key === 'Enter' && results[0]) choose(results[0].id) }} />
      {query ? <button className="bare-button" aria-label="Clear search" onClick={() => { setQuery(''); setResult(undefined); document.getElementById('symbol-search')?.focus() }}><X size={13} /></button> : <kbd>/</kbd>}
    </div>
    <div className="tree-scroll">
      {needle ? <>
        <div className="section-label" role="status">{searching ? 'Searching…' : settled?.error ? 'Search unavailable' : results.length === 20 ? 'Showing the top 20 matches' : results.length + (results.length === 1 ? ' match' : ' matches')}</div>
        {settled?.error ? <div className="tree-message"><p className="error-text" role="alert">{settled.error}</p>
          <button className="text-button" onClick={() => { setResult(undefined); setAttempt(value => value + 1) }}>Retry search</button>
        </div> : !searching && !results.length && <p className="muted tree-message">Try a filename, a path, or part of a symbol name.</p>}
        {!searching && results.map(node => <button className={'search-result' + (active === node.id ? ' selected' : '')} key={node.id} onClick={() => choose(node.id)}>
          <NodeIcon kind={node.kind} /><span><strong>{node.qualified}</strong><small>{node.path || kinds[node.kind].label}</small></span>
        </button>)}
      </> : <>
        <div className="section-label">Repository tree</div>
        {data.nodes[0] && branch(data.nodes[0], 0)}
      </>}
    </div>
    <div className="explorer-foot"><span className="indicator" /> {data.id === 'sample' ? 'Bundled sample' : 'Read-only index'}<span className="panel-meta">{data.stats.python_files} Python</span></div>
  </aside>
}
