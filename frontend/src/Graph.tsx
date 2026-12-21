import { useEffect, useMemo, useRef, useState } from 'react'
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force'
import { drag } from 'd3-drag'
import { select } from 'd3-selection'
import { zoom, zoomIdentity, type ZoomBehavior } from 'd3-zoom'
import { Crosshair, Minus, Plus, Move } from 'lucide-react'
import { kinds, type Edge, type Kind, type Neighborhood, type Node, type Repository } from './model'

type Point = Node & { x: number; y: number; vx?: number; vy?: number; fx?: number | null; fy?: number | null; radius: number }
type Link = Omit<Edge, 'source' | 'target'> & { source: Point; target: Point }
type Props = {
  data: Repository; selection: string; onSelect: (id: string) => void; visible: Set<Kind>
  relations: boolean; zoomTo: number; reach?: Neighborhood; focus: boolean
}

const width = 1000
const height = 660
const renderLimit = 380

function radius(node: Node) {
  if (node.kind === 'repository') return 15
  if (node.kind === 'directory') return 12
  if (node.kind === 'file') return 9
  if (node.kind === 'class' || node.kind === 'endpoint') return 8
  return 6
}

function makeLayout(data: Repository) {
  const ranked = data.nodes.length > renderLimit ? rankNodes(data.nodes) : data.nodes
  const nodes = ranked.slice(0, renderLimit).map((node, i): Point => ({
    ...node, radius: radius(node),
    x: width / 2 + Math.cos(i * 2.39996) * Math.sqrt(i) * 16,
    y: height / 2 + Math.sin(i * 2.39996) * Math.sqrt(i) * 13,
  }))
  const nodeMap = new Map(nodes.map(node => [node.id, node]))
  const links = data.edges.flatMap(edge => {
    const source = nodeMap.get(edge.source)
    const target = nodeMap.get(edge.target)
    return source && target && source !== target ? [{ ...edge, source, target }] : []
  })
  position(nodes, links)
  return nodes
}

// A focused neighborhood is a shortest-path tree. Place each parent above
// its children and reserve a separate column for each leaf.
function pathLayout(data: Repository, reach: Neighborhood, horizontal: boolean) {
  const root = data.nodes.find(node => node.id === reach.root)
  if (!root) return []
  const children = new Map<string, Node[]>()
  const targets = new Map(reach.matches.map(match => [match.path.at(-1), match.node.id]))
  for (const match of reach.matches) {
    const parent = targets.get(match.path.at(-2)) ?? root.id
    const branch = children.get(parent) ?? []
    branch.push(match.node)
    children.set(parent, branch)
  }
  const points: Point[] = []
  let column = 0
  function place(node: Node, depth: number): number {
    const xs = children.get(node.id)?.map(child => place(child, depth + 1))
    const x = xs ? (xs[0] + xs[xs.length - 1]) / 2 : column++ * 246
    points.push({ ...node, radius: 9, x: horizontal ? depth * 282 : x, y: horizontal ? x / 3 : depth * 140 })
    return x
  }
  place(root, 0)
  return points
}

function rankNodes(nodes: Node[]) {
  const level = (node: Node) => {
    if (node.kind === 'repository') return 0
    if (node.kind === 'directory') return 1
    if (node.kind === 'file' || node.kind === 'config') return 2
    if (node.kind === 'endpoint' || node.kind === 'class') return 3
    return 4
  }
  const depth = (node: Node) => node.path.split('/').length
  return [...nodes].sort((a, b) => level(a) - level(b) || depth(a) - depth(b) || a.path.localeCompare(b.path))
}

function position(nodes: Point[], links: Link[]) {
  forceSimulation(nodes)
    .force('push', forceManyBody<Point>().strength(nodes.length < 100 ? -225 : -100))
    .force('links', forceLink<Point, Link>(links).distance(edge => edge.kind === 'contains' ? 64 : 105).strength(edge => edge.kind === 'contains' ? .18 : .11))
    .force('x', forceX(width / 2).strength(.043))
    .force('y', forceY(height / 2).strength(.089))
    .force('collide', forceCollide<Point>().radius(point => point.radius + (nodes.length < 100 ? 15 : 9)).iterations(2))
    .stop().tick(210)
}

