import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Check, ChevronDown, CircleAlert, Flame, Layers3, Maximize2, Minimize2, Orbit, PanelLeft, PanelRight, Route, Search, SlidersHorizontal, Waypoints, Workflow, X } from 'lucide-react'
import { kinds, type Kind, type Mode, type Repository } from './model'
import { initialOptions, type Options } from './bubbles'

const views = {
  graph: { label: 'Graph', icon: Workflow, description: 'Explore connected bubbles' },
  tree: { label: 'Tree', icon: Layers3, description: 'Browse folders and files' },
  orbit: { label: 'Orbit', icon: Orbit, description: 'Rotate a map of files' },
  xray: { label: 'Dependencies', icon: Waypoints, description: 'Follow uses and dependents' },
  trace: { label: 'Call paths', icon: Route, description: 'Trace possible Python calls' },
  thermal: { label: 'Complexity', icon: Flame, description: 'Compare Python functions' },
}
export type Layout = 'graph' | 'tree' | 'orbit'
export type View = Layout | Exclude<Mode, 'atlas'>
type Props = {
  repo: Repository; view: View; change: (view: View) => void
  search: () => void; files: boolean; details: boolean; zen: boolean; toggle: (panel: 'files' | 'details' | 'zen') => void
  options: Options; configure: Dispatch<SetStateAction<Options>>; visible: Set<Kind>; setVisible: Dispatch<SetStateAction<Set<Kind>>>
  relations: boolean; setRelations: (value: boolean) => void; selection: string; showCycles: () => void
}

