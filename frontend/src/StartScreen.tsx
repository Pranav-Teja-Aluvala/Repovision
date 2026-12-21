import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, ArrowUpRight, ChevronDown, CircleAlert, FolderOpen, GitBranch, Github, LoaderCircle, Play } from 'lucide-react'
import { api, type Node, type Repository } from './model'
import { RepositoryIssue } from './IssueState'
import { Orbit } from './Orbit'
import { randomSequence } from './orbitRenderer'
import './welcome.css'

const demos = [
  { page: 'map', title: 'Code map', description: 'Explore files and dependencies.' },
  { page: 'review', title: 'Change review', description: 'See what a change could affect.' },
  { page: 'interview', title: 'Interview prep', description: 'Rehearse with real code examples.' },
] as const
type Destination = 'overview' | typeof demos[number]['page']

function Sky() {
  const random = randomSequence(87)
  return <svg className="sky" width="100%" height="100%" aria-hidden="true">
    {Array.from({length: 310}, (_, i) => <circle key={i} cx={random() * 100 + '%'} cy={random() * 100 + '%'}
      r={.42 + random() ** 3 * 1.05} fill={i % 2 ? '#9c99ff' : '#f9dcff'} opacity={random() ** 2 * .58 + .06}/>)}
  </svg>
}

function DemoArt({ page }: { page: Destination }) {
  const graph = [[40,40], [17,21], [14,58], [43,9], [68,25], [67,57], [44,70]]
  return <svg className="demo-art" aria-hidden="true" width="76" height="76" viewBox="0 0 80 80" fill="none" stroke="currentColor">
    {page === 'map' ? <>
      <path d="M17 21 43 9 68 25 67 57 44 70 14 58Z" opacity=".5"/>
      {graph.map(([x, y], i) => <g key={i}>
        <path d={'M40 40L' + x + ' ' + y}/>
        <circle cx={x} cy={y} r={i ? 3.2 : 7} fill="currentColor" className="lit"/>
      </g>)}
    </> : page === 'review' ? <>
      <g strokeWidth="2" strokeLinecap="round">
        <path d="M23 9V71M23 55C23 41 56 53 56 33V19"/>
        <path d="M23 31C23 43 56 33 56 57V70" opacity=".55" strokeDasharray="3 4"/>
      </g>
      {[[23,18],[23,61],[56,22],[56,59]].map(([x,y],i) => <circle key={i} cx={x} cy={y} r="5" strokeWidth="2" fill="#102b37" className="lit"/>)}
    </> : Array.from({ length: 19 }, (_, i) => {
      const h = 3 + Math.abs(Math.cos(i * .79)) ** 2 * 27 * (1 - Math.abs(9 - i) / 10)
      return <path key={i} d={'M' + (4 + i * 4) + ' ' + (40 - h) + 'v' + 2 * h} strokeLinecap="round" strokeWidth="2.2" className="lit"/>
    })}
  </svg>
}

export function StartScreen({ open, openLocal, previousError, recovery }: {
  open: (repo: Repository, destination?: Destination, file?: Node) => void
  openLocal: () => void; previousError: string; recovery?: { label: string; run: () => void }
}) {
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

  function showRevision() {
    setRevision(true)
    requestAnimationFrame(() => document.getElementById('welcome-revision')?.focus())
  }

  return <main className="reading-view welcome-view" aria-labelledby="welcome-title">
    <div className="welcome-content">
      <Sky/>
      <div className="welcome-hero">
        <div className="welcome-copy">
          <h1 id="welcome-title">Your codebase,<br/><span>visualized.</span></h1>
          <p>Map dependencies, trace calls, and review changes in a public GitHub repository or local folder.</p>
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
        {demos.map(({ page, title, description }) => <button key={page} disabled={Boolean(busy)}
          onClick={() => openIndex(undefined, page)} title={'Open ' + title + ' with the Waypoint sample'}>
          <DemoArt page={page}/>
          <span><strong>{title} <ArrowUpRight size={16}/></strong><small>{description}</small></span>
        </button>)}
      </section>
    </div>
  </main>
}