function shape(point: Point) {
  const r = point.radius
  if (point.kind === 'repository' || point.kind === 'endpoint') {
    return 'M 0 ' + (-r - 1) + ' L ' + (r + 1) + ' 0 L 0 ' + (r + 1) + ' L ' + (-r - 1) + ' 0 Z'
  }
  if (point.kind === 'file' || point.kind === 'config') {
    return 'M ' + -r + ' ' + -r + ' h ' + (r * 1.45) + ' l ' + (r * .55) + ' ' + (r * .55) + ' v ' + (r * 1.45) + ' h ' + (-r * 2) + ' Z'
  }
  if (point.kind === 'directory' || point.kind === 'class') {
    return Array.from({ length: 6 }, (_, i) => {
      const angle = i * Math.PI / 3
      return (i ? 'L ' : 'M ') + Math.cos(angle) * r + ' ' + Math.sin(angle) * r
    }).join(' ') + ' Z'
  }
  return 'M ' + -r + ' 0 a ' + r + ' ' + r + ' 0 1 0 ' + r * 2 + ' 0 a ' + r + ' ' + r + ' 0 1 0 ' + -r * 2 + ' 0'
}

type LabelBox = { x: number; y: number; width: number }

function graphLabel(point: Point, active: boolean) {
  return point.name.length > 23 && !active ? point.name.slice(0, 21) + '…' : point.name
}

function getGraphLabels(points: Point[], positions: Record<string, { x: number; y: number }>, selected: string, hover: string, scale: number) {
  const priority = (point: Point) => {
    if (point.id === selected) return 0
    if (point.id === hover) return 1
    if (point.kind === 'repository' || point.kind === 'endpoint') return 2
    if (point.kind === 'directory') return 3
    if (point.kind === 'file') return 4
    return 5
  }
  const candidates = [...points].sort((a, b) => priority(a) - priority(b))
  const labels = new Set<string>()
  const placed: LabelBox[] = []
  for (const point of candidates) {
    const rank = priority(point)
    const active = rank < 2
    const show = rank <= 3 || (rank === 4 && (points.length <= 65 || scale > 1.3)) || scale > 1.65
    if (!show || (!active && placed.length >= 48)) continue
    const position = positions[point.id] ?? point
    const width = graphLabel(point, active).length * 9.4 + 7
    const box = { x: position.x - width / 2, y: position.y + point.radius + 12, width }
    if (!active && placed.some(other => Math.abs(other.y - box.y) < 21 && other.x < box.x + box.width && box.x < other.x + other.width)) continue
    placed.push(box)
    labels.add(point.id)
  }
  return labels
}

