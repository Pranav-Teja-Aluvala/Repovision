import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, ArrowUpRight, ChevronDown, CircleAlert, FolderOpen, GitBranch, Github, LoaderCircle, Play, Network, GitCompare, AudioLines } from 'lucide-react'
import { api, type Node, type Repository } from './model'
import { RepositoryIssue } from './IssueState'
import { ReaderDialog } from './SourceReader'
import { Orbit } from './Orbit'
import './welcome.css'

const demos = [
  { page: 'map', title: 'Code map', icon: Network, description: 'Explore connected files.' },
  { page: 'review', title: 'Change review', icon: GitCompare, description: 'Compare two revisions.' },
  { page: 'interview', title: 'Interview prep', icon: AudioLines, description: 'Explain a design decision.' },
] as const
type Destination = 'overview' | typeof demos[number]['page']

export function StartScreen({ open, openLocal, previousError, recovery }: {
  open: (repo: Repository, destination?: Destination, file?: Node) => void
  openLocal: () => void; previousError: string; recovery?: { label: string; run: () => void }
}) {
  const [reading, setReading] = useState(false)
  const [url, setUrl] = useState('')
  const [ref, setRef] = useState('')
  const [revision, setRevision] = useState(false)
  const [busy, setBusy] = useState<'github' | 'sample'>()
  const [error, setError] = useState<Error>()
  const [sample, setSample] = useState<Repository>()

  useEffect(() => {
    const request = new AbortController()
    api<Repository>('/repositories/sample', undefined, request.signal).then(repo => {
      if (!request.signal.aborted) setSample(repo)
    }).catch(() => { /* Reconnect on demand when the user opens the sample. */ })
    return () => request.abort()
  }, [])

  async function openIndex(event?: FormEvent, demo?: Destination, file?: Node) {
    event?.preventDefault()
    if (busy) return
    setBusy(demo ? 'sample' : 'github')
    setError(undefined)
    try {
      const repo = demo ? sample ?? await api<Repository>('/repositories/sample')
        : await api<Repository>('/repositories', { source: 'github', location: url.trim(), ref: ref.trim() })
      open(repo, demo, file)
    } catch (error) {
      setError(error instanceof Error ? error : new Error('Could not open this repository.'))
    } finally {
      setBusy(undefined)
    }
  }

  const planner = sample?.nodes.find(node => node.name === 'plan_route')
  const firstCall = sample?.edges.find(edge => edge.source === planner?.id && edge.kind === 'calls')?.evidence[0]

  function showRevision() {
    setRevision(true)
    requestAnimationFrame(() => document.getElementById('welcome-revision')?.focus())
  }

  return <main className="reading-view welcome-view" aria-labelledby="welcome-title">
    <div className="welcome-content">
      <div className="welcome-hero">
        <div className="welcome-copy">
          <h1 id="welcome-title">Explore your<br/>codebase.</h1>
          <p>Follow a feature across files. See what each function does and what changed from the original.</p>
          <form className="welcome-form" onSubmit={event => openIndex(event)}>
            <div className="welcome-input">
              <Github size={22} aria-hidden="true"/>
              <input aria-label="Public GitHub repository" id="welcome-url" inputMode="url" autoCapitalize="none" spellCheck={false}
                placeholder="GitHub URL or owner/repo" value={url} maxLength={700} required disabled={Boolean(busy)}
                onChange={event => setUrl(event.target.value)} />
              <button className="button primary" disabled={Boolean(busy)}>{busy === 'github' ? <>Opening <LoaderCircle className="spin" size={17}/></> : <>Explore <ArrowRight size={17}/></>}</button>
            </div>
            <div className="welcome-options">
              <button type="button" disabled={Boolean(busy)} onClick={openLocal}><FolderOpen size={17}/> Open local folder</button>
              <button type="button" disabled={Boolean(busy)} onClick={() => openIndex(undefined, 'overview')}><Play size={14} fill="currentColor"/> Try demo</button>
              <button type="button" disabled={Boolean(busy)} aria-expanded={revision} title="Choose a branch, tag, or commit" onClick={() => revision ? setRevision(false) : showRevision()}>
                <GitBranch size={15}/><span>{ref.trim() || 'Revision'}</span><ChevronDown size={13}/>
              </button>
            </div>
            {revision && <label className="welcome-ref" htmlFor="welcome-revision">Branch, tag, or commit
              <input id="welcome-revision" value={ref} maxLength={120} disabled={Boolean(busy)} onChange={event => setRef(event.target.value)} placeholder="Default branch"/>
            </label>}
            {busy && <p className="welcome-status" role="status">{busy === 'github' ? 'Downloading the snapshot and indexing source files…' : 'Opening Waypoint…'}</p>}
            {error && !busy && <RepositoryIssue error={error} hasRevision={Boolean(ref.trim())} onRecover={code => {
              if (code === 'invalid_ref' || (code === 'repo_missing' && ref.trim())) showRevision()
              else document.getElementById('welcome-url')?.focus()
            }}/>}
            {!error && previousError && !busy && <div className="welcome-error" role="alert"><CircleAlert size={17}/>
              <div>{previousError} {recovery && <button type="button" className="issue-recover" onClick={recovery.run}>{recovery.label} <ArrowRight size={15}/></button>}</div>
            </div>}
          </form>
        </div>
        <Orbit variant="welcome" repo={sample} disabled={Boolean(busy)} select={file => openIndex(undefined, 'map', file)}/>
      </div>
      <section className="welcome-guide" aria-label="Try features with the Waypoint sample">
        <header><h2>Try it with Waypoint</h2>
          {firstCall && <button className="text-button" disabled={Boolean(busy)} onClick={() => setReading(true)}>Read line by line <ArrowUpRight size={15}/></button>}
        </header>
        {sample && firstCall && reading && <ReaderDialog repoId={sample.id} initial={firstCall} close={() => setReading(false)}/>}
        {demos.map(({ page, title, description, icon: Icon }) => <button key={page} disabled={Boolean(busy)}
          onClick={() => openIndex(undefined, page)} title={'Open ' + title + ' with the Waypoint sample'}>
          <Icon className="demo-art" size={24} strokeWidth={1.7}/>
          <span><strong>{title}</strong><small>{description}</small></span><ArrowUpRight size={17}/>
        </button>)}
      </section>
    </div>
  </main>
}
