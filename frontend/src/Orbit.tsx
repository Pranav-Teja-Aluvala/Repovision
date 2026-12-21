import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { FileCode2, Pause, Play, Rotate3D, RotateCcw } from 'lucide-react'
import core from './assets/core.svg?no-inline'
import type { Node, Repository } from './model'
import { orbitFor, paintFiles, paintSpace } from './orbitRenderer'
import './orbit.css'

type Props = {
  repo?: Repository
  select: (file: Node) => void
  selected?: Node
  variant: 'welcome' | 'overview' | 'map'
  disabled?: boolean
}

const motionKey = 'repovision-motion-paused'
function initialPause() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true
  try { return sessionStorage.getItem(motionKey) === 'true' } catch { return false }
}

export function Orbit({ repo, select, selected, variant, disabled }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const files = useRef<HTMLCanvasElement>(null)
  const labels = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState('')
  const [paused, setPaused] = useState(initialPause)
  const [rotated, setRotated] = useState(false)
  const orbit = useMemo(() => repo ? orbitFor(repo, selected) : undefined, [repo, selected])
  const state = useRef({ angle: 0, tilt: .55, time: 0, drag: false, x: 0, y: 0 })
  const paint = useRef<() => void>(() => {})
  const updateFiles = useRef<() => void>(() => {})
  const focus = hover || selected?.path || ''
  const highlighted = useRef(focus)
  const map = variant === 'map'

  useEffect(() => {
    highlighted.current = focus
    updateFiles.current()
  }, [focus])

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    function change() { setPaused(preference.matches) }
    preference.addEventListener('change', change)
    return () => preference.removeEventListener('change', change)
  }, [])

  useEffect(() => {
    const element = canvas.current!
    const layer = files.current!
    const container = labels.current!
    const ctx = element.getContext('2d')
    const links = layer.getContext('2d')
    if (!ctx || !links) return
    const camera = state.current
    let frame = 0, previous = 0
    let visible = true
    let w = 0, h = 0, scale = 1
    function drawSky() {
      if (!ctx || !w || !h) return
      ctx.clearRect(-w, -h, w * 2, h * 2)
      paintSpace(ctx, scale, camera.time, camera.angle, camera.tilt)
    }
    // File positions and labels only change on input or resize.
    function drawFiles() {
      if (!links || !w || !h) return
      links.clearRect(-w, -h, w * 2, h * 2)
      if (orbit) paintFiles(links, orbit, scale, camera.angle, camera.tilt, highlighted.current, container.children, w, h)
    }
    function draw() {
      drawSky()
      drawFiles()
    }
    function tick(now: number) {
      if (now - previous >= 32) {
        camera.time += Math.min(60, now - previous) / 1000
        previous = now
        drawSky()
      }
      frame = requestAnimationFrame(tick)
    }
    function resume() {
      cancelAnimationFrame(frame)
      if (visible && !paused && !document.hidden) {
        previous = performance.now()
        frame = requestAnimationFrame(tick)
      }
    }
    function resize() {
      w = container.clientWidth
      h = container.clientHeight
      scale = Math.min(w / 2, h / 1.62)
      const dpr = Math.min(window.devicePixelRatio, 2, 1800 / Math.max(1, element.clientWidth))
      element.width = Math.round(element.clientWidth * dpr)
      element.height = Math.round(element.clientHeight * dpr)
      ctx!.setTransform(dpr, 0, 0, dpr, element.width / 2, element.height / 2)
      layer.width = Math.round(w * dpr)
      layer.height = Math.round(h * dpr)
      links!.setTransform(dpr, 0, 0, dpr, layer.width / 2, layer.height / 2)
      draw()
    }
    const observer = new ResizeObserver(resize)
    const intersection = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; resume() })
    observer.observe(container)
    intersection.observe(container)
    document.addEventListener('visibilitychange', resume)
    paint.current = draw
    updateFiles.current = drawFiles
    resize()
    resume()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      intersection.disconnect()
      document.removeEventListener('visibilitychange', resume)
    }
  }, [orbit, paused])

  function rotate(dx: number, dy: number) {
    const camera = state.current
    camera.angle += dx * .008
    camera.tilt = Math.max(.27, Math.min(.69, camera.tilt + dy * .0025))
    setRotated(true)
    paint.current()
  }
  function reset() {
    state.current.angle = 0
    state.current.tilt = .55
    setRotated(false)
    paint.current()
  }

  return <div className={'orbit orbit-' + variant + (paused ? ' still' : '')} aria-label="File orbit" role="group">
    <div className="orbit-stage" tabIndex={0} role="group" aria-label="Rotate the file orbit with the arrow keys. Press Home to reset."
      onKeyDown={event => {
        if (event.key === 'Home') reset()
        else if (event.key === 'ArrowLeft') rotate(-18, 0)
        else if (event.key === 'ArrowRight') rotate(18, 0)
        else if (event.key === 'ArrowUp') rotate(0, -20)
        else if (event.key === 'ArrowDown') rotate(0, 20)
        else return
        event.preventDefault()
      }}
      onPointerDown={event => {
        if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return
        event.currentTarget.setPointerCapture(event.pointerId)
        Object.assign(state.current, { drag: true, x: event.clientX, y: event.clientY })
      }}
      onPointerMove={event => {
        const camera = state.current
        if (!camera.drag || !event.currentTarget.hasPointerCapture(event.pointerId)) return
        rotate(event.clientX - camera.x, event.clientY - camera.y)
        camera.x = event.clientX
        camera.y = event.clientY
      }}
      onLostPointerCapture={() => { state.current.drag = false }}>
      <canvas ref={canvas} aria-hidden="true"/>
      <canvas ref={files} className="orbit-files" aria-hidden="true"/>
      <img className="orbit-core" src={core} alt="" draggable="false"/>
      <div ref={labels} className="orbit-labels">
        {orbit?.stars.map(({ file, color }, i) => {
          const primary = i < 5
          const highlighted = file.path === focus
          return <button type="button" key={file.id} className={'orbit-pin' + (primary ? ' key-file' : '') + (highlighted ? ' highlighted' : '')}
            aria-label={'Inspect ' + file.path} title={file.path} disabled={disabled} tabIndex={primary || file.path === selected?.path ? 0 : -1}
            style={{ '--pin': color } as CSSProperties}
            onFocus={() => setHover(file.path)} onBlur={() => setHover('')}
            onMouseEnter={() => setHover(file.path)} onMouseLeave={() => setHover('')}
            onClick={() => select(file)}>
            <span><FileCode2 size={14}/><b>{file.name}</b></span>
          </button>
        })}
      </div>
    </div>
    <div className="orbit-tools">
      {rotated ? <button onClick={reset} className="reset-orbit"><RotateCcw size={14}/> Reset view</button>
        : <span><Rotate3D size={16}/> Drag to rotate</span>}
      <button aria-label={paused ? 'Play animation' : 'Pause animation'} title={paused ? 'Play animation' : 'Pause animation'} onClick={() => {
        try { sessionStorage.setItem(motionKey, String(!paused)) } catch { /* Storage is optional. */ }
        setPaused(!paused)
      }}>
        {paused ? <Play size={12} fill="currentColor"/> : <Pause size={12} fill="currentColor"/>}
      </button>
    </div>
    {map && orbit && <p className="orbit-count">{orbit.stars.length} of {orbit.total} files · Select a file to inspect</p>}
  </div>
}
