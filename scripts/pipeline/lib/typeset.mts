// Pages in the King Fahd Complex font of a reading, for the readings whose print files are not available.
// The words, the pages and the end of each line come from the Word file of the Complex (see word.mts).
// Surah names and basmala lines are drawings, the same in all King Fahd prints, so they come from the pages of
// another reading. Needs hb-shape (HarfBuzz), which places the letters and the vowel signs as the font defines.

import { spawnSync } from 'node:child_process'
import { VERB, type Mark, type Page, type Rect, type Shape } from '../../../src/mushaf/page-format.ts'
import { TrueType } from './truetype.mts'
import type { Book, Token } from './word.mts'

const POINTS = [1, 1, 2, 3, 0]
const INK = 0x231f20 // the text color of the other King Fahd pages

// The grid of the Hafs pages, in page units.
const WIDTH = 345
const HEIGHT = 550
const LINES = 15
const PITCH = 35.8
const FIRST_BASELINE = 31.8
const TEXT_WIDTH = 328
const ABOVE = 27 // a verse area reaches from here over the baseline to the next line
const OPENING_BOX = { x: 0, y: -111.75, width: 236, height: 376.25 }
const OPENING_BASELINES = [-48, 37, 66, 94.5, 123.5, 151.5, 180, 208.5]

type Glyph = { g: number; cl: number; dx: number; dy: number; ax: number; ay: number }
type Contour = { verbs: number[]; points: number[]; left: number; right: number; top: number; bottom: number }

export function contoursOf({ verbs, points }: { verbs: ArrayLike<number>; points: ArrayLike<number> }): Contour[] {
  const found: Contour[] = []
  let i = 0
  for (let v = 0; v < verbs.length; v++) {
    if (verbs[v] === VERB.move) found.push({ verbs: [], points: [], left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity })
    const c = found[found.length - 1]
    c.verbs.push(verbs[v])
    for (let k = 0; k < POINTS[verbs[v]]; k++, i += 2) {
      c.points.push(points[i], points[i + 1])
      c.left = Math.min(c.left, points[i])
      c.right = Math.max(c.right, points[i])
      c.top = Math.min(c.top, points[i + 1])
      c.bottom = Math.max(c.bottom, points[i + 1])
    }
  }
  return found
}

const SIZE = 20.5 // letter size in page units
const OPENING_SIZE = 18.5
const OPENING_WIDTH = 230
const FULL = 316 // a printed line with this ink width fills the page
const GAP = 2 // smallest space between words, besides the space that the letters have
const WIDEST = 7 // largest space between words of a centered line
const TUCK = -2 // space between words of the fullest lines
const NARROWEST = 0.86 // letters of a full line get narrower up to here before the space gets smaller than GAP
const CLOSEST = 1.3 // ink of two words is never closer
const BANDS = 64 // height of a line in steps of one unit, for the distance between words

type Word = { token: Token; bar: Contour | undefined; width: number; left: Float64Array; right: Float64Array; contours: Contour[] }
type Placed = { word: Word; x: number }
export type Layout = { headings: Map<string, Shape[]>; lines: { width: number; middle: number }[][] }

export class Typesetter {
  private type: TrueType
  private font: string
  private layout: Layout
  private ornamentKey = ''
  ornament: Shape[] = []

  constructor(font: string, bytes: Uint8Array, layout: Layout) {
    this.font = font
    this.type = new TrueType(bytes)
    this.layout = layout
  }

  private shape(lines: string[]): Glyph[][] {
    const options = ['--direction=rtl', '--script=arab', '--language=ar', '--output-format=json', '--no-glyph-names']
    const run = spawnSync('hb-shape', [this.font, ...options], { input: lines.join('\n'), maxBuffer: 1 << 30 })
    if (run.status !== 0) throw new Error(`hb-shape: ${run.error?.message ?? run.stderr}`)
    const shaped = run.stdout.toString().trim().split('\n').map((l) => JSON.parse(l) as Glyph[])
    if (shaped.length !== lines.length) throw new Error('hb-shape gave another number of lines')
    if (shaped.some((l) => l.some((g) => g.g === 0))) throw new Error('The font has no glyph for a character')
    return shaped
  }

  // The font draws the ornament and the number as one glyph. The app draws the ornament in the marker color.
  private marker(contours: Contour[], size: number): Contour[] {
    const scale = this.type.unitsPerEm / size
    const isDigit = (c: Contour) => -c.bottom * scale > 150 && -c.top * scale < 760
    const own = contours.filter((c) => !isDigit(c))
    const key = own.map((c) => c.points.map((n) => (n * scale).toFixed(0)).join()).sort().join('|')
    if (this.ornamentKey === '') {
      this.ornamentKey = key
      // In font units, because the page precision is too small for the fine lines.
      const points = own.flatMap((c) => c.points.map((n) => n * scale))
      this.ornament = [{ color: INK, evenOdd: false, verbs: Uint8Array.from(own.flatMap((c) => c.verbs)), points: Float32Array.from(points) }]
    }
    if (own.length !== 6 || key !== this.ornamentKey) throw new Error('A verse marker has another ornament')
    return contours.filter(isDigit)
  }

