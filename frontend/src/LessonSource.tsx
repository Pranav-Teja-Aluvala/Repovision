import { useEffect, useState } from 'react'
import { api, type Source } from './model'

export function LessonSource({ repoId, path, node, line }: { repoId: string; path: string; node?: string; line: number }) {
  const [source, setSource] = useState<Source>()
  const [error, setError] = useState('')
  useEffect(() => {
    const request = new AbortController()
    setSource(undefined)
    setError('')
    api<Source>('/repositories/' + repoId + '/source?node=' + encodeURIComponent(node ?? 'file:' + path) + '&start=' + Math.max(1, line - 3) + '&limit=14', undefined, request.signal)
      .then(value => { if (!request.signal.aborted) setSource(value) })
      .catch(failure => { if (!request.signal.aborted) setError(failure.message) })
    return () => request.abort()
  }, [repoId, node, path, line])
  if (error) return <p role="alert">{error}</p>
  if (!source) return <p role="status">Loading source…</p>
  return <><p><code>{path}:{line}</code></p><pre tabIndex={0} className="review-source">{source.lines.map((value, index) => {
    const number = source.start + index
    return <span key={number} className={number === line ? 'source-highlight' : ''}>{String(number).padStart(4)}  {value}</span>
  })}</pre></>
}
