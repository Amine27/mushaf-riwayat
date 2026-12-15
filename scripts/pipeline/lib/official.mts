import { unzipSync } from 'fflate'
import { VERB, type Mark, type Page, type Shape, type VerseArea } from '../../../src/mushaf/page-format.ts'
import { readFills } from './ai.mts'
import { touches } from './box.mts'
import type { ReadingId } from './readings.mts'

// One closed outline of a letter, a dot or a mark.
export type Outline = { left: number; right: number; top: number; bottom: number; area: number; nodes: number[] }

const STEPS = 8

// Outlines with their bounds and signed area. Curves become short lines, so two descriptions of one curve agree.
export function flatOutlines(shapes: Pick<Shape, 'verbs' | 'points'>[] | { verbs: number[]; points: number[] }[]): Outline[] {
  const found: Outline[] = []
  for (const { verbs, points } of shapes) {
    let o: Outline | null = null
    let twice = 0
    let [x, y, startX, startY, i] = [0, 0, 0, 0, 0]
    const line = (nx: number, ny: number) => {
      twice += x * ny - nx * y
      x = nx
      y = ny
      o!.left = Math.min(o!.left, x)
      o!.right = Math.max(o!.right, x)
      o!.top = Math.min(o!.top, y)
      o!.bottom = Math.max(o!.bottom, y)
    }
    const end = () => {
      if (!o) return
      twice += x * startY - startX * y
      o.area = twice / 2
      found.push(o)
      o = null
    }
    for (const verb of verbs) {
      if (verb === VERB.move) {
        end()
        twice = 0
        x = startX = points[i++]
        y = startY = points[i++]
        o = { left: x, right: x, top: y, bottom: y, area: 0, nodes: [x, y] }
        continue
      }
      if (!o) {
        // A path can continue after a close, from the start point.
        twice = 0
        x = startX
        y = startY
        o = { left: x, right: x, top: y, bottom: y, area: 0, nodes: [x, y] }
      }
      if (verb === VERB.close) {
        end()
        continue
      }
      const count = verb === VERB.cubic ? 3 : verb === VERB.quad ? 2 : 1
      const p = [x, y, ...points.slice(i, i + 2 * count)]
      i += 2 * count
      for (let s = 1; s <= (count === 1 ? 1 : STEPS); s++) {
        const t = count === 1 ? 1 : s / STEPS
        const u = 1 - t
        const at = (k: 0 | 1) =>
          count === 1 ? p[2 + k] : count === 2 ? u * u * p[k] + 2 * u * t * p[2 + k] + t * t * p[4 + k] : u * u * u * p[k] + 3 * u * u * t * p[2 + k] + 3 * u * t * t * p[4 + k] + t * t * t * p[6 + k]
        line(at(0), at(1))
      }
    }
    end()
  }
  return found.filter((o) => o.right - o.left > 0.02 || o.bottom - o.top > 0.02)
}

export type Placement = { scale: number; x: number; y: number }

export function place(outlines: Outline[], { scale, x, y }: Placement): Outline[] {
  // The official page has its zero point at the bottom, so top and bottom change places and the area changes sign.
  return outlines.map((o) => ({
    left: o.left * scale + x,
    right: o.right * scale + x,
    top: y - o.bottom * scale,
    bottom: y - o.top * scale,
    area: -o.area * scale * scale,
    nodes: o.nodes,
  }))
}

const median = (n: number[]) => [...n].sort((a, b) => a - b)[n.length >> 1]

// The position of our page on the official page. Outlines with a size that occurs once on both pages are the anchors.
export function findPlacement(official: Outline[], ours: Outline[], scale: number): Placement & { anchors: number } {
  const key = (w: number, h: number) => `${Math.round(w * 10)}|${Math.round(h * 10)}`
  const index = (list: Outline[], s: number) => {
    const map = new Map<string, Outline | null>()
    for (const o of list) {
      const k = key((o.right - o.left) * s, (o.bottom - o.top) * s)
      map.set(k, map.has(k) ? null : o)
    }
    return map
  }
  const a = index(official, scale)
  const b = index(ours, 1)
  const dx: number[] = []
  const dy: number[] = []
  for (const [k, o] of a) {
    const p = b.get(k)
    if (!o || !p || (p.right - p.left) * (p.bottom - p.top) < 20) continue
    dx.push(p.left - o.left * scale)
    dy.push(p.top + o.bottom * scale)
  }
  if (dx.length < 5) throw new Error(`Only ${dx.length} common outlines`)
  return { scale, x: median(dx), y: median(dy), anchors: dx.length }
}

