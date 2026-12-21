import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { select } from 'd3-selection'
import { zoom, zoomIdentity, type ZoomBehavior } from 'd3-zoom'
import { drag } from 'd3-drag'
import { Minus, Plus, Scan } from 'lucide-react'
import { kinds, type Kind, type Repository } from './model'
import { arrange, bubbleNetwork, cap, groupColor, type Options } from './bubbles'

type Props = {
  data: Repository; visible: Set<Kind>; relations: boolean; options: Options
  selection: string; inspect: (id: string) => void; active: boolean; zoomTo: number
}
type XY = { x: number; y: number }
type Display = XY & { radius: number; id: string; name: string; priority: number }
const empty = new Map<string, XY>()

function labelPositions(points: Display[], w: number, h: number, mode: string, zoom: number) {
  const labels = new Map<string, number>()
  const occupied: { left: number; top: number; right: number; bottom: number }[] = []
  const sorted = points.filter(p => p.x > -40 && p.x < w + 40 && p.y > -40 && p.y < h + 40)
    .sort((a,b) => b.priority - a.priority)
  for (const node of sorted) {
    const important = node.priority >= 1000
    if (!important && (mode === 'Off' || (mode === 'Auto' && ((node.priority < 80 && zoom < 1.22 && points.length > 14) || labels.size > w * h / 27000)))) continue
    const half = node.name.length * 3.75 + 6
    const left = node.x - half, right = node.x + half
    for (const sign of [1, -1, 1.8, -1.8]) {
      const y = node.y + sign * (node.radius + 14)
      const top = y - 10, bottom = y + 10
      if (mode !== 'All' && !important && (
        left < 2 || right > w - 2 || top < 2 || bottom > h - 2 ||
        occupied.some(b => b.right > left && b.left < right && b.top < bottom && b.bottom > top) ||
        sorted.some(p => p.id !== node.id && p.x + p.radius > left && p.x - p.radius < right && Math.abs(p.y - y) < p.radius + 7 && (p.priority > 60 || node.priority < 80))
      )) continue
      labels.set(node.id, y - node.y + 4)
      occupied.push({ left, right, top, bottom })
      break
    }
  }
  return labels
}

