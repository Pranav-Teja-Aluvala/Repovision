import '@fontsource-variable/inter/wght.css'
import brandMark from './assets/repovision-mark.svg?no-inline'
import { useEffect, useMemo, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { BookOpen, CircleAlert, FolderOpen, GitBranch, GraduationCap, LoaderCircle, Ellipsis, MessageCircle, Network, Route } from 'lucide-react'
import { Graph } from './Graph'
import { Orbit } from './Orbit'
import { ArrowUpRight, Github, ArrowRight } from 'lucide-react'
import { Review } from './Review'
import type { Commit, ReviewCommit } from './GitHubActivity'
import { Tour } from './Tour'
import { StructureMap } from './StructureMap'
import { Explorer } from './Explorer'
import { Inspector } from './Inspector'
import { ImportDialog } from './Dialogs'
import { Thermal } from './AnalysisViews'
import { StartScreen } from './StartScreen'
import { PageNotFound } from './IssueState'
import { AIWorkspace } from './AIWorkspace'
import { getBriefing, Interview, Overview } from './Briefing'
import { api, ApiError, indexExpiredEvent, kinds, type AIBrief, type Briefing, type CloudProvider, type Detail, type Evidence, type Kind, type Mode, type Neighborhood, type Node, type Repository, type Source } from './model'
import { Appearance } from './Appearance'
import './style.css'

import { MapToolbar, type Layout, type View } from './MapToolbar'
import { BubbleMap } from './BubbleMap'
import { defaults, initialOptions } from './bubbles'
import './map.css'

const sections = {
  overview: { name: 'Overview', icon: BookOpen },
  map: { name: 'Code map', icon: Network },
  review: { name: 'Review', icon: GitBranch },
  tour: { name: 'Tour', icon: Route },
  interview: { name: 'Interview prep', icon: GraduationCap },
  ask: { name: 'Ask a question', icon: MessageCircle },
}
type Section = keyof typeof sections
const kindList = Object.keys(kinds) as Kind[]
const lastRepoKey = 'repovision-opened-repository'

function readSavedRepo() {
  try { return sessionStorage.getItem(lastRepoKey) ?? undefined } catch { return undefined }
}

function rememberRepo(id?: string) {
  try {
    if (id) sessionStorage.setItem(lastRepoKey, id)
    else sessionStorage.removeItem(lastRepoKey)
  } catch { /* Browsers can disable session storage. */ }
}

function sectionFromUrl(): Section | 'home' {
  const hash = window.location.hash.slice(1)
  return Object.hasOwn(sections, hash) ? hash as Section : 'home'
}

function initialSelection(data: Repository) {
  return (data.id === 'sample' ? data.nodes.find(node => node.name === 'plan_route')?.id : undefined)
    ?? data.edges.find(edge => edge.kind === 'calls')?.source
    ?? 'repository'
}

function App() {
  const [data, setData] = useState<Repository>()
  const overflow = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  const [original, setOriginal] = useState<string>()
  useEffect(() => {
    if (!more) return
    const outside = (e: PointerEvent) => { if (!overflow.current?.contains(e.target as HTMLElement)) setMore(false) }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setMore(false)
        overflow.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape, true)
    }
  }, [more])
  const [comparison, setComparison] = useState<{ commit: Commit; path?: string }>()
  const [reviewPractice, setReviewPractice] = useState<{ repoId: string; name: string; revision: string; dependents: number }>()
  const [restoreId, setRestoreId] = useState(readSavedRepo)
  const [retryRestore, setRetryRestore] = useState(false)
  const [expiredRepo, setExpiredRepo] = useState<Repository['repository']>()
  const [reopening, setReopening] = useState(false)
  const [providerKeys, setProviderKeys] = useState<Record<CloudProvider, string>>({ gemini: '', openai: '' })
  const [generatedByRepo, setGeneratedByRepo] = useState<Record<string, AIBrief>>({})
  const [initialError, setInitialError] = useState('')
  const [briefing, setBriefing] = useState<Briefing>()
  const [briefingError, setBriefingError] = useState('')
  const [section, setSection] = useState(sectionFromUrl)
  const [selected, setSelected] = useState('repository')
  const [mode, setMode] = useState<Mode>('atlas')
  const [layout, setLayout] = useState<Layout>('graph')
  const [options, configure] = useState(defaults)
  const [zen, setZen] = useState(false)
  const [tab, setTab] = useState<'details' | 'source' | 'history'>('details')
  const [showExplorer, setShowExplorer] = useState(false)
  const [showInspector, setShowInspector] = useState(false)
  const [importing, setImporting] = useState<'github' | 'local' | false>(false)
  const [visible, setVisible] = useState(() => new Set(kindList))
  const [relations, setRelations] = useState(true)
  const [focus, setFocus] = useState(true)
  const [direction, setDirection] = useState<'incoming' | 'outgoing'>('outgoing')
  const [depth, setDepth] = useState(3)
  const [zoomTo, setZoomTo] = useState(0)
  const [detail, setDetail] = useState<Detail>()
  const [source, setSource] = useState<Source>()
  const [reach, setReach] = useState<Neighborhood>()
  const [detailError, setDetailError] = useState('')
  const [sourceError, setSourceError] = useState('')
  const [analysisError, setAnalysisError] = useState('')
  const [mapAttempt, setMapAttempt] = useState(0)
  const [startLine, setStartLine] = useState<number>()
  const [highlightLine, setHighlightLine] = useState<number>()

  function navigate(next: Section | 'home') {
    setMore(false)
    setSection(next)
    if (window.location.hash !== '#' + next) window.location.hash = next
  }

  const reviewCommit: ReviewCommit = (commit, path) => {
    setComparison({ commit, path })
    navigate('review')
  }

  function loadIndex(repo: Repository, imported = false) {
    setOriginal(undefined)
    setComparison(undefined)
    setData(repo)
    setSelected(initialSelection(repo))
    setMode('atlas')
    setLayout('graph')
    setShowExplorer(false)
    setShowInspector(false)
    configure(initialOptions(repo))
    setZen(false)
    setTab('details')
    setVisible(new Set(kindList))
    setRelations(true)
    setDirection('outgoing')
    setDepth(3)
    setFocus(true)
    setZoomTo(0)
    setStartLine(undefined)
    setHighlightLine(undefined)
    setBriefing(undefined)
    setBriefingError('')
    setImporting(false)
    setInitialError('')
    setRetryRestore(false)
    setExpiredRepo(undefined)
    rememberRepo(repo.id)
    if (imported) navigate('overview')
  }

  useEffect(() => {
    if (!restoreId) return
    const request = new AbortController()
    api<Repository>('/repositories/' + encodeURIComponent(restoreId), undefined, request.signal)
      .then(repo => { if (!request.signal.aborted) loadIndex(repo) })
      .catch(error => {
        if (request.signal.aborted) return
        const expired = error instanceof ApiError && error.status === 404
        if (expired) rememberRepo()
        setInitialError(expired ? error.message : 'Couldn’t reopen the last repository. ' + error.message)
        setRetryRestore(!expired)
      })
      .finally(() => { if (!request.signal.aborted) setRestoreId(undefined) })
    return () => request.abort()
  }, [restoreId])

  useEffect(() => {
    const hash = () => setSection(sectionFromUrl())
    window.addEventListener('hashchange', hash)
    return () => window.removeEventListener('hashchange', hash)
  }, [])

  useEffect(() => {
    if (!data) return
    const expire = (event: Event) => {
      if (!(event instanceof CustomEvent) || event.detail !== data.id) return
      rememberRepo()
      setExpiredRepo(data.repository)
      setData(undefined)
      setInitialError('This index is no longer available. Open the repository again to continue.')
    }
    window.addEventListener(indexExpiredEvent, expire)
    return () => window.removeEventListener(indexExpiredEvent, expire)
  }, [data])

  async function reopenExpired() {
    if (!expiredRepo) return
    setReopening(true)
    const github = expiredRepo.origin.startsWith('https://github.com/')
    try {
      loadIndex(await api<Repository>('/repositories', {
        source: github ? 'github' : 'local', location: expiredRepo.origin, ref: github ? expiredRepo.ref : '',
      }))
    } catch (error) {
      setInitialError(error instanceof Error ? error.message : 'Couldn’t reopen the repository.')
    } finally {
      setReopening(false)
    }
  }

  useEffect(() => {
    if (!data) return
    let cancelled = false
    getBriefing(data.id).then(result => { if (!cancelled) setBriefing(result) })
      .catch(error => { if (!cancelled) setBriefingError(error.message) })
    return () => { cancelled = true }
  }, [data])

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!data || section === 'home' || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || importing || (event.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName))) return
      if (event.key === '/') {
        event.preventDefault()
        openSearch()
      }
      if (event.key === 'Escape' && section === 'map') {
        if (zen) setZen(false)
        else if (showInspector) setShowInspector(false)
        else setShowExplorer(false)
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [importing, data, section, zen, showInspector])

  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 830px)')
    const resize = () => {
      if (narrow.matches) setShowExplorer(false)
    }
    narrow.addEventListener('change', resize)
    return () => narrow.removeEventListener('change', resize)
  }, [])

  const repoPath = data ? '/repositories/' + data.id : ''
  const encoded = encodeURIComponent(selected)
  const node = useMemo(() => data?.nodes.find(node => node.id === selected), [data, selected])
  const analyzing = mode === 'xray' || mode === 'trace'
  const showingAnalysis = reach?.root === selected ? reach : undefined
  const canReadSource = Boolean(node?.path && node.kind !== 'directory')

  function openSearch() {
    navigate('map')
    setShowExplorer(true)
    setShowInspector(false)
    requestAnimationFrame(() => document.getElementById('symbol-search')?.focus())
  }

  function retryMap() {
    setMapAttempt(value => value + 1)
  }

  useEffect(() => {
    setDetailError('')
    if (!repoPath || section !== 'map' || !showInspector) return
    const request = new AbortController()
    setDetail(undefined)
    api<Detail>(repoPath + '/node?node=' + encoded, undefined, request.signal)
      .then(result => { if (!request.signal.aborted) setDetail(result) })
      .catch(error => { if (!request.signal.aborted) setDetailError(error.message) })
    return () => request.abort()
  }, [repoPath, encoded, section, showInspector, mapAttempt])

  useEffect(() => {
    setSourceError('')
    if (!repoPath || section !== 'map' || !showInspector || tab !== 'source' || !canReadSource) return
    const request = new AbortController()
    setSource(undefined)
    api<Source>(repoPath + '/source?node=' + encoded + '&limit=80' + (startLine ? '&start=' + startLine : ''), undefined, request.signal)
      .then(result => { if (!request.signal.aborted) setSource(result) })
      .catch(error => { if (!request.signal.aborted) setSourceError(error.message) })
    return () => request.abort()
  }, [repoPath, encoded, section, showInspector, tab, startLine, canReadSource, mapAttempt])

  useEffect(() => {
    setReach(undefined)
    setAnalysisError('')
    if (!repoPath || section !== 'map' || !analyzing) return
    const request = new AbortController()
    api<Neighborhood>(repoPath + '/neighborhood?node=' + encoded + '&direction=' + (mode === 'trace' ? 'outgoing' : direction) + '&depth=' + depth + '&trace=' + (mode === 'trace'), undefined, request.signal)
      .then(result => { if (!request.signal.aborted) setReach(result) })
      .catch(error => { if (!request.signal.aborted) setAnalysisError(error.message) })
    return () => request.abort()
  }, [repoPath, section, mode, encoded, direction, depth, analyzing, mapAttempt])

  function choose(id: string, zoom = false) {
    setSelected(id)
    setStartLine(undefined)
    setHighlightLine(undefined)
    setTab('details')
    setShowInspector(true)
    setShowExplorer(false)
    if (zoom && data) {
      const targetKind = data.nodes.find(node => node.id === id)?.kind
      if (targetKind === 'external') configure(prev => ({ ...prev, packages: true, files: false }))
      else if (targetKind && ['class','function','method','endpoint'].includes(targetKind) && options.files) {
        configure(prev => ({ ...prev, files: false }))
      }
      if (targetKind && !visible.has(targetKind)) setVisible(current => new Set([...current, targetKind]))
      setZoomTo(current => current + 1)
    }
  }

  function switchMode(next: Mode) {
    setMode(next)
    if (next === 'xray' || next === 'trace') {
      setRelations(true)
      setShowExplorer(false)
      setTab('details')
    }
  }

  function openCitation(evidence: Evidence) {
    const target = data?.nodes.find(item => item.id === evidence.node && item.path === evidence.path)
      ?? data?.nodes.find(item => item.id === 'file:' + evidence.path)
    if (!target) return
    setMode('atlas')
    setLayout('tree')
    choose(target.id, true)
    openSourceLine(evidence.line)
    navigate('map')
  }

  function openSourceLine(line: number) {
    setStartLine(Math.max(1, line - 3))
    setHighlightLine(line)
    setTab('source')
  }

  const generated = data ? generatedByRepo[data.id] : undefined
  function inspectFile(file: Node) {
    setSelected(file.id)
    setTab('source')
    setMode('atlas')
    setLayout('orbit')
    setShowInspector(true)
    setStartLine(undefined)
    setHighlightLine(undefined)
    setShowExplorer(false)
    navigate('map')
  }

  const home = !data || section === 'home'
  const showTree = mode === 'atlas' && layout === 'tree'
  const showOrbit = mode === 'atlas' && layout === 'orbit'
  const showBubbles = mode === 'atlas' && layout === 'graph'
  function changeView(view: View) {
    setShowExplorer(false)
    setShowInspector(false)
    if (view === 'graph' || view === 'tree' || view === 'orbit') {
      setMode('atlas')
      setLayout(view)
    } else switchMode(view)
  }
  const reachLabel = mode === 'trace' ? 'Possible calls' : direction === 'incoming' ? 'Potential dependents' : 'Dependencies'

  return <div className={'app-shell ' + (home ? 'unopened' : 'section-' + section)}>
    {(!zen || home || section !== 'map') && <header className="topbar">
      <button className="brand" onClick={() => home ? document.getElementById('welcome-url')?.focus() : navigate('home')} aria-label="Repovision home"><img className="brand-mark" src={brandMark} alt="" width={35} height={35}/><span className="brand-copy"><strong>Repovision</strong></span></button>
      {home ? <nav className="welcome-nav" aria-label="Repovision links">
        {data && <button onClick={() => navigate('overview')}>Resume <ArrowRight size={15}/></button>}
        <a href="https://github.com/Pranav-Teja-Aluvala/Repovision/blob/main/docs/architecture.md" target="_blank" rel="noreferrer"><BookOpen size={17}/> Docs</a>
        <a href="https://github.com/Pranav-Teja-Aluvala/Repovision" target="_blank" rel="noreferrer"><Github size={17}/> GitHub <ArrowUpRight size={14}/></a>
        <Appearance/>
      </nav> : <nav className="main-nav" aria-label="Main navigation">
        {(['overview','map','tour','review'] as const).map(item => {
          const Icon = sections[item].icon
          return <button key={item} aria-label={sections[item].name} title={sections[item].name} aria-current={item === section ? 'page' : undefined} className={item === section ? 'active' : ''} onClick={() => navigate(item)}><Icon size={17}/><span>{sections[item].name}</span></button>
        })}
        <div ref={overflow} className="more-nav" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setMore(false) }}>
          <button aria-label="More tools" aria-expanded={more} className={section === 'ask' || section === 'interview' ? 'active' : ''}
            onClick={() => setMore(!more)}><Ellipsis size={17}/><span>{section === 'ask' ? 'Ask' : section === 'interview' ? 'Practice' : 'More'}</span></button>
          {more && <div>{(['ask','interview'] as const).map(item => {
            const Icon = sections[item].icon
            return <button key={item} aria-current={section === item ? 'page' : undefined} onClick={() => navigate(item)}><Icon size={17}/>{sections[item].name}</button>
          })}</div>}
        </div>
      </nav>}
      {!home && <div className="top-actions"><Appearance/><button className="button primary" aria-label="Open repo" title="Open another repository" onClick={() => setImporting('github')}><FolderOpen size={17}/><span>Open repo</span></button></div>}
    </header>}

    {home ? (restoreId || reopening
      ? <main className="loading-screen"><LoaderCircle className="spin" size={28}/><p>Reopening repository…</p></main>
      : <StartScreen open={(repo, destination = 'overview', file) => {
          loadIndex(repo)
          if (file) inspectFile(file)
          else {
            navigate(destination)
          }
        }} openLocal={() => setImporting('local')} previousError={initialError}
        recovery={expiredRepo ? { label: 'Reopen repository', run: reopenExpired }
          : retryRestore ? { label: 'Retry reopening', run: () => setRestoreId(readSavedRepo()) } : undefined}/>) : section === 'overview' ? (
      <Overview key={data.id} repo={data} briefing={briefing} generated={generated} openAI={() => navigate('ask')} error={briefingError} openSource={openCitation} openGraph={() => navigate('map')} compareOriginal={name => { setOriginal(name ?? ''); navigate('review') }} review={reviewCommit} inspect={inspectFile}/>
    ) : section === 'tour' ? (
      <Tour key={data.id} repo={data} briefing={briefing}/>
    ) : section === 'review' ? (
      <Review key={data.id} repo={data} initial={comparison} original={original} consumed={() => { setComparison(undefined); setOriginal(undefined) }} rehearse={(name, revision, dependents) => {
        setReviewPractice({ repoId: data.id, name, revision, dependents })
        navigate('interview')
      }}/>
    ) : section === 'interview' ? (
      <Interview key={data.id} repo={data} reviewPractice={reviewPractice?.repoId === data.id ? reviewPractice : undefined} clearReviewPractice={() => setReviewPractice(undefined)} briefing={briefing} generated={generated} openAI={() => navigate('ask')} error={briefingError} openSource={openCitation} openGraph={() => navigate('map')} openOverview={() => navigate('overview')}/>
    ) : section === 'ask' ? (
      <AIWorkspace key={data.id} repo={data} selected={selected} briefing={briefing} generated={generated}
        providerKeys={providerKeys} setProviderKey={(provider, key) => setProviderKeys(current => ({ ...current, [provider]: key }))} onBrief={value => setGeneratedByRepo(current => ({ ...current, [data.id]: value }))}
        openSource={openCitation} openOverview={() => navigate('overview')} openInterview={() => navigate('interview')}/>
    ) : <div className={'map-stage' + (showBubbles ? ' on-graph' : '')}>
      <MapToolbar repo={data} view={mode === 'atlas' ? layout : mode} change={changeView} search={openSearch}
        files={showExplorer} details={showInspector} zen={zen} options={options} configure={configure}
        visible={visible} setVisible={setVisible} relations={relations} setRelations={setRelations}
        selection={node?.name ?? data.repository.name} showCycles={() => choose('repository', true)}
        toggle={panel => {
          if (panel === 'files') { setShowExplorer(!showExplorer); setShowInspector(false) }
          if (panel === 'details') { setShowInspector(!showInspector); setShowExplorer(false) }
          if (panel === 'zen') { setZen(!zen); setShowInspector(false); setShowExplorer(false) }
        }}/>
      <div className="workspace">
        <Explorer key={data.id} data={data} active={selected} choose={id => choose(id, true)} hidden={!showExplorer}/>
        <main className="canvas-column">
          {analyzing && <div className="analysis-bar">
            {mode === 'xray' && <div className="segmented"><button className={direction === 'outgoing' ? 'active' : ''} onClick={() => setDirection('outgoing')}>What it uses</button><button className={direction === 'incoming' ? 'active' : ''} onClick={() => setDirection('incoming')}>What might break</button></div>}
            <label>Depth <select value={depth} onChange={event => setDepth(Number(event.target.value))}>{[1, 2, 3, 4, 5, 6].map(n => <option key={n}>{n}</option>)}</select></label>
            <label><input type="checkbox" checked={focus} onChange={event => setFocus(event.target.checked)}/> Focus path</label>
            <span className="analysis-count" role="status">{analysisError ? 'Analysis unavailable' : showingAnalysis ? showingAnalysis.matches.length + ' connected nodes' : 'Finding connections…'}</span>
          </div>}
          {analyzing && analysisError && <div className="canvas-error" role="alert">
            <CircleAlert size={16}/>{analysisError} <button className="text-button" onClick={retryMap}>Retry analysis</button>
          </div>}
          {mode === 'atlas' && <StructureMap key={data.id} data={data} selected={selected} zoomTo={zoomTo} visible={visible} openDetails={choose} hidden={!showTree}/>}
          {showBubbles ? <BubbleMap key={data.id} data={data} visible={visible} options={options} selection={selected}
            active={showInspector || options.steps > 0} inspect={choose} relations={relations} zoomTo={zoomTo}/>
            : showOrbit ? <Orbit variant="map" repo={data} selected={node} select={inspectFile}/> : mode === 'thermal' ? <Thermal data={data} select={choose}/> : !showTree && (!analyzing || showingAnalysis) && <>
            <Graph key={data.id} data={data} selection={selected} onSelect={choose} visible={visible} relations={relations} zoomTo={zoomTo} reach={analyzing ? showingAnalysis : undefined} focus={focus}/>
          </>}
        </main>
        {showInspector && node && <Inspector key={node.id} data={data} node={node}
          detail={detail?.node.id === node.id ? detail : undefined} detailError={detailError}
          source={source?.path === node.path ? source : undefined} sourceError={sourceError} canReadSource={canReadSource}
          highlightLine={highlightLine} reach={analyzing ? showingAnalysis : undefined} reachLabel={reachLabel} tab={tab}
          setTab={setTab} showSource={setStartLine} openSourceLine={openSourceLine} retry={retryMap} select={choose} review={reviewCommit}
          close={() => setShowInspector(false)} impact={() => { setDirection('incoming'); switchMode('xray') }} trace={() => switchMode('trace')}/>}
      </div>
    </div>}
    {importing && <ImportDialog initialSource={importing} close={() => setImporting(false)} onOpen={repo => loadIndex(repo, true)}/>}
  </div>
}

function currentPageExists() {
  const hash = window.location.hash.slice(1)
  return window.location.pathname === '/' && (!hash || hash === 'home' || Object.hasOwn(sections, hash))
}

function Root() {
  const [exists, setExists] = useState(currentPageExists)
  useEffect(() => {
    const update = () => setExists(currentPageExists())
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  return exists ? <App/> : <PageNotFound/>
}

const root = document.getElementById('root')
if (root) createRoot(root).render(<Root/>)