  private word(token: Token, glyphs: Glyph[], size: number): Word {
    const scale = size / this.type.unitsPerEm
    const contours: Contour[] = []
    let pen = 0
    for (const g of glyphs) {
      const { verbs, points } = this.type.outline(g.g)
      contours.push(...contoursOf({ verbs, points: points.map((n, i) => (i % 2 === 0 ? (pen + g.dx + n) * scale : -(g.dy + n) * scale)) }))
      pen += g.ax
    }
    const left = new Float64Array(BANDS).fill(Infinity)
    const right = new Float64Array(BANDS).fill(-Infinity)
    const mark = (x: number, y: number) => {
      const at = Math.round(y) + BANDS / 2
      if (at < 1 || at >= BANDS - 1) throw new Error(`${token.text} is too high or too low`)
      for (let b = at - 1; b <= at + 1; b++) {
        left[b] = Math.min(left[b], x)
        right[b] = Math.max(right[b], x)
      }
    }
    const letters = contours.filter((c) => !isBar(c))
    for (const c of letters) walk(c, mark)
    return { token, bar: contours.find(isBar), width: pen * scale, left, right, contours: letters }
  }

  // The outline of each word at its own width, for the tests. The line over the words of a prostration is included.
  outlines(texts: string[]): { text: string; size: number; width: number; shape: Shape }[] {
    const shaped = this.shape(texts)
    return texts.map((text, i) => {
      const { width, contours, bar } = this.word({ text, verse: 0, number: false }, shaped[i], SIZE)
      const all = bar ? [...contours, bar] : contours
      const shape = { color: INK, evenOdd: false, verbs: Uint8Array.from(all.flatMap((c) => c.verbs)), points: Float32Array.from(all.flatMap((c) => c.points)) }
      return { text, size: SIZE, width, shape }
    })
  }

  // Words of one line from left to right. The text goes from right to left.
  private words(tokens: Token[], glyphs: Glyph[], size: number): Word[] {
    const starts: number[] = []
    let length = 0
    for (const t of tokens) {
      starts.push(length)
      length += [...t.text].length + 1
    }
    const groups = tokens.map((): Glyph[] => [])
    for (const g of glyphs) {
      const at = starts.findLastIndex((s) => s <= g.cl)
      if (g.cl === starts[at] + [...tokens[at].text].length) continue // the space after the word
      groups[at].push(g)
    }
    return tokens.map((t, i) => this.word(t, groups[i], size)).reverse()
  }

  // Places the words so that they fill the width. narrow is the width of the letters, 1 is their own width.
  private justify(words: Word[], width: number, limit: number): { narrow: number; placed: Placed[]; total: number } {
    const sum = (gap: number, narrow: number) => {
      const placed: Placed[] = []
      let x = 0
      words.forEach((word, i) => {
        const scale = word.token.number ? 1 : narrow
        if (i > 0) {
          const before = words[i - 1]
          const start = placed[i - 1].x
          const own = before.token.number ? 1 : narrow
          let closest = -Infinity
          for (let b = 0; b < BANDS; b++) closest = Math.max(closest, start + before.right[b] * own - word.left[b] * scale)
          x = Math.max(start + before.width * own + gap, closest + CLOSEST)
        }
        placed.push({ word, x })
      })
      const last = words[words.length - 1]
      return { narrow, placed, total: x + last.width * (last.token.number ? 1 : narrow) }
    }
    const solve = (low: number, high: number, f: (n: number) => ReturnType<typeof sum>) => {
      for (let i = 0; i < 40; i++) {
        const middle = (low + high) / 2
        if (f(middle).total > width) high = middle
        else low = middle
      }
      return f(low)
    }
    // A line that is not full in the print keeps its printed width, as far as the words allow.
    if (width < limit) {
      const [least, most] = [sum(GAP, 1), sum(WIDEST, 1)]
      if (least.total >= width && least.total <= limit) return least
      if (most.total <= width) return most
    }
    if (sum(GAP, 1).total <= width) return solve(GAP, 100, (gap) => sum(gap, 1))
    if (sum(GAP, NARROWEST).total <= width) return solve(NARROWEST, 1, (narrow) => sum(GAP, narrow))
    if (sum(TUCK, NARROWEST).total <= width) return solve(TUCK, GAP, (gap) => sum(gap, NARROWEST))
    return solve(0.5, NARROWEST, (narrow) => sum(TUCK, narrow))
  }

