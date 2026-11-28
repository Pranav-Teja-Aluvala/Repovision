import { useState, type FormEvent } from 'react'
import { ArrowRight, BookOpen, CircleAlert, FolderOpen, Github, GraduationCap, LoaderCircle, Network } from 'lucide-react'
import { api, type Repository } from './model'
import { RepositoryIssue } from './IssueState'

export function StartScreen({ open, openLocal, previousError, recovery }: {
  open: (repo: Repository) => void; openLocal: () => void; previousError: string; recovery?: { label: string; run: () => void }
}) {
  const [url, setUrl] = useState('')
  const [ref, setRef] = useState('')
  const [busy, setBusy] = useState<'github' | 'sample'>()
  const [error, setError] = useState<Error>()

  async function openIndex(event?: FormEvent, sample = false) {
    event?.preventDefault()
    setBusy(sample ? 'sample' : 'github')
    setError(undefined)
    try {
      const repo = await (sample
        ? api<Repository>('/repositories/sample')
        : api<Repository>('/repositories', { source: 'github', location: url.trim(), ref: ref.trim() }))
      open(repo)
    } catch (error) {
      setError(error instanceof Error ? error : new Error('Could not open this repository.'))
    } finally {
      setBusy(undefined)
    }
  }

  return <main className="reading-view welcome-view" aria-labelledby="welcome-title">
    <div className="welcome-content">
      <div className="welcome-hero" onPointerMove={event => {
        if (event.pointerType === 'touch') return
        const card = event.currentTarget
        const bounds = card.getBoundingClientRect()
        card.style.setProperty('--torch-x', (event.clientX - bounds.left) + 'px')
        card.style.setProperty('--torch-y', (event.clientY - bounds.top) + 'px')
        card.dataset.torch = 'on'
      }} onPointerLeave={event => { delete event.currentTarget.dataset.torch }}>
        <h1 id="welcome-title">See your entire<br className="welcome-break"/> codebase.</h1>
        <p>Open a repository to understand what it does, follow the code, and explain how you built it.</p>
        <form className="welcome-form" onSubmit={openIndex}>
          <label htmlFor="welcome-url">Public GitHub repository URL</label>
          <div className="welcome-input-row">
            <div className="welcome-input"><Github size={22}/><input id="welcome-url" inputMode="url" autoCapitalize="none" spellCheck={false} placeholder="https://github.com/owner/repository" value={url} maxLength={700} required disabled={Boolean(busy)} onChange={event => setUrl(event.target.value)} /></div>
            <button className="button primary" disabled={!url.trim() || Boolean(busy)}>{busy === 'github' ? <LoaderCircle className="spin" size={18}/> : <ArrowRight size={18}/>} {busy === 'github' ? 'Opening…' : 'Open repository'}</button>
          </div>
          <details className="welcome-ref">
            <summary>Choose a branch, tag, or commit</summary>
            <label htmlFor="welcome-revision">Revision</label>
            <input id="welcome-revision" value={ref} maxLength={120} disabled={Boolean(busy)} onChange={event => setRef(event.target.value)} placeholder="Default branch"/>
          </details>
          {busy === 'github' && <p className="welcome-status" role="status">Reading the README and indexing source files…</p>}
          {error && !busy && <RepositoryIssue error={error} hasRevision={Boolean(ref.trim())} onRecover={code => {
            if (code === 'invalid_ref' || (code === 'repo_missing' && ref.trim())) {
              const revision = document.getElementById('welcome-revision')
              const section = revision?.closest('details')
              if (section) section.open = true
              revision?.focus()
            } else document.getElementById('welcome-url')?.focus()
          }}/>}
          {!error && previousError && !busy && <div className="welcome-error" role="alert"><CircleAlert size={17}/>
            <div>{previousError} {recovery && <button type="button" className="issue-recover" onClick={recovery.run}>{recovery.label} <ArrowRight size={15}/></button>}</div>
          </div>}
        </form>
        <div className="welcome-options">
          <button className="inline-link" disabled={Boolean(busy)} onClick={openLocal}><FolderOpen size={17}/> Open a local folder</button>
          <button className="inline-link" disabled={Boolean(busy)} onClick={() => openIndex(undefined, true)}>{busy === 'sample' ? 'Opening sample…' : 'Try the Waypoint sample'} <ArrowRight size={15}/></button>
        </div>
      </div>
      <div className="welcome-guide">
        <div><BookOpen size={21}/><strong>Project overview</strong><p>Get the purpose, setup, and starting points from the repository.</p></div>
        <div><Network size={22}/><strong>Code map</strong><p>Follow files, functions, and the connections between them.</p></div>
        <div><GraduationCap size={22}/><strong>Interview practice</strong><p>Practice project-specific questions with answers you can verify.</p></div>
      </div>
    </div>
  </main>
}
