import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, GitFork, Layers3, PackageOpen } from 'lucide-react'
import { NodeIcon } from './Explorer'
import { kinds, type Kind, type Node, type Repository } from './model'

const external = 'external-packages'
const pageSize = 12

type Props = {
  data: Repository
  selected: string
  zoomTo: number
  visible: Set<Kind>
  openDetails: (id: string) => void
  hidden: boolean
}

function ordered(nodes: Node[]): Node[] {
  return [...nodes].sort((a, b) => Number(b.kind === 'directory') - Number(a.kind === 'directory') || a.name.localeCompare(b.name))
}

export function StructureMap({ data, selected, zoomTo, visible, openDetails, hidden }: Props) {
  const root = data.nodes.find(node => node.kind === 'repository')
  const [scope, setScope] = useState(root?.id ?? '')
  const [page, setPage] = useState(0)
  const requestedZoom = useRef(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const moved = useRef(false)
  const inventory = useMemo(() => {
    const byId = new Map(data.nodes.map(node => [node.id, node]))
    const children = new Map<string, Node[]>()
    const packages = []
    for (const node of data.nodes) {
      if (!node.parent) continue
      if (node.kind === 'external') {
        packages.push(node)
        continue
      }
      const siblings = children.get(node.parent) ?? []
      if (!children.has(node.parent)) children.set(node.parent, siblings)
      siblings.push(node)
    }
    return { byId, children, packages: ordered(packages) }
  }, [data])

  useEffect(() => {
    if (requestedZoom.current === zoomTo) return
    requestedZoom.current = zoomTo
    const target = inventory.byId.get(selected)
    if (!target) return
    const next = target.kind === 'external' ? external
      : inventory.children.has(target.id) ? target.id : target.parent
    if (next) {
      setScope(next)
      const siblings = next === external ? inventory.packages : ordered(inventory.children.get(next) ?? [])
      const location = siblings.filter(node => visible.has(node.kind)).findIndex(node => node.id === selected)
      setPage(Math.max(0, Math.floor(location / pageSize)))
    }
  }, [inventory, selected, visible, zoomTo])

  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    scroll.current?.scrollTo({ top: 0 })
    heading.current?.focus({ preventScroll: true })
  }, [scope])

  if (!root) return <div className="structure-empty" hidden={hidden}>The repository has no indexed nodes.</div>

  const current = inventory.byId.get(scope) ?? root
  const packages = inventory.packages.filter(node => visible.has(node.kind))
  const children = scope === external ? packages : ordered(inventory.children.get(current.id) ?? []).filter(node => visible.has(node.kind))
  const cards: { id: string; node?: Node }[] = children.map(node => ({ id: node.id, node }))
  if (scope === root.id && packages.length) cards.push({ id: external })
  const pageCount = Math.max(1, Math.ceil(cards.length / pageSize))
  const activePage = Math.min(page, pageCount - 1)
  const entries = cards.slice(activePage * pageSize, (activePage + 1) * pageSize)
  const title = scope === external ? 'External packages' : current.name
  const parent = scope === external ? root.id : current.parent
  const trail = []
  let ancestor = scope === external ? root : inventory.byId.get(current.parent ?? '')
  while (ancestor) {
    trail.unshift(ancestor)
    ancestor = inventory.byId.get(ancestor.parent ?? '')
  }

  function openGroup(id: string) {
    if (scope === id) return
    moved.current = true
    setScope(id)
    setPage(0)
  }

  function goPage(next: number) {
    setPage(next)
    scroll.current?.scrollTo({ top: 0 })
  }

  return <section className="structure-map" aria-label="Repository tree map" ref={scroll} hidden={hidden}>
    <div className="structure-inner">
      <nav className="structure-trail" aria-label="Current location">
        {parent ? <>
          <button className="structure-up" aria-label="Go up one level" onClick={() => openGroup(parent)}><ArrowLeft size={15}/></button>
          {trail.map(node => <span key={node.id}>
            <button onClick={() => openGroup(node.id)} title={node.path || node.name}>{node.name}</button>
            <ChevronRight size={12}/>
          </span>)}
          <strong aria-current="location" title={title}>{title}</strong>
        </> : <span className="structure-trail-label"><Layers3 size={15}/> Contents</span>}
      </nav>
      <div className="structure-parent">
        <div className={'structure-emblem ' + (scope === root.id ? 'ember-emblem' : '')}>
          {scope === external ? <PackageOpen size={22}/> : <NodeIcon kind={current.kind} size={23} open/>}
        </div>
        <div className="structure-parent-copy">
          <h2 ref={heading} tabIndex={-1}>{title}</h2>
          <p>{cards.length} {cards.length === 1 ? 'entry' : 'entries'}</p>
        </div>
        {scope !== external && <button className="structure-inspect" onClick={() => openDetails(current.id)} title={'Inspect ' + title} aria-label={'Inspect ' + title}><GitFork size={16}/></button>}
      </div>

      {entries.length ? <>
        <div className="structure-trunk" aria-hidden="true"/>
        <div className="structure-branches" data-entries={entries.length}>
          {entries.map(({ id, node }) => {
            const total = node ? inventory.children.get(id)?.filter(item => visible.has(item.kind)).length ?? 0 : packages.length
            const expandable = !node || node.kind === 'directory' || total > 0
            const name = node?.name ?? 'External packages'
            const info = expandable && total ? total + (total === 1 ? ' entry' : ' entries') : node ? kinds[node.kind].label : 'Packages'
            return <button className={'structure-branch' + (selected === id ? ' current' : '')}
              key={id} title={node?.path || name} onClick={() => expandable ? openGroup(id) : openDetails(id)}>
              <span className="screen-reader">{expandable ? 'Open' : 'Inspect'}</span>
              <span className="structure-branch-icon">
                {node ? <NodeIcon kind={node.kind} size={20}/> : <PackageOpen size={20}/>}
              </span>
              <span className="structure-branch-copy"><strong>{name}</strong><small>{info}</small></span>
              <ChevronRight size={16} className="structure-branch-arrow"/>
            </button>
          })}
        </div>
      </> : <p className="structure-empty">No entries match the current filters.</p>}

      {pageCount > 1 && <nav className="structure-pages" aria-label="Entries pages">
        <button aria-label="Previous entries" disabled={activePage === 0} onClick={() => goPage(activePage - 1)}><ChevronLeft size={17}/></button>
        <span>{activePage * pageSize + 1}–{Math.min((activePage + 1) * pageSize, cards.length)} of {cards.length}</span>
        <button aria-label="Next entries" disabled={activePage + 1 === pageCount} onClick={() => goPage(activePage + 1)}><ArrowRight size={17}/></button>
      </nav>}
    </div>
  </section>
}
