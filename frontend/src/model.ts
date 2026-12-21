export type Kind = 'repository' | 'directory' | 'file' | 'config' | 'class' | 'function' | 'method' | 'endpoint' | 'external'
export type Mode = 'atlas' | 'xray' | 'trace' | 'thermal'
export type Node = { id: string; name: string; qualified: string; kind: Kind; path: string; parent: string | null; line?: number; end?: number; language?: string; summary?: string; signature?: string; complexity?: number }
export type Evidence = { path: string; line: number; node?: string }
export type Edge = { id: string; source: string; target: string; kind: string; status: 'verified' | 'inferred'; evidence: Evidence[] }
export type Repository = {
  id: string
  repository: { name: string; origin: string; ref: string; commit: string | null }
  nodes: Node[]
  edges: Edge[]
  stats: { files: number; python_files: number; symbols: number; relationships: number; unresolved: number; lines: number; cycles: number; kinds: Partial<Record<Kind, number>> }
  warnings: string[]
  cycles: string[][]
}
export type CloudProvider = 'gemini' | 'openai'
export type PracticeQuestion = { question: string; answer: string; sources: Evidence[]; followup: string }
export type AIBrief = {
  model: string
  paragraphs: { topic: 'purpose' | 'workflow' | 'tradeoffs'; text: string; sources: Evidence[] }[]
  questions: PracticeQuestion[]
}
export type Briefing = {
  intro: { text: string; source: Evidence }[]
  commands: { text: string; source: Evidence }[]
  highlights: { name: string; kind: Kind; description: string; source: Evidence }[]
  questions: PracticeQuestion[]
  readme: { source: Evidence; raw_url: string | null; fetched_raw: boolean } | null
  languages: Record<string, number>
  tests: number
  endpoints: number
}
export type Detail = { node: Node; incoming: Edge[]; outgoing: Edge[]; unresolved: Array<Evidence & { kind: string; name: string }>; unresolved_count: number }
export type Source = { path: string; start: number; total: number; lines: string[] }
export type Neighborhood = { root: string; matches: { node: Node; depth: number; path: string[] }[]; edges: string[]; truncated: boolean; unresolved: number }
export type Answer = { answer: string; citations: Record<string, Evidence>; events: { tool: string; count: number }[]; model: string }
export type Model = { ready: boolean; running: boolean; model: string }

export const kinds: Record<Kind, { label: string; color: string }> = {
  repository: { label: 'Repository', color: 'light-dark(#5d46bb, #b09aff)' },
  directory: { label: 'Directory', color: 'light-dark(#0065a2, #6cc6ff)' },
  file: { label: 'File', color: 'light-dark(#1a55b1, #90acff)' },
  config: { label: 'Config', color: 'light-dark(#934900, #fabb84)' },
  class: { label: 'Class', color: 'light-dark(#815100, #fcd775)' },
  function: { label: 'Function', color: 'light-dark(#036659, #6de7c8)' },
  method: { label: 'Method', color: 'light-dark(#267020, #99e89a)' },
  endpoint: { label: 'Endpoint', color: 'light-dark(#aa2674, #ff98d9)' },
  external: { label: 'External', color: 'light-dark(#75488a, #c4b3e6)' },
}

export function locationOf(node: Node) {
  return node.path + (node.line ? ':' + node.line : '')
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code = 'unknown') {
    super(message)
    this.name = 'ApiError'
  }
}

export const indexExpiredEvent = 'repovision:index-expired'

export async function api<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const unavailable = 'Couldn’t reach Repovision. Check that the local server is running and try again.'
  const request = body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  } : { signal }
  const response = await fetch('/api' + path, request).catch(error => {
    if (signal?.aborted) throw error
    throw new ApiError(unavailable, 0, 'offline')
  })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    const detail = data?.detail
    const issue = Array.isArray(detail) ? detail[0] : undefined
    const code = typeof detail?.code === 'string' ? detail.code : undefined
    const message = typeof detail === 'string' ? detail : typeof detail?.message === 'string'
      ? detail.message : typeof issue?.msg === 'string' ? issue.msg
      : response.status >= 500 ? unavailable : 'The workspace request could not be completed.'
    if (code === 'index_expired') {
      window.dispatchEvent(new CustomEvent(indexExpiredEvent, { detail: path.split('/')[2] }))
    }
    throw new ApiError(message, response.status, code)
  }
  return response.json().catch(() => {
    throw new ApiError('Repovision returned an unreadable response. Try again.', response.status, 'invalid_response')
  })
}
