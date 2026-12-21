import type { Node, Repository } from './model'

export const colors = ['#af92ff', '#60e5ff', '#ffad85', '#f18bff', '#70a9ff']
const anchors = [
  [-.49, -.34, -.21], [.33, -.51, .12], [.73, .04, -.13], [.15, .48, .28], [-.65, .27, .05],
]

type Star = { file: Node; color: string; x: number; y: number; z: number }
export type Orbit = { stars: Star[]; paths: [number, number][]; total: number }

// Aggregate symbol-level calls and imports to file pairs. Config files and docs
// still have an orbit in projects without a Python graph.
export function orbitFor(repo: Repository, selected?: Node): Orbit {
  const files = repo.nodes.filter(node => node.kind === 'file' || node.kind === 'config')
  const paths = new Map(repo.nodes.map(node => [node.id, node.path]))
  const neighbors = new Map(files.map(node => [node.path, new Set<string>()]))
  for (const edge of repo.edges) {
    if (edge.kind === 'contains') continue
    const from = paths.get(edge.source)
    const to = paths.get(edge.target)
    if (!from || !to || from === to || !neighbors.has(from) || !neighbors.has(to)) continue
    neighbors.get(from)?.add(to)
    neighbors.get(to)?.add(from)
  }
  const score = (file: Node) => (neighbors.get(file.path)?.size ?? 0) * 10
    + (file.language === 'Markdown' || file.kind === 'config' ? 0 : 2)
    + (file.name === 'README.md' ? 1 : 0)
  const ranked = files.sort((a,b) => score(b) - score(a) || a.path.localeCompare(b.path))
  const shown = ranked.slice(0, 150)
  const focus = selected?.path && ranked.find(node => node.path === selected.path)
  if (focus && !shown.includes(focus)) shown[shown.length - 1] = focus
  const indices = new Map(shown.map((file, index) => [file.path, index]))
  const links: [number, number][] = []
  const stars = shown.map((file, index) => {
    neighbors.get(file.path)?.forEach(path => {
      const other = indices.get(path)
      if (other !== undefined && other > index) links.push([index, other])
    })
    const t = index * 2.399963
    const radius = .28 + .61 * Math.sqrt(Math.max(0, index - 4) / Math.max(1, shown.length - 5))
    const [x, y, z] = anchors[index] ?? [radius * Math.cos(t), radius * Math.sin(t) * .63, .35 * Math.sin(t * 3)]
    return { file, x, y, z, color: colors[index % colors.length] }
  })
  return { stars, paths: links, total: files.length }
}

export function randomSequence(seed: number) {
  return () => {
    seed = Math.imul(1664525, seed) + 1013904223 | 0
    return (seed >>> 0) / 4294967296
  }
}

const tau = Math.PI * 2
type Context = CanvasRenderingContext2D

function glow(ctx: Context, x: number, y: number, radius: number, color: string, alpha: number) {
  const light = ctx.createRadialGradient(x, y, 0, x, y, radius)
  light.addColorStop(0, color)
  light.addColorStop(1, color + '00')
  ctx.globalAlpha = alpha
  ctx.fillStyle = light
  ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius)
}

// Pre-render the dust disk once. Its light is accumulated from four irregular
// arms so the animation only needs one texture and a small moving star field.
let dust: HTMLCanvasElement | undefined
function makeDustDisk() {
  if (dust) return dust
  const texture = document.createElement('canvas')
  texture.width = texture.height = 1600
  const ctx = texture.getContext('2d')!
  const random = randomSequence(713)
  const gaussian = () => random() + random() + random() + random() - 2
  ctx.translate(800, 800)
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < 58000; i++) {
    const r = Math.pow(random(), 1.34)
    const arm = i % 4
    const a = arm * Math.PI / 2 + 4.6 * Math.sqrt(r) + .08 * Math.sin(r * 20 + arm)
    const spread = (i % 3 ? .12 : .34) * (r + .12)
    const d = (r + gaussian() * spread) * 595
    const theta = a + gaussian() * (i % 5 ? .14 : .75)
    const x = Math.cos(theta) * d
    const y = Math.sin(theta) * d
    const color = arm === 1 ? '#428aff' : arm === 3 ? '#e262fc' : '#865aff'
    const opacity = (1 - r * r) * (arm % 2 ? .56 : .88)
    if (i % 12 === 0) glow(ctx, x, y, 12 + random() * 84, color, opacity * .064)
    if (i % 14 === 0) glow(ctx, x, y, 3 + random() * 9, color, opacity * .55)
    ctx.globalAlpha = opacity * (.14 + random() * .86)
    ctx.fillStyle = i % 3 === 0 ? '#f1e5ff' : color
    const size = .5 + Math.pow(random(), 5) * 3.8
    ctx.fillRect(x, y, size, size * 1.45)
  }
  dust = texture
  return texture
}

function point(ctx: Context, x: number, y: number, radius: number, color: string, alpha = 1) {
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, tau)
  ctx.fill()
}