export function MapToolbar({ repo, view, change, search, files, details, zen, toggle, options, configure,
  visible, setVisible, relations, setRelations, selection, showCycles }: Props) {
  const [menu, setMenu] = useState<'view' | 'advanced'>()
  const bar = useRef<HTMLDivElement>(null)
  const Current = views[view].icon
  const graph = view === 'graph'
  const inventory = Object.keys(kinds) as Kind[]
  const warnings = repo.warnings.length > 0
  useEffect(() => {
    if (!menu) return
    function outside(event: PointerEvent) {
      if (!bar.current?.contains(event.target as HTMLElement)) setMenu(undefined)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        bar.current?.querySelector<HTMLButtonElement>('[aria-expanded=true]')?.focus()
        setMenu(undefined)
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape, true)
    }
  }, [menu])
  useEffect(() => { setMenu(undefined) }, [view, files, details, zen])
  function reset() {
    configure(initialOptions(repo))
    setVisible(new Set(inventory))
    setRelations(true)
  }
  return <div ref={bar} className="map-toolbar">
    <div className="map-tools">
      <button aria-label="Files" title="Files" aria-pressed={files} onClick={() => toggle('files')}><PanelLeft size={17}/></button>
      <button aria-label="Search code" title="Search files and symbols (/)" onClick={() => { setMenu(undefined); search() }}><Search size={17}/></button>
      <span className="map-name" title={repo.repository.origin}>{repo.repository.name}</span>
      <button className="view-choice" aria-expanded={menu === 'view'} aria-label={'Map view, ' + views[view].label} title="Change map view" onClick={() => setMenu(menu === 'view' ? undefined : 'view')}>
        <Current size={16}/>{views[view].label}<ChevronDown size={14}/>
      </button>
    </div>
    <h1 className="screen-reader">{views[view].label} of {repo.repository.name}</h1>
    {menu === 'view' && <nav aria-label="Map views" className="map-popup map-views">
      {(Object.keys(views) as View[]).map(item => {
        const { icon: Icon, label, description } = views[item]
        const unavailable = !repo.stats.python_files && ['xray', 'thermal', 'trace'].includes(item)
        return <button key={item} disabled={unavailable} aria-label={label} aria-pressed={item === view}
          onClick={() => { change(item); setMenu(undefined) }}>
          <Icon size={19}/><span>{label}<small>{unavailable ? 'Requires Python source' : description}</small></span>{view === item && <Check size={16}/>}
        </button>
      })}
    </nav>}
    <div className="map-tools">
      <button aria-label="Advanced" aria-expanded={menu === 'advanced'} title="Advanced options" onClick={() => setMenu(menu === 'advanced' ? undefined : 'advanced')}>
        <SlidersHorizontal size={16}/><span>Advanced</span>{warnings && <CircleAlert size={14} color="var(--warning)"/>}
      </button>
      <button aria-label="Details" aria-pressed={details} title="Node details" onClick={() => toggle('details')}><PanelRight size={17}/></button>
      <button aria-pressed={zen} title={zen ? 'Exit focus mode (Esc)' : 'Focus mode'} aria-label="Focus mode" onClick={() => toggle('zen')}>
        {zen ? <Minimize2 size={17}/> : <Maximize2 size={17}/>}
      </button>
    </div>
    {menu === 'advanced' && <section aria-label="Advanced options" className="map-popup map-options">
      <header><strong>Advanced</strong>
        <button className="text-button" onClick={reset}>Reset</button>
        <button className="bare-button" aria-label="Close advanced options" onClick={() => setMenu(undefined)}><X size={15}/></button>
      </header>
      {graph && <>
        <label>Connections<select value={options.steps} onChange={e => configure({ ...options, steps: Number(e.target.value) })}>
          <option value="0">All nodes</option><option value="1">One step</option><option value="2">Two steps</option>
        </select></label>
        {options.steps > 0 && <p>Centered on <b>{selection}</b>. Select another bubble to move the center.</p>}
        <label>Files and folders only<input type="checkbox" checked={options.files} onChange={e => configure({ ...options, files: e.target.checked })}/></label>
        {!options.files && !!repo.stats.kinds.external && <label>External packages<input type="checkbox" checked={options.packages} onChange={e => configure({ ...options, packages: e.target.checked })}/></label>}
        <label>Color by<select value={options.color} onChange={e => configure({ ...options, color: e.target.value })}><option>File</option><option>Type</option></select></label>
        <label>Labels<select value={options.labels} onChange={e => configure({ ...options, labels: e.target.value })}><option>Auto</option><option>All</option><option>Off</option></select></label>
        <label>Bubble size<input aria-label="Bubble size" type="range" min="60" max="160" value={options.size} onChange={e => configure({ ...options, size: Number(e.target.value) })}/></label>
        <label>Spacing<input aria-label="Spacing" type="range" min="65" max="170" value={options.spacing} onChange={e => configure({ ...options, spacing: Number(e.target.value) })}/></label>
        <label>Direction arrows<input type="checkbox" checked={options.arrows} onChange={e => configure({ ...options, arrows: e.target.checked })}/></label>
        <label>Dependency links<input type="checkbox" checked={relations} onChange={e => setRelations(e.target.checked)}/></label>
      </>}
      {view !== 'orbit' && view !== 'thermal' && <details><summary>Node types</summary>
        {inventory.filter(kind => repo.stats.kinds[kind] && !(graph && kind === 'external') && !(graph && options.files && ['class','method','function','endpoint'].includes(kind))).map(kind =>
          <label key={kind}><span>{kinds[kind].label} · {repo.stats.kinds[kind]}</span>
            <input type="checkbox" checked={visible.has(kind)} onChange={() => setVisible(prev => {
              const next = new Set(prev)
              if (next.has(kind)) next.delete(kind)
              else next.add(kind)
              return next
            })}/></label>)}
      </details>}
      <details open={warnings}><summary>Index details{warnings && ' · ' + repo.warnings.length + ' warnings'}</summary>
        <p>{repo.stats.files} files · {repo.stats.symbols} Python symbols</p>
        {repo.stats.cycles > 0 && <button className="text-button" onClick={() => { showCycles(); setMenu(undefined) }}>{repo.stats.cycles} import {repo.stats.cycles === 1 ? 'cycle' : 'cycles'}</button>}
        {repo.warnings.map((warning,i) => <p key={i}>{warning}</p>)}
      </details>
      {graph && <p>Drag a file to move its group. Zoom in to see more labels.</p>}
    </section>}
  </div>
}