  pages({ pages: lines, verses }: Book): Page[] {
    const texts = lines.flat().flatMap((l) => (l.kind === 'text' ? [l.tokens.map((t) => t.text).join(' ')] : []))
    const shaped = this.shape(texts)
    let next = 0
    return lines.map((page, p): Page => {
      const opening = p < 2
      const size = opening ? OPENING_SIZE : SIZE
      const limit = opening ? OPENING_WIDTH : TEXT_WIDTH
      const box = opening ? OPENING_BOX : { x: 0, y: 0, width: WIDTH, height: HEIGHT }
      const text = { verbs: [] as number[], points: [] as number[] }
      const shapes: Shape[] = []
      const marks: Mark[] = []
      const areas = new Map<number, Rect[]>()
      page.forEach((line, i) => {
        const base = opening ? OPENING_BASELINES[i] : FIRST_BASELINE + PITCH * i
        if (line.kind !== 'text') {
          // The basmala of surah 95 has the shadda in every print. Al-Susi has it in more surahs.
          const art = this.layout.headings.get(`${line.kind} ${line.kind === 'basmala' && line.joined ? 95 : line.surah}`)
          if (!art) throw new Error(`No drawing for the ${line.kind} line of surah ${line.surah}`)
          shapes.push(...art.map((s) => ({ ...s, points: s.points.map((n, k) => n + (k % 2 === 0 ? box.x + box.width / 2 : base)) })))
          return
        }
        const words = this.words(line.tokens, shaped[next++], size)
        const last = line.tokens[line.tokens.length - 1]
        const printed = this.layout.lines[p][i]
        const set = this.justify(words, Math.min(printed.width, limit), limit)
        if (set.total > limit + 0.01) throw new Error(`Page ${p + 1}, line ${i + 1} is too long`)
        const middle = printed.width < limit ? printed.middle : box.x + box.width / 2
        const left = middle - set.total / 2
        let right = middle + set.total / 2 + 3
        const close = (verse: number, x: number) => {
          areas.set(verse, [...(areas.get(verse) ?? []), { left: x, top: base - ABOVE, right, bottom: base - ABOVE + PITCH }])
          right = x
        }
        for (const { word, x } of set.placed.toReversed()) {
          // Very narrow letters also get a little lower, so that they keep their shape.
          const scale = word.token.number ? 1 : set.narrow
          const height = (1 + scale) / 2
          let contours = word.contours
          if (word.token.number) {
            contours = this.marker(contours, size)
            marks.push({ x: left + x, y: base, scaleX: size / this.type.unitsPerEm, scaleY: size / this.type.unitsPerEm })
            close(word.token.verse, left + x - 1)
          }
          for (const c of contours) {
            for (const v of c.verbs) text.verbs.push(v)
            c.points.forEach((n, k) => text.points.push(k % 2 === 0 ? left + x + n * scale : base + n * height))
          }
        }
        // The line over the words of a prostration is a part of each word in the font, longer than the word.
        // The print has one line from the first word to the last one.
        for (let k = 0; k < set.placed.length; k++) {
          const bar = set.placed[k].word.bar
          if (!bar) continue
          const from = left + set.placed[k].x + inkLeft(set.placed[k].word) * set.narrow
          while (set.placed[k + 1]?.word.bar) k++
          const to = left + set.placed[k].x + inkRight(set.placed[k].word) * set.narrow
          const height = (1 + set.narrow) / 2
          const [top, bottom] = [base + bar.top * height, base + bar.bottom * height]
          text.verbs.push(VERB.move, VERB.line, VERB.line, VERB.line, VERB.close)
          text.points.push(from, top, from, bottom, to, bottom, to, top)
        }
        if (!last.number) close(last.verse, left - 3)
      })
      shapes.push({ color: INK, evenOdd: false, verbs: Uint8Array.from(text.verbs), points: Float32Array.from(text.points) })
      return { box, shapes, marks, areas: [...areas].map(([at, rects]) => ({ surah: verses[at].surah, ayah: verses[at].ayah, rects })) }
    })
  }
}

const inkLeft = (w: Word) => Math.min(...w.contours.map((c) => c.left))
const inkRight = (w: Word) => Math.max(...w.contours.map((c) => c.right))
const isBar = (c: Contour) => c.bottom - c.top < 1.5 && c.right - c.left > 8 && c.bottom < -15

