import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowUpRight, BookOpen, ChevronDown, ChevronUp, FileCode2, X } from 'lucide-react'
import { api, type Source } from './model'
import './reader.css'

import { DefinitionGuide, type Definition, type Location, type Outline } from './DefinitionGuide'
type Note = {
  label: string; text: string; mode: 'syntax' | 'hint'; scope?: string
  links: (Location & { kind: string; status: string; name: string; summary?: string })[]
}
type Window = Source & { notes: Note[]; definitions?: Definition[]; outline?: Outline[]; script?: string }
const keywords = new Set('as assert async await break case catch class const continue def elif else except export False finally for from function if import in interface is let match new None not null or and pass raise return throw True true false try type var while with yield'.split(' '))

// Keep source as text nodes even for HTML, JSX and untrusted string literals.
function Code({ text, python }: { text: string; python: boolean }) {
  if (!text || text.length > 2000) return <code>{text || ' '}</code>
  const tokens = text.split(python
    ? /(#.*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\w+\b)/g
    : /(\/\/.*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\w+\b)/g)
  return <code>{tokens.map((token, i) => {
    const type = keywords.has(token) ? 'keyword' : /^["']/.test(token) ? 'string' :
      token.startsWith(python ? '#' : '//') ? 'comment' :
      /^\d+$/.test(token) ? 'number' : /^\w/.test(token) && tokens[i + 1]?.startsWith('(') ? 'call' : ''
    return type ? <b key={i} className={'tok-' + type}>{token}</b> : token
  })}</code>
}

function Lines({ source, line, select, preview = false, guide }: {
  source: Source; line: number; select: (number: number) => void; preview?: boolean; guide?: Definition
}) {
  const python = /\.pyi?$/i.test(source.path)
  return source.lines.map((text, index) => {
    const n = source.start + index
    return <button key={n} type="button" className={'reader-row' + (guide && n >= guide.line && n <= guide.end ? ' in-definition' : '') + (n === line ? ' source-highlight' : '')}
      title={'Explain line ' + n}
      aria-current={line === n ? 'location' : undefined} tabIndex={preview || line === n ? 0 : -1}
      onClick={() => { if (window.getSelection()?.isCollapsed !== false) select(n) }}>
      <i><span className="screen-reader">Explain line </span>{n} </i><Code text={text} python={python}/>
    </button>
  })
}

export function SourceReader({ repoId, source, highlight, inspector, wrap }: {
  repoId: string; source: Source; highlight?: number; inspector?: boolean; wrap?: boolean
}) {
  const [reading, setReading] = useState<number>()
  const selected = highlight && highlight >= source.start && highlight < source.start + source.lines.length ? highlight : source.start
  if (!source.lines.length) return <p>This file is empty.</p>
  return <>
    <button className="reader-launch" onClick={() => setReading(selected)}><BookOpen size={15}/> Read line by line <ArrowUpRight size={14}/></button>
    <div className={(inspector ? 'source-code' : 'review-source') + (wrap ? ' wrap-source' : '')}>
      <Lines source={source} line={selected} select={setReading} preview/>
    </div>
    {reading && <ReaderDialog key={repoId + source.path} repoId={repoId} initial={{ path: source.path, line: reading }} close={() => setReading(undefined)}/>}
  </>
}

export function ReaderDialog({ repoId, initial, close, whole = false, route }: {
  repoId: string; initial: Location; close: () => void; whole?: boolean; route?: { name: string; source: Location }[]
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState(initial)
  const [history, setHistory] = useState<(Location & { whole: boolean })[]>([])
  const [overview, setOverview] = useState(whole)
  const [windowData, setWindowData] = useState<Window>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const { path, line } = position
  const source = windowData?.path === path && line >= windowData.start && line < windowData.start + windowData.lines.length
    ? windowData : undefined
  const note = source?.notes[line - source.start]
  const outline = source?.outline ?? []
  const guide = source?.definitions?.filter(d => d.line <= line && d.end >= line)
    .sort((a, b) => (a.end - a.line) - (b.end - b.line))[0]
  const showingGuide = overview && !!guide
  const step = guide && route ? route.findIndex(({source}) => source.path === path && source.line >= guide.line && source.line <= guide.end) : -1
  const next = step >= 0 ? route?.[step + 1] : undefined
  const nearest = outline.find(item => item.line >= line) ?? outline.at(-1)

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  useEffect(() => {
    setError('')
    if (source) return
    const request = new AbortController()
    const params = new URLSearchParams({ node: 'file:' + path, start: String(Math.max(1, line - 36)), limit: '120', explain: 'true' })
    api<Window>('/repositories/' + repoId + '/source?' + params, undefined, request.signal).then(async data => {
      if (request.signal.aborted) return
      if (!data.notes?.[line - data.start]) throw new Error('No explanation is available for this line.')
      if (/\.(?:[cm]?js|jsx|tsx?)$/i.test(path)) {
        try {
          const { scriptNotes } = await import('./scriptNotes')
          if (request.signal.aborted) return
          scriptNotes(data).forEach((hint, index) => {
            if (hint) Object.assign(data.notes[index], hint)
          })
        } catch { /* Basic hints stay available if the optional parser cannot load. */ }
      }
      if (!request.signal.aborted) {
        setWindowData(data)
        if (whole && path === initial.path && line === initial.line && line === 1 && data.outline?.length && !history.length) {
          const start = data.outline.find(d => /^(main|app|start|run)$/i.test(d.name)) ?? data.outline[0]
          if (start.line !== 1) setPosition({ path, line: start.line })
        }
      }
    }).catch(err => { if (!request.signal.aborted) setError(err.message) })
    return () => request.abort()
  }, [repoId, path, line, source, attempt])

  useLayoutEffect(() => {
    const row = scroller.current?.querySelector<HTMLElement>('[aria-current]')
    row?.scrollIntoView({ block: 'nearest' })
    if (document.activeElement === document.body || scroller.current?.contains(document.activeElement)) row?.focus({ preventScroll: true })
  }, [source, line])

  useLayoutEffect(() => {
    dialog.current?.querySelector('.line-notes')?.scrollTo(0, 0)
  }, [path, showingGuide, showingGuide ? guide?.line : line])

  function move(offset: number) {
    if (source && line + offset >= 1 && line + offset <= source.total) setPosition({ path, line: line + offset })
  }

  function follow(link: Location) {
    setHistory(prev => [...prev.slice(-49), { ...position, whole: overview }])
    setPosition({ line: link.line, path: link.path })
  }

  return createPortal(<dialog className="reader-dialog" aria-label={whole ? 'Read source' : 'Line by line'} ref={dialog} onCancel={close}
    onClick={event => { if (event.target === dialog.current) close() }}
    onKeyDown={event => {
      event.stopPropagation()
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        move(event.key === 'ArrowDown' ? 1 : -1)
      }
    }}>
    <div className="reader-frame">
      <header>
        {history.length > 0 && <button className="bare-button" aria-label="Back to previous line" title="Back to previous line" onClick={() => {
          setOverview(history.at(-1)!.whole)
          setPosition(history.at(-1)!)
          setHistory(history.slice(0, -1))
        }}><ArrowLeft size={18}/></button>}
        <FileCode2 size={18}/><strong title={path}>{path}</strong>
        {outline.length > 0 && <select className="reader-outline" aria-label="Jump to definition"
          value={guide?.line ?? ''} onChange={event => {
            follow({ path, line: Number(event.target.value) })
            setOverview(true)
          }}>
          <option disabled value="">Definitions</option>
          {outline.map((item, i) => <option key={i} value={item.line}>{item.name} · L{item.line}</option>)}
        </select>}
        <button className="bare-button" onClick={close} aria-label="Close reader"><X size={19}/></button>
      </header>
      {source && note ? <>
        <div className="reader-scroll wrap-source" ref={scroller}>
          <Lines source={source} line={line} guide={showingGuide ? guide : undefined} select={n => { setPosition({ path, line: n }); setOverview(false) }}/>
        </div>
        <section className="line-notes" aria-label="Source explanation">
          <div className="reader-sticky">
          {showingGuide && next && <button className="feature-next" onClick={() => follow(next.source)}>
            <span>Step {step + 1} of {route?.length}</span><strong>Next · {next.name}</strong><ArrowUpRight size={15}/>
          </button>}
          {!!outline.length && <div className="reader-modes segmented">
            <button aria-pressed={showingGuide} className={showingGuide ? 'active' : ''} onClick={() => {
              if (!guide && nearest) follow({path, line: nearest.line})
              setOverview(true)
            }}>Definition</button>
            <button aria-pressed={!showingGuide} className={!showingGuide ? 'active' : ''} onClick={() => setOverview(false)}>Line</button>
          </div>}
          <div className="line-controls">
            <form key={path + line} onSubmit={event => {
              event.preventDefault()
              const input = event.currentTarget.elements.namedItem('line') as HTMLInputElement
              setPosition({ path, line: input.valueAsNumber })
            }}>Line <input name="line" type="number" aria-label="Jump to line" min={1} max={source.total} required defaultValue={line}/> of {source.total}</form>
            <button className="bare-button" title="Previous line (↑)" aria-label="Previous line" disabled={line === 1} onClick={() => move(-1)}><ChevronUp size={18}/></button>
            <button className="bare-button" title="Next line (↓)" aria-label="Next line" disabled={line === source.total} onClick={() => move(1)}><ChevronDown size={18}/></button>
          </div>
          </div>
          {showingGuide ? <DefinitionGuide guide={guide} line={line} jump={n => setPosition({path, line: n})} follow={follow}/> : <div className="line-detail" aria-live="polite" key={line}>
            <small>{note.mode === 'syntax' ? 'Python syntax' : 'Reading hint'}{note.scope && <> · {note.scope}</>}</small>
            <h2>{note.label}</h2>
            <p>{note.text}</p>
            {note.links.length > 0 && <h3>Related definitions</h3>}
            {note.links.map(link => <button key={link.path + ':' + link.line + ':' + link.name + link.kind} onClick={() => follow(link)}>
              <strong>{link.name} <ArrowUpRight size={15}/></strong>
              {link.summary && <span>{link.summary}</span>}
              <code>{link.path}:{link.line}</code>
              <small>{link.status === 'inferred' ? 'Inferred' : 'Verified'} {link.kind === 'calls' ? 'call' : link.kind === 'imports' ? 'import' : 'inheritance'}</small>
            </button>)}
          </div>}
        </section>
      </> : <p role="status">{error || 'Reading source…'} {error && <button className="text-button" onClick={() => setAttempt(attempt + 1)}>Try again</button>}</p>}
    </div>
  </dialog>, document.body)
}