export function paintSpace(ctx: Context, scale: number, time: number, angle: number, tilt: number) {
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  const random = randomSequence(352)
  ctx.rotate(-.39)
  glow(ctx, 0, 0, scale * .98, '#4527af', .27)
  glow(ctx, -scale * .48, -scale * .12, scale * .62, '#412a9e', .16)
  glow(ctx, scale * .53, .08 * scale, scale * .49, '#2038aa', .16)
  ctx.save()
  ctx.scale(1, tilt)
  ctx.rotate(angle + .7 + time * .019)
  const size = scale * 1.58
  ctx.drawImage(makeDustDisk(), -size, -size, size * 2, size * 2)
  ctx.restore()
  // Stars sit above and below the tilted disk. Their depth controls parallax.
  for (let i = 0; i < 940; i++) {
    const t = random() * tau + angle + time * .012
    const r = Math.pow(random(), .83) * 1.22
    const z = (random() - .5) * random() * .64
    const x = Math.cos(t) * r * scale
    const y = (Math.sin(t) * r * tilt + z) * scale
    const mag = Math.pow(random(), 5)
    const alpha = (.42 + .25 * Math.sin(time * 1.4 + i)) * Math.min(1, 2.3 - r * 1.85)
    const color = i % 4 ? '#b097ff' : '#6fb9ff'
    if (mag > .82) glow(ctx, x, y, 6, color, alpha * .62)
    point(ctx, x, y, .42 + mag * 1.15, mag > .72 ? '#f9fbff' : color, alpha)
  }
  // Fine orbital tracks and moving points give depth cues while dragging.
  for (let i = 0; i < 6; i++) {
    const rx = scale * [.44, .66, .875, .93, 1.115, 1.204][i]
    const ry = rx * tilt * [.96, .86, 1, 1, .75, .76][i]
    const color = i % 2 ? '#aca0ff' : '#8478fa'
    ctx.save()
    ctx.rotate(i === 1 ? .6 : i * -.018)
    ctx.beginPath()
    ctx.ellipse(0, 0, rx, ry, 0, 0, tau)
    ctx.lineWidth = .85
    ctx.globalAlpha = i === 2 ? .44 : .24
    ctx.strokeStyle = color
    if (i === 5 || i === 3) ctx.setLineDash([1.5, 6])
    ctx.stroke()
    for (let j = 0; j < 3; j++) {
      const t = i * 1.39 + j * 2.19 + time * (.09 + .013 * i) + angle
      const x = Math.cos(t) * rx
      const y = Math.sin(t) * ry
      glow(ctx, x, y, 10, color, .45)
      point(ctx, x, y, j ? 1.65 : 2.8, color)
      point(ctx, x, y, 1.1, '#ffffff')
    }
    ctx.restore()
  }
  glow(ctx, 0, 0, scale * .49, '#813bfc', .54)
  glow(ctx, 0, 0, scale * .28, '#8c64ff', .8)
  ctx.restore()
}

export function paintFiles(ctx: Context, orbit: Orbit, scale: number, angle: number, tilt: number,
  focus: string, labels: HTMLCollection, width: number, height: number) {
  const points = orbit.stars.map(({ x, y, z, file, color }, i) => {
    const rx = x * Math.cos(angle) - y * Math.sin(angle)
    const ry = x * Math.sin(angle) + y * Math.cos(angle)
    const dy = ry * (tilt + .45) + z * (.55 - tilt)
    const limit = Math.max(20, height / 2 - 20)
    return { x: scale * rx, y: Math.max(-limit, Math.min(limit, scale * dy)), color, active: file.path === focus, primary: i < 5 }
  })
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  for (const [from, to] of orbit.paths) {
    const a = points[from], b = points[to]
    const highlight = a.active || b.active
    if (!highlight && orbit.paths.length > 300 && from >= 5) continue
    ctx.globalAlpha = highlight ? .83 : focus ? .065 : a.primary && b.primary ? .32 : .16
    ctx.strokeStyle = a.color
    ctx.lineWidth = highlight ? 1.6 : .85
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.quadraticCurveTo((a.x + b.x) * .37, (a.y + b.y) * .37, b.x, b.y)
    ctx.stroke()
  }
  for (const [i, p] of points.entries()) {
    const { x, y, active, color, primary } = p
    const label = labels[i] as HTMLElement
    if (label) {
      const px = Math.max(0, Math.min(width, x + width / 2))
      const py = Math.max(0, Math.min(height, y + height / 2))
      const offset = (y < -10 && py >= 45) || py > height - 45 ? -29 : 29
      label.style.transform = 'translate(' + px + 'px,' + py + 'px)'
      label.style.setProperty('--dy', offset + 'px')
      label.style.setProperty('--dx', Math.max(0, 62 - px) - Math.max(0, px - width + 62) + 'px')
    }
    if (primary || active) {
      const size = active ? 8 : 5
      ctx.beginPath()
      ctx.arc(x, y, size + 5, 0, tau)
      ctx.strokeStyle = color
      ctx.globalAlpha = .55
      ctx.lineWidth = 1
      ctx.stroke()
      glow(ctx, x, y, 32, color, .38)
      glow(ctx, x, y, 14, color, .7)
      point(ctx, x, y, size, color)
      point(ctx, x, y, size * .62, '#fff')
    } else {
      glow(ctx, x, y, 10, color, .64)
      point(ctx, x, y, 2.9, color)
    }
  }
  ctx.restore()
}