// Calls mark for points along the outline, close enough to touch every band.
function walk({ verbs, points }: Contour, mark: (x: number, y: number) => void) {
  let i = 0
  let x = 0
  let y = 0
  for (const verb of verbs) {
    if (verb === VERB.close) continue
    const n = POINTS[verb] * 2
    const p = points.slice(i, i + n)
    i += n
    const [endX, endY] = [p[n - 2], p[n - 1]]
    if (verb === VERB.cubic) throw new Error('A TrueType font has no cubic curves')
    const steps = verb === VERB.move ? 1 : Math.ceil(Math.abs(endY - y) + (verb === VERB.quad ? Math.abs(p[1] - y) + 2 : 0)) + 1
    for (let k = 1; k <= steps; k++) {
      const t = k / steps
      if (verb === VERB.quad) mark((1 - t) ** 2 * x + 2 * t * (1 - t) * p[0] + t * t * endX, (1 - t) ** 2 * y + 2 * t * (1 - t) * p[1] + t * t * endY)
      else if (verb === VERB.line) mark(x + t * (endX - x), y + t * (endY - y))
      else mark(endX, endY)
    }
    x = endX
    y = endY
  }
}

const baselinesOf = (p: number) => (p < 2 ? OPENING_BASELINES : Array.from({ length: LINES }, (_, i) => FIRST_BASELINE + PITCH * i))

// What the pages of a printed reading give: the drawings of the surah names and basmala lines, with x 0 in the middle
// and y 0 on the baseline, and the ink width of each line. All King Fahd prints have the same lines.
export function readLayout(pages: Page[], ornament: Shape[]): Layout {
  const headings = new Map<string, Shape[]>()
  const own = ornament.flatMap((s) => contoursOf(s))
  const ornamentLeft = Math.min(...own.map((c) => c.left))
  const ornamentRight = Math.max(...own.map((c) => c.right))
  const lines = pages.map((page, p) => {
    const baselines = baselinesOf(p)
    const contours = page.shapes.map((shape) => ({ shape, contours: contoursOf(shape) }))
    const lineOf = (y: number) => baselines.findIndex((base, i) => y > base - (base - (baselines[i - 1] ?? base - PITCH)) * 0.72 && y < base + ((baselines[i + 1] ?? base + PITCH) - base) * 0.28)
    const pick = (line: number) =>
      contours.flatMap(({ shape, contours }): Shape[] => {
        const own = contours.filter((c) => lineOf((c.top + c.bottom) / 2) === line)
        return own.length === 0 ? [] : [{ ...shape, verbs: Uint8Array.from(own.flatMap((c) => c.verbs)), points: Float32Array.from(own.flatMap((c) => c.points)) }]
      })
    for (const area of page.areas.filter((a) => a.ayah === 1)) {
      const top = Math.min(...area.rects.map((r) => r.top))
      const first = baselines.findIndex((b) => Math.abs(b - ABOVE - top) < PITCH / 2)
      const kinds = area.surah === 9 || (area.surah === 1 && first === 1) ? ['surah'] : ['surah', 'basmala']
      if (first < kinds.length) throw new Error(`Surah ${area.surah} starts on line ${first + 1}`)
      kinds.forEach((kind, k) => {
        const line = first - kinds.length + k
        const art = pick(line)
        const all = art.flatMap((s) => contoursOf(s))
        const middle = (Math.min(...all.map((c) => c.left)) + Math.max(...all.map((c) => c.right))) / 2
        headings.set(`${kind} ${area.surah}`, art.map((s) => ({ ...s, points: s.points.map((n, i) => n - (i % 2 === 0 ? middle : baselines[line])) })))
      })
    }
    const left = baselines.map(() => Infinity)
    const right = baselines.map(() => -Infinity)
    const mark = (line: number, from: number, to: number) => {
      if (line < 0) return
      left[line] = Math.min(left[line], from)
      right[line] = Math.max(right[line], to)
    }
    for (const c of contours.flatMap((s) => s.contours)) mark(lineOf((c.top + c.bottom) / 2), c.left, c.right)
    for (const m of page.marks) {
      // The place of the number inside the ornament gives the line, because the ornament has another origin per print.
      const top = Math.min(...own.map((c) => c.top)) * m.scaleY + m.y
      const bottom = Math.max(...own.map((c) => c.bottom)) * m.scaleY + m.y
      mark(lineOf((top + bottom) / 2), ornamentLeft * m.scaleX + m.x, ornamentRight * m.scaleX + m.x)
    }
    const shift = (p < 2 ? OPENING_BOX.x + OPENING_BOX.width / 2 : WIDTH / 2) - (page.box.x + page.box.width / 2)
    return baselines.map((_, i) => {
      const width = right[i] - left[i]
      return { width: p >= 2 && width >= FULL ? TEXT_WIDTH : width, middle: (left[i] + right[i]) / 2 + shift }
    })
  })
  return { headings, lines }
}