export function Graph({ data, selection, onSelect, visible, relations, zoomTo, reach, focus }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const layer = useRef<SVGGElement>(null)
  const behavior = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null)
  const [scale, setScale] = useState(1)
  const [hover, setHover] = useState('')
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({})
  const diagram = focus && reach && reach.matches.length <= 18 ? reach : undefined
  const horizontal = Boolean(diagram && diagram.matches.length > 5)
  const layout = useMemo(() => diagram ? pathLayout(data, diagram, horizontal) : makeLayout(data), [data, diagram, horizontal])
  const [size, setSize] = useState({ width, height })
  const viewWidth = diagram ? size.width : width
  const viewHeight = diagram ? size.height : height
  const reachable = useMemo(() => new Set(reach ? [reach.root, ...reach.matches.map(item => item.node.id)] : []), [reach])
  const pathTargets = useMemo(() => {
    const targets = new Map<string, string>()
    for (const match of reach?.matches ?? []) {
      const edge = match.path.at(-1)
      if (edge !== undefined) targets.set(edge, match.node.id)
    }
    return targets
  }, [reach])
  const points = useMemo(() => {
    const current = layout.filter(node => visible.has(node.kind) && (!focus || !reach || reachable.has(node.id)))
    const ids = new Set(current.map(node => node.id))
    const required = data.nodes.filter(node => (node.id === selection || reachable.has(node.id)) && visible.has(node.kind) && !ids.has(node.id))
    required.forEach((node, i) => current.push({ ...node, radius: radius(node), x: 500 + (i % 9 - 4) * 51, y: 477 + Math.floor(i / 9) * 43 }))
    return current
  }, [layout, data, visible, selection, reachable, focus, reach])
  const pointsById = useMemo(() => new Map(points.map(point => [point.id, point])), [points])
  const pointAt = (point: Point) => positions[point.id] ?? point
  const labels = useMemo(() => getGraphLabels(points, positions, selection, hover, scale), [points, positions, selection, hover, scale])
  const links = useMemo(() => data.edges.flatMap(edge => {
    const source = pointsById.get(edge.source)
    const target = pointsById.get(edge.target)
    return source && target && source !== target && (relations || edge.kind === 'contains') && (!focus || !reach || pathTargets.has(edge.id))
      ? [{ ...edge, source, target }] : []
  }), [data, pointsById, relations, focus, reach, pathTargets])

  useEffect(() => {
    const element = svg.current
    if (!element) return
    const resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width && height) setSize({ width, height })
    })
    resize.observe(element)
    const controller = zoom<SVGSVGElement, unknown>()
      .scaleExtent([.15, 7])
      .extent([[0, 0], [width, height]])
      .on('zoom', ({ transform }) => {
        layer.current?.setAttribute('transform', transform.toString())
        setScale(transform.k)
      })
    behavior.current = controller
    select<SVGSVGElement, unknown>(element).call(controller).on('dblclick.zoom', null)
    return () => { resize.disconnect(); select(element).on('.zoom', null) }
  }, [])

  useEffect(() => {
    if (!layer.current) return
    const groups = select(layer.current).selectAll<SVGGElement, unknown>('.graph-node')
    const handler = drag<SVGGElement, unknown>().clickDistance(4).on('drag', function (event) {
      const id = this.getAttribute('data-id')
      const start = (this.parentNode as SVGGElement).getScreenCTM()
      if (!id || !start) return
      const pointer = new DOMPoint(event.sourceEvent.clientX, event.sourceEvent.clientY).matrixTransform(start.inverse())
      if (Number.isFinite(pointer.x) && Number.isFinite(pointer.y)) {
        setPositions(previous => ({ ...previous, [id]: { x: pointer.x, y: pointer.y } }))
      }
    })
    groups.call(handler)
    return () => { groups.on('.drag', null) }
  }, [points])

  function fit() {
    if (!svg.current || !behavior.current || points.length === 0) return
    const coordinates = points.map(pointAt)
    const xmin = Math.min(...coordinates.map(point => point.x))
    const xmax = Math.max(...coordinates.map(point => point.x))
    const ymin = Math.min(...coordinates.map(point => point.y))
    const ymax = Math.max(...coordinates.map(point => point.y))
    const k = diagram
      ? Math.min(1.12, (viewWidth - 34) / (xmax - xmin + 215), (viewHeight - 76) / (ymax - ymin + 78))
      : Math.min(1.62, (width - 165) / Math.max(1, xmax - xmin), (height - 145) / Math.max(1, ymax - ymin))
    const transform = zoomIdentity.translate(viewWidth / 2, viewHeight / 2 - (diagram ? 17 : 0))
      .scale(Math.max(.15, k)).translate(-(xmin + xmax) / 2, -(ymin + ymax) / 2)
    select<SVGSVGElement, unknown>(svg.current).call(behavior.current.transform, transform)
  }

  useEffect(() => {
    behavior.current?.extent([[0, 0], [viewWidth, viewHeight]])
    fit()
  }, [layout, focus, reach?.root, reach?.matches.length, viewWidth, viewHeight])
  useEffect(() => { setPositions({}) }, [diagram])
  useEffect(() => {
    const point = pointsById.get(selection)
    if (diagram || zoomTo === 0 || !point || !behavior.current || !svg.current) return
    const { x, y } = pointAt(point)
    const k = Math.max(scale, 1.35)
    select<SVGSVGElement, unknown>(svg.current).call(behavior.current.transform, zoomIdentity.translate(width / 2, height / 2).scale(k).translate(-x, -y))
  }, [zoomTo])

  function magnify(value: number) {
    if (svg.current && behavior.current) select<SVGSVGElement, unknown>(svg.current).call(behavior.current.scaleBy, value)
  }

  return <div className="graph-view">
    <svg ref={svg} className="graph-svg" viewBox={'0 0 ' + viewWidth + ' ' + viewHeight} aria-label="Interactive repository graph">
      <defs>
        <marker id="trace-arrow" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L8 4 L0 8 Z" fill="var(--accent)" /></marker>
        <pattern id="dot-grid" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".85" fill="#837cae" opacity=".66" /></pattern>
      </defs>
      <rect width={viewWidth} height={viewHeight} fill="url(#dot-grid)" opacity=".52" />
      <g ref={layer}>
        {links.map(edge => {
          const pathTarget = pathTargets.get(edge.id)
          const reversed = pathTarget === edge.source.id
          const target = reversed ? edge.source : edge.target
          const a = pointAt(reversed ? edge.target : edge.source), b = pointAt(target)
          const highlighted = pathTarget !== undefined
          const active = highlighted || edge.source.id === selection || edge.target.id === selection
          const highlight = hover === edge.source.id || hover === edge.target.id
          const structural = edge.kind === 'contains'
          const bend = (a.x + b.x) / 2 + (structural ? 0 : (b.y - a.y) * .09)
          const midY = (a.y + b.y) / 2
          const gap = highlighted ? target.radius + 3 : 0
          const remaining = Math.max(1, Math.hypot(b.x - bend, b.y - midY))
          const endX = b.x - gap * (b.x - bend) / remaining
          const endY = b.y - gap * (b.y - midY) / remaining
          const d = horizontal
            ? `M ${a.x + 107} ${a.y} C ${(a.x + b.x) / 2} ${a.y} ${(a.x + b.x) / 2} ${b.y} ${b.x - 110} ${b.y}`
            : diagram
            ? `M ${a.x} ${a.y + 33} C ${a.x} ${midY} ${b.x} ${midY} ${b.x} ${b.y - 37}`
            : 'M ' + a.x + ' ' + a.y + ' Q ' + bend + ' ' + midY + ' ' + endX + ' ' + endY
          return <path key={edge.id} d={d} fill="none" markerEnd={highlighted ? 'url(#trace-arrow)' : undefined}
            className={highlighted && edge.status === 'inferred' ? 'traced-link' : undefined}
            stroke={highlighted ? 'var(--accent)' : active || highlight ? 'var(--accent)' : structural ? 'var(--muted)' : 'var(--accent)'}
            strokeWidth={diagram ? 2.4 : active || highlight ? 1.9 : 1} opacity={active || highlight ? .95 : structural ? .55 : .38}
            strokeDasharray={edge.status === 'inferred' ? '4 5' : undefined} />
        })}
        {points.map(point => {
          const { x, y } = pointAt(point)
          const selected = point.id === selection
          const active = selected || point.id === hover
          const color = kinds[point.kind].color
          const showLabel = labels.has(point.id)
          const label = graphLabel(point, active)
          return <g key={point.id} data-id={point.id} className="graph-node" transform={'translate(' + x + ' ' + y + ')'} role="button" tabIndex={0} aria-label={point.name + ' ' + kinds[point.kind].label} aria-pressed={selected} onMouseEnter={() => setHover(point.id)} onMouseLeave={() => setHover('')} onClick={() => onSelect(point.id)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(point.id) } }}>
            <title>{point.qualified + (point.path ? ' · ' + point.path : '')}</title>
            {diagram ? <>
              <rect x="-107" y="-33" width="214" height="66" rx="13" fill="var(--surface)" stroke={color} strokeOpacity={active ? 1 : .52}
                strokeWidth={active ? 2 : 1.4} style={active ? { filter: 'drop-shadow(0 3px 7px #0053ae30)' } : undefined}/>
              <path d={shape(point)} transform="translate(-82 0)" fill={color} fillOpacity=".46" stroke={color} strokeWidth={1.8}/>
              <text x="-61" y="16" fill="var(--ink)" fontSize={17} fontWeight={620}>{point.name.length > 16 ? point.name.slice(0, 14) + '…' : point.name}{' '}</text>
              <text x="-61" y="-7" fill={color} fontSize={14} fontWeight={590}>{kinds[point.kind].label}</text>
            </> : <>
            {active && <circle r={point.radius + 9} fill={color} fillOpacity=".12" stroke={color} strokeOpacity=".46" strokeDasharray={selected ? '2 2' : undefined} />}
            <circle r={Math.max(12, point.radius)} fill="transparent" />
            <path d={shape(point)} style={active ? { filter: 'drop-shadow(0 0 6px ' + color + ')' } : undefined} fill={color} fillOpacity={selected ? 1 : point.kind === 'function' || point.kind === 'method' ? .72 : .22} stroke={color} strokeWidth={selected ? 1.65 : 1.12} />
            {showLabel && <text className={'node-label' + (active ? ' current' : '')} y={point.radius + 15} textAnchor="middle" fill={active ? color : 'var(--text)'}>{label}</text>}
            </>}
          </g>
        })}
      </g>
    </svg>
    {!points.length && <div className="graph-empty">No nodes match the current filters.</div>}
    <div className="graph-controls">
      <button className="icon-button" title="Zoom out" aria-label="Zoom out" onClick={() => magnify(.78)}><Minus size={15} /></button>
      <span className="monospace">{Math.round(scale * 100)}%</span>
      <button className="icon-button" title="Zoom in" aria-label="Zoom in" onClick={() => magnify(1.28)}><Plus size={15} /></button>
      <span className="control-divider" />
      <button className="icon-button" title="Fit graph" aria-label="Fit graph" onClick={fit}><Crosshair size={15} /></button>
    </div>
    <span className="graph-hint"><Move size={12} /> Drag to pan · Scroll to zoom</span>
    {data.nodes.length > renderLimit && (!focus || !reach) && <span className="graph-cap">Showing {points.length} of {data.nodes.length} nodes · search to inspect the rest</span>}
  </div>
}
