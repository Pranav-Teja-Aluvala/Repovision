import { useEffect } from 'react'
import { ArrowLeft, ArrowRight, CircleAlert, FolderX, GitBranch, Link2Off } from 'lucide-react'
import { ApiError } from './model'

const importIssues = {
  invalid_url: {
    icon: Link2Off,
    label: 'Link check',
    title: 'That link doesn’t point to a repository',
    recovery: 'Edit the link',
  },
  repo_missing: {
    icon: FolderX,
    label: 'GitHub returned 404',
    title: 'Repository not found',
    recovery: 'Check the link',
  },
  invalid_ref: {
    icon: GitBranch,
    label: 'Revision check',
    title: 'That revision isn’t valid',
    recovery: 'Edit the revision',
  },
  folder_missing: {
    icon: FolderX,
    label: 'Local folder',
    title: 'Folder not found',
    recovery: 'Edit the folder path',
  },
  repo_unavailable: {
    icon: CircleAlert,
    label: 'GitHub connection',
    title: 'Couldn’t reach the repository',
    recovery: 'Check the link',
  },
  unknown: {
    icon: CircleAlert,
    label: 'Repository import',
    title: 'Couldn’t open the repository',
    recovery: 'Check the source',
  },
}

export function RepositoryIssue({ error, onRecover, hasRevision }: {
  error: Error; onRecover: (code: string) => void; hasRevision?: boolean
}) {
  const code = error instanceof ApiError ? error.code : 'unknown'
  const item = Object.hasOwn(importIssues, code) ? importIssues[code as keyof typeof importIssues] : importIssues.unknown
  const Icon = item.icon
  const revisionMissing = code === 'repo_missing' && hasRevision
  return <section className="repo-issue" role="alert">
    <div className="repo-issue-icon"><Icon size={23}/></div>
    <div>
      <p className="issue-label">{item.label}</p>
      <h2>{revisionMissing ? 'Repository or revision not found' : item.title}</h2>
      <p>{error.message}</p>
      <button type="button" className="issue-recover" onClick={() => onRecover(code)}>{revisionMissing ? 'Check the revision' : item.recovery}<ArrowRight size={16}/></button>
    </div>
  </section>
}

export function PageNotFound() {
  useEffect(() => {
    const previous = document.title
    document.title = 'Page not found · Repovision'
    return () => { document.title = previous }
  }, [])
  const path = (window.location.pathname + window.location.hash).slice(0, 180)
  return <main className="missing-page">
    <div className="missing-card">
      <div className="missing-route-art" aria-hidden="true">
        <span className="route-dot dot-first"/><span className="route-dot dot-middle"/><span className="route-dot dot-end"/>
        <span className="route-branch branch-first"/><span className="route-branch branch-second"/><span className="route-branch branch-last"/>
        <span className="missing-code">404</span>
        <Link2Off size={42} className="route-failure"/>
      </div>
      <div className="missing-copy">
        <p className="issue-label"><GitBranch size={17}/> Unresolved route</p>
        <h1>Page not found</h1>
        <p>This path ends here. Head back to Repovision and pick up from the repository workspace.</p>
        <code title={path}>{path}</code>
        <a className="button primary" href="/"><ArrowLeft size={18}/> Back to Repovision</a>
      </div>
    </div>
  </main>
}