const SHAPE = 0.16 // allowed area difference for each unit of width plus height

// Pairs the outlines one to one, the closest first. The rest is missing (only official) or extra (only ours).
export function match(official: Outline[], ours: Outline[], tolerance: number) {
  const CELL = 4
  const grid = new Map<string, Outline[]>()
  const cell = (n: number) => Math.floor(n / CELL)
  for (const o of ours) {
    const k = `${cell(o.left)}|${cell(o.top)}`
    grid.set(k, [...(grid.get(k) ?? []), o])
  }
  const used = new Set<Outline>()
  const missing: Outline[] = []
  let worst = 0
  for (const o of official) {
    let best: Outline | null = null
    let bestDistance = tolerance
    for (const cx of [cell(o.left - tolerance), cell(o.left + tolerance)]) {
      for (const cy of [cell(o.top - tolerance), cell(o.top + tolerance)]) {
        for (const p of grid.get(`${cx}|${cy}`) ?? []) {
          if (used.has(p)) continue
          const distance = Math.max(Math.abs(p.left - o.left), Math.abs(p.right - o.right), Math.abs(p.top - o.top), Math.abs(p.bottom - o.bottom))
          // The area tells apart two drawings with the same bounds.
          const edge = o.right - o.left + o.bottom - o.top
          if (distance <= bestDistance && Math.abs(Math.abs(p.area) - Math.abs(o.area)) <= SHAPE * edge) {
            best = p
            bestDistance = distance
          }
        }
      }
    }
    if (best) {
      used.add(best)
      worst = Math.max(worst, bestDistance)
    } else missing.push(o)
  }
  return { matched: used.size, worst, missing, extra: ours.filter((o) => !used.has(o)) }
}

// Finds and unpacks one page at a time, because a whole archive needs about 700 MB.
export function officialPages(zip: Uint8Array): (page: number) => Uint8Array | null {
  const names = new Map<number, string>()
  unzipSync(zip, {
    filter: ({ name }) => {
      const page = Number(/(?:^|\/)(\d{3})_[^/]*\.ai$/i.exec(name)?.[1])
      if (names.has(page)) throw new Error(`Two files for page ${page}`)
      if (page) names.set(page, name)
      return false
    },
  })
  return (page) => {
    const name = names.get(page)
    return name ? unzipSync(zip, { filter: (f) => f.name === name })[name] : null
  }
}

// Pages that the SVG source changed. npm run compare:official found them. Their letters come from the official file.
// The number is the top of the official page in our units.
export const FROM_PRINT: Partial<Record<ReadingId, Record<number, number>>> = {
  shubah: { 313: 640 }, // stretched by 4% in width
  duri: { 1: 482, 2: 482 }, // coarse outlines, up to a pixel off
}

export const PRINT_SCALE = 4 / 3 // our page units per PDF point

type Line = { scale: number; shift: number }

// The straight line that fits the pairs best.
function fit(pairs: [number, number][]): Line {
  const mean = (k: 0 | 1) => pairs.reduce((s, p) => s + p[k], 0) / pairs.length
  const [a, b] = [mean(0), mean(1)]
  const scale = pairs.reduce((s, p) => s + (p[0] - a) * (p[1] - b), 0) / pairs.reduce((s, p) => s + (p[0] - a) ** 2, 0)
  return { scale, shift: b - scale * a }
}

