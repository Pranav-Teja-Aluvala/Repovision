import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, FolderOpen, Github, LoaderCircle, X } from 'lucide-react'
import { api, type Repository } from './model'
import { RepositoryIssue } from './IssueState'

export function ImportDialog({ close, onOpen, initialSource = 'github' }: { close: () => void; onOpen: (data: Repository) => void; initialSource?: 'github' | 'local' }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [source, setSource] = useState<'github' | 'local'>(initialSource)
  const [paths, setPaths] = useState({ github: '', local: '' })
  const [ref, setRef] = useState('')
  const [error, setError] = useState<Error>()
  const [busy, setBusy] = useState(false)
  const location = paths[source]
  useEffect(() => {
    dialog.current?.showModal()
    dialog.current?.querySelector('input')?.focus()
  }, [])
  async function submit(event?: FormEvent, sample = false) {
    event?.preventDefault()
    setError(undefined)
    setBusy(true)
    try {
      onOpen(await api<Repository>(sample ? '/repositories/sample' : '/repositories', sample ? undefined : {
        source, location: location.trim(), ref: source === 'github' ? ref.trim() : '',
      }))
    } catch (error) {
      setError(error instanceof Error ? error : new Error('Could not open this repository.'))
      setBusy(false)
    }
  }
  return <dialog ref={dialog} className="import-dialog" aria-labelledby="import-title" onCancel={event => { event.preventDefault(); if (!busy) close() }} onClick={event => { if (event.target === dialog.current && !busy) close() }}>
    <form onSubmit={submit} className="dialog-content">
      <button type="button" className="bare-button dialog-close" aria-label="Close dialog" disabled={busy} onClick={close}><X size={18} /></button>
      <div className="dialog-icon"><FolderOpen size={23} /></div>
      <h2 id="import-title">Open a repository</h2>
      <p>Paste a public GitHub link or enter the path to a folder on this computer.</p>
      <div className="import-tabs">
        <button type="button" disabled={busy} className={source === 'github' ? 'active' : ''} onClick={() => { setSource('github'); setError(undefined) }}><Github size={16} /> GitHub</button>
        <button type="button" disabled={busy} className={source === 'local' ? 'active' : ''} onClick={() => { setSource('local'); setError(undefined) }}><FolderOpen size={16} /> Local folder</button>
      </div>
      <label>{source === 'github' ? 'Public GitHub repository URL' : 'Full folder path'}<input name="repository-location" autoFocus required maxLength={700} spellCheck={false} autoCapitalize="none" value={location} disabled={busy} onChange={event => setPaths({ ...paths, [source]: event.target.value })} placeholder={source === 'github' ? 'https://github.com/owner/repository' : 'D:\\projects\\my-repository'} /></label>
      {source === 'local' && <p className="dialog-hint">In File Explorer, right-click your project folder, select <strong>Copy as path</strong>, then paste it here.</p>}
      {source === 'github' && <label>Branch, tag, or commit <span>Optional</span><input name="repository-ref" maxLength={120} value={ref} disabled={busy} onChange={event => setRef(event.target.value)} placeholder="Default branch" /></label>}
      {error && <RepositoryIssue error={error} hasRevision={source === 'github' && Boolean(ref.trim())} onRecover={code => {
        const field = code === 'invalid_ref' || (code === 'repo_missing' && ref.trim()) ? 'repository-ref' : 'repository-location'
        dialog.current?.querySelector<HTMLInputElement>('input[name=' + field + ']')?.focus()
      }}/>}
      {busy && <p className="muted" role="status">Reading source files and resolving dependencies…</p>}
      <div className="dialog-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={() => submit(undefined, true)}>Open sample</button>
        <button className="button primary" disabled={busy || !location.trim()}>{busy ? <LoaderCircle className="spin" size={16} /> : <ArrowRight size={16} />}{busy ? 'Indexing…' : 'Open repository'}</button>
      </div>
    </form>
  </dialog>
}
