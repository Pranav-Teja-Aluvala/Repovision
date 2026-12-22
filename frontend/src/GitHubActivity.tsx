import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, GitBranch, GitCommitHorizontal, GitCompare, GitFork, Github, LoaderCircle, Star } from 'lucide-react'
import { api, type Repository } from './model'
import './activity.css'

export type Commit = {
  sha: string
  parent: string | null
  author: string
  title: string
  date: string
}
type Activity = { commits: Commit[]; stars?: number; forks?: number; default_branch?: string; original?: string }
export type ReviewCommit = (commit: Commit, path?: string) => void

const formatDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' })

export function GitHubActivity({ repo, path, review, compareOriginal }: { repo: Repository; path?: string; review: ReviewCommit; compareOriginal?: (name: string) => void }) {
  const [activity, setActivity] = useState<Activity>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [index, setIndex] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  const url = '/repositories/' + repo.id + '/github' + (path ? '?path=' + encodeURIComponent(path) : '')

  useEffect(() => {
    const request = new AbortController()
    setError('')
    setActivity(undefined)
    setIndex(0)
    api<Activity>(url, undefined, request.signal).then(result => {
      if (!request.signal.aborted) setActivity(result)
    }).catch(failure => {
      if (!request.signal.aborted) setError(failure.message)
    })
    return () => request.abort()
  }, [url, attempt])

  const commits = activity?.commits ?? []
  useEffect(() => {
    if (track.current && track.current.scrollWidth > track.current.clientWidth) {
      track.current.children[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [index])
  const commit = commits[index]
  const origin = repo.repository.origin
  return <section className={path ? 'activity file-history' : 'activity repo-activity'} aria-label={path ? 'GitHub file history' : 'GitHub activity'}>
    <header>
      <h2><Github size={18}/>{path ? 'File history' : 'GitHub activity'}</h2>
      {!path && activity && <div className="activity-stats">
        <span><GitBranch size={14}/>{activity.default_branch} <small>default</small></span>
        <a href={origin + '/stargazers'} target="_blank" rel="noreferrer"><Star size={15}/>{activity.stars?.toLocaleString()} {activity.stars === 1 ? 'star' : 'stars'}</a>
        <a href={origin + '/forks'} target="_blank" rel="noreferrer"><GitFork size={15}/>{activity.forks?.toLocaleString()} {activity.forks === 1 ? 'fork' : 'forks'}</a>
      </div>}
    </header>
    {activity?.original && compareOriginal && <button className="inline-link" onClick={() => compareOriginal(activity.original!)}><GitFork size={16}/> Compare with {activity.original}</button>}
    {error ? <p className="activity-status" role="status">{error} <button className="text-button" onClick={() => setAttempt(value => value + 1)}>Try again</button></p>
    : !activity ? <p className="activity-status" role="status"><LoaderCircle size={15} className="spin"/> Reading GitHub history…</p>
    : !commit ? <p className="activity-status">No commits found at this revision.</p> : <>
      <div className="commit-browser">
        <button className="icon-button" title="Older commit" aria-label="Older commit" disabled={index === commits.length - 1} onClick={() => setIndex(index + 1)}><ChevronLeft size={17}/></button>
        <div ref={track} className="commit-timeline" role="group" aria-label="Recent commits, oldest to newest">
          {commits.map((item, position) => <button key={item.sha} aria-pressed={position === index}
            aria-label={'Select ' + item.sha.slice(0, 7) + ' ' + item.title}
            title={item.sha.slice(0, 7) + ' · ' + item.title} onClick={() => setIndex(position)}/>)}
        </div>
        <button className="icon-button" title="Newer commit" aria-label="Newer commit" disabled={index === 0} onClick={() => setIndex(index - 1)}><ChevronRight size={17}/></button>
      </div>
      <div className="commit-info">
        <div aria-live="polite">
          <h3>{commit.title}</h3>
          <div className="commit-meta">
            <a className="inline-link" href={origin + '/commit/' + commit.sha} rel="noreferrer" target="_blank"><GitCommitHorizontal size={16}/>{commit.sha.slice(0, 7)}<ArrowUpRight size={13}/></a>
            {commit.author && <span>@{commit.author}</span>}
            <time dateTime={commit.date}>{formatDate.format(new Date(commit.date))}</time>
            <span>{index + 1} of {commits.length}</span>
          </div>
        </div>
        {commit.parent ? <button className="button secondary" onClick={() => review(commit, path)} title="Compare with first parent"><GitCompare size={16}/> Review commit</button>
          : <span className="brief-footnote">Initial commit · No parent to compare</span>}
      </div>
    </>}
  </section>
}