export function BubbleMap({ data, visible, relations, options, selection, inspect, active, zoomTo }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const animation = useRef(0)
  const behavior = useRef<ZoomBehavior<SVGSVGElement, unknown>>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [transform, setTransform] = useState(zoomIdentity)
  const [hover, setHover] = useState('')
  const [dragging, setDragging] = useState('')
  const [offsets, setOffsets] = useState(empty)
  const { w, h } = size
  const portrait = w < h * .9
  const anchor = options.steps || data.nodes.length > cap ? selection : ''
  const network = useMemo(() => bubbleNetwork(data, visible, relations, options.files, anchor, options.steps, options.packages),
    [data, visible, relations, options.files, anchor, options.steps, options.packages])
  const layout = useMemo(() => arrange(network, portrait ? .46 : 1.54), [network, portrait])
  const center = options.files ? 'file:' + data.nodes.find(n => n.id === selection)?.path : selection
  const selected = options.files && !layout.has(center) ? selection : center
  const focus = dragging || hover || (active ? selected : '')
  const isolated = Boolean(hover || dragging || !options.steps)
  const neighbors = new Set<string>()
  const coords = layout.size ? [...layout.values()] : [{ x: 0, y: 0 }]
  const xs = coords.map(p => p.x), ys = coords.map(p => p.y)
  const left = options.steps ? -Math.max(...xs.map(Math.abs)) : Math.min(...xs)
  const top = options.steps ? -Math.max(...ys.map(Math.abs)) : Math.min(...ys)
  const dx = options.steps ? -2 * left : Math.max(...xs) - left
  const dy = options.steps ? -2 * top : Math.max(...ys) - top
  const fitScale = Math.max(.05, Math.min(1.42, (w - (portrait ? 92 : 154)) / (dx || 1), (h - 155) / (dy || 1)))
  const scale = fitScale * options.spacing / 100
  const stretchX = Math.max(1, Math.min(1.5, (w - 145) / ((dx || 1) * fitScale)))
  const stretchY = Math.max(1, Math.min(1.45, (h - 165) / ((dy || 1) * fitScale)))
  const area = useRef({ x: 1, y: 1 })
  const touching = Boolean(focus && layout.has(focus))
  if (touching) for (const edge of network.links) {
    if (edge.source === focus) neighbors.add(edge.target)
    if (edge.target === focus) neighbors.add(edge.source)
  }

  useLayoutEffect(() => {
    const element = svg.current!
    const view = select<SVGSVGElement, unknown>(element)
    const zoomer = zoom<SVGSVGElement, unknown>().scaleExtent([.25, 8])
      .on('start', event => { if (event.sourceEvent) cancelAnimationFrame(animation.current) })
      .on('zoom', event => setTransform(event.transform))
    behavior.current = zoomer
    view.call(zoomer).on('dblclick.zoom', null)
    const resize = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width && height) setSize({ w: width, h: height })
    })
    resize.observe(element)
    return () => { cancelAnimationFrame(animation.current); resize.disconnect(); view.on('.zoom', null) }
  }, [])

  function moveTo(target: typeof zoomIdentity, animate = true) {
    const element = svg.current, controller = behavior.current
    if (!element || !controller) return
    cancelAnimationFrame(animation.current)
    const view = select(element)
    if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      view.call(controller.transform, target)
      return
    }
    const start = performance.now()
    function tick(now: number) {
      const t = 1 - (1 - Math.min(1, Math.max(0, now - start) / 240)) ** 3
      const mix = (a: number, b: number) => a + (b - a) * t
      const next = zoomIdentity.translate(mix(transform.x, target.x), mix(transform.y, target.y)).scale(mix(transform.k, target.k))
      view.call(controller!.transform, next)
      if (t < 1) animation.current = requestAnimationFrame(tick)
    }
    animation.current = requestAnimationFrame(tick)
  }
  function fit(animate = true) {
    const k = Math.min(1, 100 / options.spacing)
    moveTo(zoomIdentity.translate(w / 2, h / 2).scale(k).translate(-w / 2, -h / 2), animate)
  }
  function magnify(step: number) {
    const k = Math.max(.25, Math.min(8, transform.k * step))
    moveTo(zoomIdentity.translate(w / 2, h / 2).scale(k).translate(-transform.invertX(w / 2), -transform.invertY(h / 2)))
  }
  useLayoutEffect(() => { setOffsets(empty); setHover('') }, [layout])
  useLayoutEffect(() => { fit(false) }, [layout, w, h])
  useLayoutEffect(() => { area.current = { x: scale * stretchX * transform.k, y: scale * stretchY * transform.k } }, [scale, stretchX, stretchY, transform.k])

  const display = network.points.map(point => {
    const p = layout.get(point.id)!
    const offset = offsets.get(point.id)
    const baseX = w / 2 + (p.x + (offset?.x ?? 0) - left - dx / 2) * scale * stretchX
    const baseY = h / 2 + (p.y + (offset?.y ?? 0) - top - dy / 2) * scale * stretchY
    const radius = Math.max(3.2, Math.min(34, point.radius * Math.pow(fitScale * transform.k, .58))) * options.size / 100
    const priority = point.id === focus ? 1000 : (neighbors.has(point.id) ? 250 : 0) + (point.kind === 'repository' ? 160 : point.hub ? 80 : 0) + Math.min(60, point.degree)
    const name = point.kind === 'directory' ? point.name.slice(0, 21) + '/' : point.name.length > 22 && point.id !== focus ? point.name.slice(0, 19) + '…' : point.name.slice(0, 48)
    const color = options.color === 'Type' ? kinds[point.kind].color : point.kind === 'repository' ? 'var(--ink)'
      : point.kind === 'external' ? 'var(--muted)' : groupColor(point.group)
    return { ...point, name, fullName: point.name, baseX, baseY, x: transform.applyX(baseX), y: transform.applyY(baseY), priority, radius, color }
  })
  const byId = new Map(display.map(p => [p.id, p]))
  const labels = labelPositions(display, w, h, options.labels, transform.k)
  const previousZoom = useRef(0)
  useLayoutEffect(() => {
    if (!zoomTo || previousZoom.current === zoomTo || !svg.current || !behavior.current || !w) return
    // Wait for the sidebar to finish changing the canvas width before centering.
    if (svg.current.clientWidth !== Math.round(w)) return
    previousZoom.current = zoomTo
    const point = byId.get(selected)
    if (point && !options.steps) moveTo(zoomIdentity.translate(w / 2, h / 2)
      .scale(Math.max(1.4, Math.min(3, 1 / fitScale))).translate(-point.baseX, -point.baseY))
  }, [zoomTo, selected, w, h])

  useLayoutEffect(() => {
    const groups = select(svg.current!).selectAll<SVGGElement, unknown>('.bubble')
    const handler = drag<SVGGElement, unknown>().clickDistance(4)
      .on('start', function() { cancelAnimationFrame(animation.current); setDragging(this.dataset.id!) })
      .on('drag', function(event) {
        const id = this.dataset.id!
        const delta = area.current
        const moved = network.points.filter(p => p.id === id || (!network.center && p.group === id))
        setOffsets(old => {
          const next = new Map(old)
          for (const p of moved) {
            const prior = old.get(p.id) ?? { x: 0, y: 0 }
            next.set(p.id, { x: prior.x + event.dx / delta.x, y: prior.y + event.dy / delta.y })
          }
          return next
        })
      })
      .on('end', () => setDragging(''))
    groups.call(handler)
    return () => { groups.on('.drag', null) }
  }, [network])

  const count = (options.files ? 'Files only · ' : '') + display.length + (network.total > cap ? ' of ' + network.total : '') + ' nodes · ' + network.links.length + ' links'
  return <div className="graph-view bubble-map">
    <svg ref={svg} className="graph-svg" aria-label="Repository connections" role="group"
      style={{ opacity: w ? 1 : 0 }} onMouseLeave={() => setHover('')}>
      <defs>
        <marker id="bubble-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M0 0 7 3.5 0 7Z" fill="context-stroke"/>
        </marker>
      </defs>
      <g className="bubble-lines" aria-hidden="true">
        {network.links.map(edge => {
          const a = byId.get(edge.source)!, b = byId.get(edge.target)!
          const lit = a.id === focus || b.id === focus
          const distance = Math.hypot(b.x - a.x, b.y - a.y) || 1
          const from = (a.radius + 1) / distance, to = (b.radius + 2) / distance
          if (from + to >= 1) return null
          return <line key={JSON.stringify([a.id,b.id])} x1={a.x + (b.x - a.x) * from} y1={a.y + (b.y - a.y) * from}
            x2={b.x - (b.x - a.x) * to} y2={b.y - (b.y - a.y) * to}
            stroke={lit ? 'var(--accent)' : a.group === b.group ? a.color : 'var(--wire)'}
            strokeWidth={lit ? 1.9 : a.group === b.group ? 1.5 : 1.1}
            opacity={lit ? .92 : touching && isolated ? .13 : a.group === b.group ? .57 : .52}
            className={lit && edge.kind !== 'contains' ? 'moving-link' : undefined}
            markerEnd={options.arrows ? 'url(#bubble-arrow)' : undefined}/>
        })}
      </g>
      {display.map(p => {
        const lit = p.id === focus
        return <g key={p.id} role="button" aria-label={p.fullName + ' ' + kinds[p.kind].label} aria-pressed={active && p.id === selected}
          className={'bubble graph-node' + (lit ? ' lit' : '') + (touching && isolated && !lit && !neighbors.has(p.id) ? ' faded' : '')}
          tabIndex={0} data-id={p.id} transform={'translate(' + p.x + ' ' + p.y + ')'}
          style={{ '--bubble': p.color } as CSSProperties} onMouseEnter={() => setHover(p.id)} onMouseLeave={() => setHover('')}
          onFocus={e => { if (e.currentTarget.matches(':focus-visible')) setHover(p.id) }}
          onBlur={() => setHover('')} onClick={() => inspect(p.id)}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inspect(p.id) } }}>
          <title>{p.qualified} · {p.degree} connections{p.path ? ' · ' + p.path : ''}</title>
          <circle fill="transparent" r={Math.max(12, p.radius + 4)}/>
          <g className="bubble-dot">
            {(lit || p.hub) && <circle r={p.radius + (lit ? 6 : 3)} fill="var(--bubble)" opacity={lit ? .2 : .1}/>}
            <circle r={p.radius} fill="var(--bubble)" stroke="var(--map-bg)" strokeWidth={1.6}/>
            {lit && <circle r={p.radius + 4} fill="none" stroke="var(--bubble)" strokeWidth="1.5"/>}
          </g>

        </g>
      })}
      <g className="bubble-labels" aria-hidden="true">
        {display.map(p => labels.has(p.id) && <text key={p.id} textAnchor="middle" onClick={() => inspect(p.id)} x={p.x} y={p.y + labels.get(p.id)!}
          opacity={touching && isolated && focus !== p.id && !neighbors.has(p.id) ? .24 : 1}
          className={p.hub || focus === p.id ? 'hub-name' : ''}>{p.name}</text>)}
      </g>
    </svg>
    {display.length === 0 && <div className="graph-empty">No matching nodes. Reset filters in Advanced.</div>}
    <span className="bubble-count" role="status">{options.steps > 0 && (options.steps === 1 ? 'One step · ' : 'Two steps · ')}{count}</span>
    <div className="graph-controls">
      <button className="icon-button" title="Zoom out" aria-label="Zoom out" onClick={() => magnify(.8)}><Minus size={16}/></button>
      <button className="icon-button zoom-fit" title="Fit graph" aria-label={'Fit graph, ' + Math.round(transform.k * 100) + '%'} onClick={() => {
        if (!offsets.size || !display.length) return fit()
        const x = display.map(p => p.baseX), y = display.map(p => p.baseY)
        const k = Math.max(.25, Math.min(1, (w - 120) / (Math.max(...x) - Math.min(...x) || 1), (h - 150) / (Math.max(...y) - Math.min(...y) || 1)))
        moveTo(zoomIdentity.translate(w / 2, h / 2).scale(k).translate(-(Math.min(...x) + Math.max(...x)) / 2, -(Math.min(...y) + Math.max(...y)) / 2))
      }}>{Math.round(transform.k * 100)}%</button>
      <button className="icon-button" title="Zoom in" aria-label="Zoom in" onClick={() => magnify(1.25)}><Plus size={16}/></button>
      <button className="icon-button" title="Reset positions and fit" aria-label="Reset positions and fit" onClick={() => { setOffsets(empty); fit() }}><Scan size={17}/></button>
    </div>
  </div>
}