// Takes the letters from the official file, for a page that the SVG source changed. The verse markers and the verse
// areas stay ours and move to the place of the print. top is the top of the official page in our units.
export function fromPrint(ai: Uint8Array, source: { box: Page['box']; shapes: Shape[]; marks: Mark[] }, areas: VerseArea[], top: number) {
  const { fills, skipped } = readFills(ai)
  if (skipped.strokes + skipped.images > 0) throw new Error('The official page has parts that are not outlines')
  const black = fills.filter((f) => f.ink === 'black')
  const shapes: Shape[] = black.map((f) => ({
    color: 0x231f20,
    evenOdd: f.evenOdd,
    verbs: Uint8Array.from(f.verbs),
    points: Float32Array.from(f.points, (v, i) => (i % 2 === 0 ? v * PRINT_SCALE : top - v * PRINT_SCALE)),
  }))

  // The largest letters have different sizes, so their order gives the pairs.
  const size = (o: Outline) => (o.right - o.left) * (o.bottom - o.top)
  const largest = (list: Outline[]) => list.sort((a, b) => size(b) - size(a)).slice(0, 400)
  const print = largest(flatOutlines(shapes))
  const ours = largest(flatOutlines(source.shapes))
  const ratio = (pick: (o: Outline) => number) => median(Array.from({ length: 10 }, (_, i) => pick(print[i]) / pick(ours[i])))
  const [rx, ry] = [ratio((o) => o.right - o.left), ratio((o) => o.bottom - o.top)]
  const key = (o: Outline, w: number, h: number) => `${Math.round((o.right - o.left) * w * 5)}|${Math.round((o.bottom - o.top) * h * 5)}`
  const once = (list: Outline[], w: number, h: number) => {
    const map = new Map<string, Outline | null>()
    for (const o of list) map.set(key(o, w, h), map.has(key(o, w, h)) ? null : o)
    return map
  }
  const target = once(print, 1, 1)
  const pairs: [Outline, Outline][] = []
  for (const [k, o] of once(ours, rx, ry)) {
    const p = target.get(k)
    if (o && p) pairs.push([o, p])
  }
  const solve = (list: typeof pairs) => ({
    x: fit(list.flatMap(([o, p]) => [[o.left, p.left], [o.right, p.right]] as [number, number][])),
    y: fit(list.flatMap(([o, p]) => [[o.top, p.top], [o.bottom, p.bottom]] as [number, number][])),
  })
  // Wrong pairs are far from the median shift. They go out before the final fit.
  const dx = median(pairs.map(([o, p]) => p.left - o.left * rx))
  const dy = median(pairs.map(([o, p]) => p.top - o.top * ry))
  const good = pairs.filter(([o, p]) => Math.abs(p.left - o.left * rx - dx) < 2 && Math.abs(p.top - o.top * ry - dy) < 2)
  if (good.length < 10) throw new Error(`Only ${good.length} letters fix the place of the page`)
  const { x, y } = solve(good)
  const error = Math.max(...good.map(([o, p]) => Math.max(Math.abs(o.left * x.scale + x.shift - p.left), Math.abs(o.top * y.scale + y.shift - p.top))))
  if (error > 0.5) throw new Error(`The letters fit only to ${error.toFixed(2)} units`)

  const mx = (v: number) => v * x.scale + x.shift
  const my = (v: number) => v * y.scale + y.shift
  const box = { x: mx(source.box.x), y: my(source.box.y), width: source.box.width * x.scale, height: source.box.height * y.scale }
  const inside = shapes.filter((s) => flatOutlines([s]).some((o) => touches(o, box)))
  return {
    box: { ...source.box, x: box.x + (box.width - source.box.width) / 2, y: box.y + (box.height - source.box.height) / 2 },
    shapes: inside,
    marks: source.marks.map((m) => ({ x: mx(m.x), y: my(m.y), scaleX: m.scaleX * x.scale, scaleY: m.scaleY * y.scale })),
    areas: areas.map((a) => ({ ...a, rects: a.rects.map((r) => ({ left: mx(r.left), right: mx(r.right), top: my(r.top), bottom: my(r.bottom) })) })),
    scale: { x: x.scale, y: y.scale },
  }
}
