// Reads the exact SVG subset that quran-svg uses, and throws on anything else.
// A silent skip can drop a letter or a mark, so there is no best effort here.

import { VERB, type Mark, type Page, type Shape } from '../../../src/mushaf/page-format.ts'

type Matrix = [number, number, number, number, number, number]
type Style = { fill: string | null; evenOdd: boolean | null }

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]
const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
]

const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi
const numbers = (text: string) => (text.match(NUMBER) ?? []).map(Number)

export function parseTransform(text: string): Matrix {
  let result = IDENTITY
  const rest = text.replace(/(\w+)\(([^)]*)\)/g, (_, name: string, args: string) => {
    const n = numbers(args)
    let next: Matrix
    if (name === 'matrix' && n.length === 6) next = n as Matrix
    else if (name === 'translate' && (n.length === 1 || n.length === 2)) next = [1, 0, 0, 1, n[0], n[1] ?? 0]
    else if (name === 'scale' && (n.length === 1 || n.length === 2)) next = [n[0], 0, 0, n[1] ?? n[0], 0, 0]
    else throw new Error(`Unsupported transform ${name}(${args})`)
    result = multiply(result, next)
    return ''
  })
  if (rest.trim() !== '') throw new Error(`Unsupported transform text: ${rest}`)
  return result
}

const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, Z: 0 }

// Path data to absolute verbs and points, with the transform applied.
export function parsePath(d: string, m: Matrix): { verbs: number[]; points: number[] } {
  const tokens = d.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?|[a-zA-Z]/gi) ?? []
  if (d.replace(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?|[a-zA-Z]|[\s,]/gi, '') !== '') throw new Error('Unreadable path data')
  const verbs: number[] = []
  const points: number[] = []
  const put = (x: number, y: number) => points.push(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5])
  let i = 0
  let command = ''
  let x = 0
  let y = 0
  let startX = 0
  let startY = 0
  let controlX = 0
  let controlY = 0
  let previous = ''
  let open = false
  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) command = tokens[i++]
    const kind = command.toUpperCase()
    const arity = ARITY[kind]
    if (arity === undefined) throw new Error(`Unsupported path command ${command}`)
    if (kind === 'Z') {
      verbs.push(VERB.close)
      x = startX
      y = startY
      open = false
      previous = 'Z'
      command = ''
      continue
    }
    const a = tokens.slice(i, i + arity).map(Number)
    if (a.length !== arity || a.some(Number.isNaN)) throw new Error(`Bad arguments for ${command}`)
    i += arity
    if (command !== kind) {
      if (kind === 'H') a[0] += x
      else if (kind === 'V') a[0] += y
      else for (let k = 0; k < arity; k += 2) {
        a[k] += x
        a[k + 1] += y
      }
    }
    if (kind === 'M') {
      verbs.push(VERB.move)
      put(a[0], a[1])
      startX = x = a[0]
      startY = y = a[1]
      open = true
      command = command === 'm' ? 'l' : 'L'
      previous = 'M'
      continue
    }
    if (!open) {
      verbs.push(VERB.move)
      put(startX, startY)
      open = true
    }
    if (kind === 'L' || kind === 'H' || kind === 'V') {
      if (kind === 'H') x = a[0]
      else if (kind === 'V') y = a[0]
      else [x, y] = a
      verbs.push(VERB.line)
      put(x, y)
    } else if (kind === 'Q') {
      verbs.push(VERB.quad)
      put(a[0], a[1])
      put(a[2], a[3])
      x = a[2]
      y = a[3]
    } else {
      const c =
        kind === 'C' ? a : [previous === 'C' ? 2 * x - controlX : x, previous === 'C' ? 2 * y - controlY : y, ...a]
      verbs.push(VERB.cubic)
      put(c[0], c[1])
      put(c[2], c[3])
      put(c[4], c[5])
      controlX = c[2]
      controlY = c[3]
      x = c[4]
      y = c[5]
    }
    previous = kind === 'S' ? 'C' : kind
  }
  return { verbs, points }
}

