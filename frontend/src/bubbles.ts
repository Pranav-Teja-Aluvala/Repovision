import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from 'd3-force'
import type { Kind, Node, Repository } from './model'

export const defaults = {
  labels: 'Auto', color: 'File', steps: 0, size: 100, spacing: 100, arrows: false, files: false, packages: false,
}
export function initialOptions(repo: Repository) {
  return { ...defaults, files: repo.nodes.length > 180 }
}
export type Options = typeof defaults
export type Bubble = Node & { radius: number; degree: number; group: string; hub: boolean }
type Connection = { source: string; target: string; kind: string; count: number }
export const cap = 380

export function bubbleNetwork(data: Repository, visible: Set<Kind>, relations: boolean, files: boolean, root: string, steps: number, packages: boolean) {
  const byId = new Map(data.nodes.map(n => [n.id, n]))
  const fileOf = (id: string) => {
    const path = 'file:' + byId.get(id)?.path
    return byId.has(path) ? path : id
  }
  const center = files ? fileOf(root) : root
  const allowed = new Set(data.nodes.filter(n => visible.has(n.kind)
    && (n.kind !== 'external' || (packages && !files)) && (!files || fileOf(n.id) === n.id)).map(n => n.id))
  const unique = new Map<string, Connection>()
  const adjacent = new Map<string, Set<string>>()
  for (const id of allowed) adjacent.set(id, new Set())
  for (const edge of data.edges) {
    if (!relations && edge.kind !== 'contains') continue
    const a = files ? fileOf(edge.source) : edge.source
    const b = files ? fileOf(edge.target) : edge.target
    if (a === b || !allowed.has(a) || !allowed.has(b)) continue
    const key = JSON.stringify([a, b])
    const previous = unique.get(key)
    if (previous) previous.count++
    else unique.set(key, { source: a, target: b, kind: edge.kind, count: 1 })
    adjacent.get(a)!.add(b)
    adjacent.get(b)!.add(a)
  }
  // Breadth first, before limiting the view, so search can reach any indexed symbol.
  const distance = new Map<string, number>()
  const parents = new Map<string, string>()
  if (allowed.has(center)) distance.set(center, 0)
  for (const [id, depth] of distance) {
    if (depth >= steps) continue
    for (const other of adjacent.get(id)!) if (!distance.has(other)) {
      distance.set(other, depth + 1)
      parents.set(other, id)
    }
  }
  const degree = (id: string) => adjacent.get(id)?.size ?? 0
  const rank = (id: string) => {
    if (distance.has(id)) return distance.get(id)! - 10
    const node = byId.get(id)!
    if (node.kind === 'repository') return 0
    if (node.kind === 'directory') return 1
    if (fileOf(id) === id) return 2
    return 3
  }
  const candidates = [...(steps ? distance.keys() : allowed)]
  if (candidates.length > cap) candidates.sort((a,b) => rank(a) - rank(b) || degree(b) - degree(a))
  const ids = new Set(candidates.slice(0, cap))
  const points = data.nodes.filter(node => ids.has(node.id)).map(({ id }) => {
    const node = byId.get(id)!
    const hub = fileOf(id) === id
    const radius = (node.kind === 'repository' ? 13 : hub ? 8 : 4) + Math.min(9, Math.sqrt(degree(id)) * 1.8)
    return { ...node, radius, hub, degree: degree(id), group: fileOf(id) }
  })
  const links = [...unique.values()].filter(link => ids.has(link.source) && ids.has(link.target))
  return { points, links, total: candidates.length, parents, center: steps ? center : '' }
}

export type Network = ReturnType<typeof bubbleNetwork>

// Trace the displayed graph in either direction, including file membership.
// A trace explains how items connect, independently of runtime call order.
export function shortestConnection(links: Connection[], start: string, end: string) {
  const neighbors = new Map<string, string[]>()
  for (const { source, target } of links) {
    if (!neighbors.has(source)) neighbors.set(source, [])
    if (!neighbors.has(target)) neighbors.set(target, [])
    neighbors.get(source)!.push(target)
    neighbors.get(target)!.push(source)
  }
  const parent = new Map([[start, start]])
  const queue = [start]
  for (const id of queue) {
    if (id === end) {
      const path = [end]
      while (path[0] !== start) path.unshift(parent.get(path[0])!)
      return path
    }
    for (const next of neighbors.get(id) ?? []) {
      if (parent.has(next)) continue
      parent.set(next, id)
      queue.push(next)
    }
  }
  return []
}

