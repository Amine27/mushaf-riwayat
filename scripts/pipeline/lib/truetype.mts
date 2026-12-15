// Letter outlines of TrueType and WOFF fonts. Only what the Islamweb pages need.

import { inflateSync } from 'node:zlib'
import { VERB } from '../../../src/mushaf/page-format.ts'

export type Outline = { verbs: number[]; points: number[] }

export class TrueType {
  readonly unitsPerEm: number
  private tables = new Map<string, DataView>()
  private longOffsets: boolean
  private wideGlyphs: number
  private characters: Map<number, number> | null = null

  constructor(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
    const woff = tag(0) === 'wOFF'
    const count = view.getUint16(woff ? 12 : 4)
    for (let i = 0; i < count; i++) {
      const at = woff ? 44 + 20 * i : 12 + 16 * i
      const offset = view.getUint32(at + (woff ? 4 : 8))
      const stored = view.getUint32(at + (woff ? 8 : 12))
      let data = bytes.subarray(offset, offset + stored)
      if (woff && stored < view.getUint32(at + 12)) data = inflateSync(data)
      this.tables.set(tag(at), new DataView(data.buffer, data.byteOffset, data.byteLength))
    }
    const head = this.table('head')
    this.unitsPerEm = head.getUint16(18)
    this.longOffsets = head.getInt16(50) === 1
    this.wideGlyphs = this.table('hhea').getUint16(34)
  }

  private table(name: string): DataView {
    const t = this.tables.get(name)
    if (!t) throw new Error(`The font has no ${name} table`)
    return t
  }

  advance(glyph: number): number {
    return this.table('hmtx').getUint16(4 * Math.min(glyph, this.wideGlyphs - 1))
  }

  private leftSide(glyph: number): number {
    const at = glyph < this.wideGlyphs ? 4 * glyph + 2 : 4 * this.wideGlyphs + 2 * (glyph - this.wideGlyphs)
    return this.table('hmtx').getInt16(at)
  }

  // Glyph of a Unicode character.
  glyphOf(code: number): number {
    this.characters ??= this.readCharacters()
    const glyph = this.characters.get(code)
    if (!glyph) throw new Error(`The font has no character ${code.toString(16)}`)
    return glyph
  }

  private readCharacters(): Map<number, number> {
    const cmap = this.table('cmap')
    const found = new Map<number, number>()
    let read = 0
    for (let i = 0; i < cmap.getUint16(2); i++) {
      const platform = cmap.getUint16(4 + 8 * i)
      const at = cmap.getUint32(8 + 8 * i)
      if (cmap.getUint16(at) !== 4 || (platform !== 0 && platform !== 3)) continue
      read++
      const segments = cmap.getUint16(at + 6) / 2
      for (let s = 0; s < segments; s++) {
        const end = cmap.getUint16(at + 14 + 2 * s)
        const start = cmap.getUint16(at + 16 + 2 * segments + 2 * s)
        const delta = cmap.getUint16(at + 16 + 4 * segments + 2 * s)
        const rangeAt = at + 16 + 6 * segments + 2 * s
        const range = cmap.getUint16(rangeAt)
        for (let c = start; c <= end && c !== 0xffff; c++) {
          let g = range === 0 ? c : cmap.getUint16(rangeAt + range + 2 * (c - start))
          if (g !== 0 || range === 0) g = (g + delta) & 0xffff
          if (g !== 0) found.set(c, g)
        }
      }
    }
    if (read === 0) throw new Error('The font has no readable character table')
    return found
  }

  // Outline in font units, with y up. The left edge is at the left side bearing of the glyph, which can
  // differ from the stored points: font programs move the points by this difference.
  outline(glyph: number): Outline {
    const out = this.contours(glyph, 0)
    if (out.points.length === 0) return out
    const [at] = this.place(glyph)
    const shift = this.leftSide(glyph) - this.table('glyf').getInt16(at + 2)
    return shift === 0 ? out : { ...out, points: out.points.map((n, i) => (i % 2 === 0 ? n + shift : n)) }
  }