function readColor(value: string): number {
  const hex = value.trim().match(/^#([0-9a-f]{6})$/i)
  if (!hex) throw new Error(`Unsupported color ${value}`)
  return parseInt(hex[1], 16)
}

function readStyle(text: string): Style {
  const style: Style = { fill: null, evenOdd: null }
  for (const item of text.split(';').map((s) => s.trim()).filter(Boolean)) {
    const [name, value] = item.split(':').map((s) => s.trim())
    if (name === 'fill') style.fill = value
    else if (name === 'fill-rule') style.evenOdd = value === 'evenodd'
    else if (name === 'clip-rule' || item === 'fill-opacity:1' || item === 'stroke:none') continue
    else if (name === 'enable-background') continue
    else throw new Error(`Unsupported style ${item}`)
  }
  return style
}

const KNOWN: Record<string, string[]> = {
  svg: ['xmlns', 'xmlns:ayah', 'version', 'viewBox', 'xml:space', 'id', 'x', 'y', 'style'],
  g: ['transform', 'id', 'class', 'ayah:x', 'ayah:y'],
  path: ['d', 'fill', 'fill-rule', 'clip-rule', 'id', 'style', 'class', 'transform'],
}

export type ParsedPage = { box: Page['box']; shapes: Shape[]; marks: Mark[]; ornament: string | null }

// ornamentPath is the marker drawing. Every page must use the same one.
export function parsePage(svg: string): ParsedPage {
  const text = svg.replace(/<\?xml[^>]*\?>/, '').replace(/<!--[\s\S]*?-->/g, '')
  const classes = new Map<string, Style>()
  const body = text.replace(/<style[^>]*>([\s\S]*?)<\/style>/g, (_, css: string) => {
    for (const rule of css.matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)) classes.set(rule[1], readStyle(rule[2]))
    return ''
  })

  const shapes: Shape[] = []
  const marks: Mark[] = []
  let ornament: string | null = null
  let box: Page['box'] | null = null
  const stack: { tag: string; matrix: Matrix; mark: boolean }[] = []
  const tagPattern = /<(\/?)([\w:]+)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g
  if (body.replace(tagPattern, '').trim() !== '') throw new Error('The page has text outside its tags')

  for (const [, closing, tag, rawAttributes, selfClosing] of body.matchAll(tagPattern)) {
    if (closing) {
      if (stack.pop()?.tag !== tag) throw new Error(`Unexpected </${tag}>`)
      continue
    }
    const attributes = new Map<string, string>()
    for (const a of rawAttributes.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attributes.set(a[1], a[2] ?? a[3])
    const parent = stack.at(-1) ?? { tag: '', matrix: IDENTITY, mark: false }
    const entry = { tag, matrix: parent.matrix, mark: parent.mark }
    if (attributes.get('class') !== 'ayahPolygon') {
      const known = KNOWN[tag]
      if (!known) throw new Error(`Unsupported tag <${tag}>`)
      for (const name of attributes.keys()) if (!known.includes(name)) throw new Error(`Unsupported attribute ${tag}@${name}`)
      const transform = attributes.get('transform')
      if (transform) entry.matrix = multiply(parent.matrix, parseTransform(transform))
      if (tag === 'svg') {
        const [x, y, width, height] = numbers(attributes.get('viewBox') ?? '')
        box = { x, y, width, height }
      }
      if (attributes.get('class') === 'ayah-mark-ornament') entry.mark = true
      if (tag === 'path') {
        const d = attributes.get('d')
        if (!d) throw new Error('A path has no data')
        if (entry.mark) {
          if (ornament !== null && ornament !== d) throw new Error('The page has two marker drawings')
          ornament = d
          const m = entry.matrix
          if (m[1] !== 0 || m[2] !== 0) throw new Error('A marker is rotated')
          marks.push({ x: m[4], y: m[5], scaleX: m[0], scaleY: m[3] })
        } else {
          const css = classes.get(attributes.get('class') ?? '')
          const inline = readStyle(attributes.get('style') ?? '')
          const fill = inline.fill ?? css?.fill ?? attributes.get('fill')
          const evenOdd = inline.evenOdd ?? css?.evenOdd ?? attributes.get('fill-rule') === 'evenodd'
          const { verbs, points } = parsePath(d, entry.matrix)
          shapes.push({ color: fill ? readColor(fill) : 0x000000, evenOdd, verbs: Uint8Array.from(verbs), points: Float32Array.from(points) })
        }
      }
    }
    if (!selfClosing) stack.push(entry)
  }
  if (stack.length > 0) throw new Error(`<${stack.at(-1)!.tag}> is not closed`)
  if (!box) throw new Error('The page has no viewBox')
  return { box, shapes, marks, ornament }
}

// Splits a verse area into rectangles, one or more per line of text. An area is a set of closed
// outlines with only horizontal and vertical sides. Pages 1 and 2 use a bare "x,y x,y" list.
export function parseRects(polygon: string) {
  const text = polygon.trim().startsWith('M')
    ? polygon
    : `M${numbers(polygon).map((n, i) => (i % 2 === 0 ? ` ${n}` : `,${n}`)).join('')}Z`
  const { verbs, points } = parsePath(text, IDENTITY)
  const outlines: [number, number][][] = []
  let at = 0
  for (const verb of verbs) {
    if (verb === VERB.close) continue
    if (verb === VERB.move) outlines.push([])
    else if (verb !== VERB.line) throw new Error('Verse area has a curve')
    outlines.at(-1)!.push([points[at++], points[at++]])
  }
  return outlines.flatMap(splitOutline)
}

// The areas of pages 1 and 2 are drawn by hand, so their corners are a little off. Values closer
// than this become equal. An area only decides which verse a tap selects.
const SNAP = 4

function snap(values: number[]): Map<number, number> {
  const result = new Map<number, number>()
  let base = NaN
  for (const v of [...new Set(values)].sort((a, b) => a - b)) {
    if (!(v - base <= SNAP)) base = v
    result.set(v, base)
  }
  return result
}

function splitOutline(corners: [number, number][]) {
  const snapX = snap(corners.map(([x]) => x))
  const snapY = snap(corners.map(([, y]) => y))
  const outline = corners.map(([x, y]): [number, number] => [snapX.get(x)!, snapY.get(y)!])
  const sides: { x: number; top: number; bottom: number }[] = []
  outline.forEach(([x, y], i) => {
    const [nextX, nextY] = outline[(i + 1) % outline.length]
    if (x !== nextX && y !== nextY) throw new Error(`Verse area has a slanted side at ${x},${y}`)
    if (y !== nextY) sides.push({ x, top: Math.min(y, nextY), bottom: Math.max(y, nextY) })
  })
  const levels = [...new Set(outline.map(([, y]) => y))].sort((a, b) => a - b)
  const rects: { left: number; top: number; right: number; bottom: number }[] = []
  for (let i = 0; i + 1 < levels.length; i++) {
    const [top, bottom] = [levels[i], levels[i + 1]]
    const xs = sides.filter((s) => s.top <= top && s.bottom >= bottom).map((s) => s.x).sort((a, b) => a - b)
    if (xs.length % 2 !== 0) throw new Error('Verse area is not closed')
    for (let k = 0; k < xs.length; k += 2) if (xs[k] < xs[k + 1]) rects.push({ left: xs[k], top, right: xs[k + 1], bottom })
  }
  return rects
}