// Divide a ring into sectors, allocating extra angle for second-hop neighbors.
function neighborhood({ points, parents, center }: Network, ratio: number) {
  const positions = new Map([[center, { x: 0, y: 0 }]])
  const branches = new Map<string, string[]>()
  for (const { id } of points) if (parents.get(id) === center) branches.set(id, [])
  for (const { id } of points) branches.get(parents.get(id) ?? '')?.push(id)
  const weight = (children: string[]) => 1 + children.length * .45
  const units = [...branches.values()].reduce((sum, list) => sum + weight(list), 0)
  const r = Math.max(145, units * 12)
  const place = (id: string, angle: number, radius: number) => {
    positions.set(id, { x: radius * Math.cos(angle) * Math.sqrt(ratio), y: radius * Math.sin(angle) / Math.sqrt(ratio) })
  }
  let angle = -Math.PI / 2
  for (const [id, children] of branches) {
    const sector = 2 * Math.PI * weight(children) / units
    place(id, angle + sector / 2, r)
    children.forEach((child, i) => place(child, angle + sector * (i + .5) / children.length, r * 1.95))
    angle += sector
  }
  return positions
}

// Pack each file and its symbols as one force body. Aggregate cross-file links
// for positioning only. The renderer draws the actual endpoints.
export function arrange(network: Network, ratio: number) {
  if (network.center && network.points.length) return neighborhood(network, ratio)
  const groups = new Map<string, Bubble[]>()
  for (const point of network.points) {
    const members = groups.get(point.group) ?? []
    members.push(point)
    groups.set(point.group, members)
  }
  const bodies = [...groups].map(([id, members], index) => {
    const count = members.length - 1
    const radius = count ? 60 + 23 * Math.sqrt(count) : 38
    const angle = index * 2.39996
    const r = Math.sqrt(index) * 90
    return { id, members, radius, x: r * Math.cos(angle) * Math.sqrt(ratio), y: r * Math.sin(angle) / Math.sqrt(ratio) }
  })
  const owners = new Map(bodies.flatMap(group => group.members.map(p => [p.id, group] as const)))
  const links = new Map<string, { source: typeof bodies[number]; target: typeof bodies[number]; weight: number }>()
  for (const link of network.links) {
    const source = owners.get(link.source)!
    const target = owners.get(link.target)!
    if (source === target) continue
    const key = JSON.stringify([source.id, target.id])
    const previous = links.get(key)
    if (previous) previous.weight++
    else links.set(key, { source, target, weight: 1 })
  }
  type Body = typeof bodies[number]
  forceSimulation(bodies)
    .force('links', forceLink<Body, { source: Body; target: Body; weight: number }>([...links.values()])
      .distance(e => e.source.radius + e.target.radius + 20)
      .strength(e => e.source.id === 'repository' ? .36 : Math.min(.22, .048 * Math.sqrt(e.weight))))
    .force('charge', forceManyBody<Body>().strength(body => body.members.length === 1 ? -1200 : -1700))
    .force('x', forceX(0).strength(.055 / ratio))
    .force('y', forceY(0).strength(.055 * ratio))
    .force('clearance', forceCollide<Body>().radius(body => body.radius + 11).iterations(2))
    .stop().tick(bodies.length > 120 ? 85 : 150)

  const positions = new Map<string, { x: number; y: number }>()
  for (const [index, body] of bodies.entries()) {
    const members = [...body.members].sort((a, b) => Number(b.hub) - Number(a.hub) || b.degree - a.degree)
    const { x, y } = body
    positions.set(members[0].id, { x, y })
    const count = members.length - 1
    for (let i = 0; i < count; i++) {
      // Leave a gap below the hub for its file name.
      const angle = count <= 7 ? 2.45 + ((i + index) % count + .5) * 4.55 / count : index * 2.4 + i * 2.39996
      const r = count <= 7 ? 64 + (i % 3) * 9 : 32 + Math.sqrt(i + 1) * 23
      positions.set(members[i + 1].id, { x: x + r * Math.cos(angle), y: y + r * Math.sin(angle) })
    }
  }
  return positions
}

const colors = ['#5982ec', '#9471e3', '#26a49a', '#d77a48', '#d45d8c', '#508bae', '#879c45']
export function groupColor(id: string) {
  let hash = 0
  for (const c of id) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0
  const color = colors[(hash >>> 10) % colors.length]
  return 'light-dark(' + color + ',color-mix(in srgb,' + color + ' 75%,white))'
}