  private place(glyph: number): [number, number] {
    const loca = this.table('loca')
    const offset = (g: number) => (this.longOffsets ? loca.getUint32(4 * g) : 2 * loca.getUint16(2 * g))
    return [offset(glyph), offset(glyph + 1)]
  }

  private contours(glyph: number, depth: number): Outline {
    if (depth > 4) throw new Error('A glyph refers to itself')
    const [at, end] = this.place(glyph)
    const out: Outline = { verbs: [], points: [] }
    if (at === end) return out
    const glyf = this.table('glyf')
    const contours = glyf.getInt16(at)
    if (contours < 0) return this.composite(at + 10, depth)

    const ends = Array.from({ length: contours }, (_, i) => glyf.getUint16(at + 10 + 2 * i))
    const total = contours === 0 ? 0 : ends[contours - 1] + 1
    let p = at + 10 + 2 * contours
    p += 2 + glyf.getUint16(p)
    const flags: number[] = []
    while (flags.length < total) {
      const flag = glyf.getUint8(p++)
      flags.push(flag)
      if (flag & 8) for (let n = glyf.getUint8(p++); n > 0; n--) flags.push(flag)
    }
    const axis = (short: number, same: number) => {
      let value = 0
      return flags.map((flag) => {
        if (flag & short) value += flag & same ? glyf.getUint8(p++) : -glyf.getUint8(p++)
        else if (!(flag & same)) {
          value += glyf.getInt16(p)
          p += 2
        }
        return value
      })
    }
    const xs = axis(2, 16)
    const ys = axis(4, 32)

    let first = 0
    for (const last of ends) {
      const n = last - first + 1
      const point = (i: number) => {
        const k = first + (((i % n) + n) % n)
        return { x: xs[k], y: ys[k], on: (flags[k] & 1) === 1 }
      }
      if (n >= 2) {
        // Two control points in a row have a hidden curve point in the middle.
        const middle = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
        let begin = 0
        while (begin < n && !point(begin).on) begin++
        const allOff = begin === n
        const start = allOff ? middle(point(-1), point(0)) : point(begin)
        out.verbs.push(VERB.move)
        out.points.push(start.x, start.y)
        const from = allOff ? 0 : begin + 1
        const steps = allOff ? n : n - 1
        for (let i = 0; i < steps; i++) {
          const a = point(from + i)
          if (a.on) {
            out.verbs.push(VERB.line)
            out.points.push(a.x, a.y)
            continue
          }
          const b = i === steps - 1 ? { ...start, on: true } : point(from + i + 1)
          const to = b.on ? b : middle(a, b)
          out.verbs.push(VERB.quad)
          out.points.push(a.x, a.y, to.x, to.y)
          if (b.on) i++
        }
        out.verbs.push(VERB.close)
      }
      first = last + 1
    }
    return out
  }

  private composite(start: number, depth: number): Outline {
    const glyf = this.table('glyf')
    const out: Outline = { verbs: [], points: [] }
    let p = start
    for (let more = true; more; ) {
      const flags = glyf.getUint16(p)
      const part = this.contours(glyf.getUint16(p + 2), depth + 1)
      p += 4
      if (!(flags & 2)) throw new Error('A glyph part is placed by point numbers')
      const [dx, dy] = flags & 1 ? [glyf.getInt16(p), glyf.getInt16(p + 2)] : [glyf.getInt8(p), glyf.getInt8(p + 1)]
      p += flags & 1 ? 4 : 2
      const f = () => {
        p += 2
        return glyf.getInt16(p - 2) / 16384
      }
      let m = [1, 0, 0, 1]
      if (flags & 8) m = [f(), 0, 0, 0].map((v, i, a) => (i === 3 ? a[0] : v))
      else if (flags & 0x40) m = [f(), 0, 0, f()]
      else if (flags & 0x80) m = [f(), f(), f(), f()]
      out.verbs.push(...part.verbs)
      for (let i = 0; i < part.points.length; i += 2) {
        const [x, y] = [part.points[i], part.points[i + 1]]
        out.points.push(m[0] * x + m[2] * y + dx, m[1] * x + m[3] * y + dy)
      }
      more = (flags & 0x20) !== 0
    }
    return out
  }
}
