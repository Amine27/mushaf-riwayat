// The compact page format. One file holds the 604 pages of one reading.
// This module has no React Native or Node import, because the pipeline writes the
// format and the app reads it.
//
// File:  "QMP1", u16 page count, u16 units per page unit, u32 ornament length,
//        u32 offset[page count + 1], ornament blob, page blobs.
// Blob:  raw deflate of the streams described in PageWriter and readPage.
// Every point is an absolute integer before delta coding, so rounding never adds up.

import { deflateSync, inflateSync } from 'fflate'

export const MAGIC = 'QMP1'
export const UNITS = 32

export const VERB = { move: 0, line: 1, quad: 2, cubic: 3, close: 4 } as const
const POINTS = [1, 1, 2, 3, 0]

export type Shape = {
  color: number // 0xRRGGBB
  evenOdd: boolean
  verbs: Uint8Array
  points: Float32Array // x, y pairs in page units
}

// A verse marker: the shared ornament, moved and scaled.
export type Mark = { x: number; y: number; scaleX: number; scaleY: number }

export type Rect = { left: number; top: number; right: number; bottom: number }
export type VerseArea = { surah: number; ayah: number; rects: Rect[] }

export type Page = {
  box: { x: number; y: number; width: number; height: number }
  shapes: Shape[]
  marks: Mark[]
  areas: VerseArea[]
}

export type Header = { pageCount: number; units: number; offsets: number[]; ornament: { start: number; end: number } }

export const headerSize = (pageCount: number) => 12 + 4 * (pageCount + 1)

class Writer {
  private buffer = new Uint8Array(1 << 16)
  length = 0
  byte(value: number) {
    if (this.length === this.buffer.length) {
      const next = new Uint8Array(this.buffer.length * 2)
      next.set(this.buffer)
      this.buffer = next
    }
    this.buffer[this.length++] = value
  }
  uint(value: number) {
    if (!Number.isInteger(value) || value < 0) throw new Error(`Not an unsigned integer: ${value}`)
    while (value > 127) {
      this.byte((value % 128) | 128)
      value = Math.floor(value / 128)
    }
    this.byte(value)
  }
  int(value: number) {
    this.uint(value < 0 ? -2 * value - 1 : 2 * value)
  }
  done() {
    return this.buffer.slice(0, this.length)
  }
}

class Reader {
  private at = 0
  private bytes: Uint8Array
  constructor(bytes: Uint8Array) {
    this.bytes = bytes
  }
  byte() {
    return this.bytes[this.at++]
  }
  uint() {
    let value = 0
    let scale = 1
    for (;;) {
      const b = this.bytes[this.at++]
      if (b < 128) return value + b * scale
      value += (b - 128) * scale
      scale *= 128
    }
  }
  int() {
    const v = this.uint()
    return v % 2 === 1 ? -(v + 1) / 2 : v / 2
  }
  take(length: number) {
    const part = this.bytes.subarray(this.at, this.at + length)
    this.at += length
    return part
  }
}

const SCALE = 1e6

function writeShapes(out: Writer, shapes: Shape[]) {
  out.uint(shapes.length)
  for (const s of shapes) {
    out.uint(s.color)
    out.byte(s.evenOdd ? 1 : 0)
    out.uint(s.verbs.length)
    out.uint(s.points.length)
    for (const v of s.verbs) out.byte(v)
  }
  // X and Y deltas go to the stream in two passes, because they compress better apart.
  for (const axis of [0, 1]) {
    let previous = 0
    for (const s of shapes) {
      for (let i = axis; i < s.points.length; i += 2) {
        const value = Math.round(s.points[i] * UNITS)
        out.int(value - previous)
        previous = value
      }
    }
  }
}

function readShapes(input: Reader): Shape[] {
  const shapes: Shape[] = []
  const count = input.uint()
  for (let i = 0; i < count; i++) {
    const color = input.uint()
    const evenOdd = input.byte() === 1
    const verbCount = input.uint()
    const points = new Float32Array(input.uint())
    shapes.push({ color, evenOdd, verbs: input.take(verbCount), points })
  }
  for (const axis of [0, 1]) {
    let previous = 0
    for (const s of shapes) {
      for (let i = axis; i < s.points.length; i += 2) {
        previous += input.int()
        s.points[i] = previous / UNITS
      }
    }
  }
  return shapes
}

export function encodeShapes(shapes: Shape[]): Uint8Array {
  const out = new Writer()
  writeShapes(out, shapes)
  return deflateSync(out.done(), { level: 9, mem: 12 })
}

export function decodeShapes(blob: Uint8Array): Shape[] {
  return readShapes(new Reader(inflateSync(blob)))
}

export function encodePage(page: Page): Uint8Array {
  const out = new Writer()
  const unit = (n: number) => Math.round(n * UNITS)
  for (const n of [page.box.x, page.box.y, page.box.width, page.box.height]) out.int(unit(n))
  out.uint(page.areas.length)
  for (const a of page.areas) {
    out.uint(a.surah)
    out.uint(a.ayah)
    out.uint(a.rects.length)
    for (const r of a.rects) for (const n of [r.left, r.top, r.right, r.bottom]) out.int(unit(n))
  }
  out.uint(page.marks.length)
  for (const m of page.marks) {
    out.int(unit(m.x))
    out.int(unit(m.y))
    out.int(Math.round(m.scaleX * SCALE))
    out.int(Math.round(m.scaleY * SCALE))
  }
  writeShapes(out, page.shapes)
  return deflateSync(out.done(), { level: 9, mem: 12 })
}

export function decodePage(blob: Uint8Array): Page {
  const input = new Reader(inflateSync(blob))
  const unit = () => input.int() / UNITS
  const box = { x: unit(), y: unit(), width: unit(), height: unit() }
  const areas: VerseArea[] = []
  for (let n = input.uint(); n > 0; n--) {
    const area: VerseArea = { surah: input.uint(), ayah: input.uint(), rects: [] }
    for (let k = input.uint(); k > 0; k--) area.rects.push({ left: unit(), top: unit(), right: unit(), bottom: unit() })
    areas.push(area)
  }
  const marks: Mark[] = []
  for (let n = input.uint(); n > 0; n--) {
    marks.push({ x: unit(), y: unit(), scaleX: input.int() / SCALE, scaleY: input.int() / SCALE })
  }
  return { box, areas, marks, shapes: readShapes(input) }
}

export function encodeFile(ornament: Uint8Array, pages: Uint8Array[]): Uint8Array {
  const start = headerSize(pages.length)
  const total = start + ornament.length + pages.reduce((sum, p) => sum + p.length, 0)
  const file = new Uint8Array(total)
  const view = new DataView(file.buffer)
  for (let i = 0; i < 4; i++) file[i] = MAGIC.charCodeAt(i)
  view.setUint16(4, pages.length, true)
  view.setUint16(6, UNITS, true)
  view.setUint32(8, ornament.length, true)
  file.set(ornament, start)
  let at = start + ornament.length
  pages.forEach((page, i) => {
    view.setUint32(12 + 4 * i, at, true)
    file.set(page, at)
    at += page.length
  })
  view.setUint32(12 + 4 * pages.length, at, true)
  return file
}

// Needs the first headerSize(page count) bytes of the file.
export function readHeader(bytes: Uint8Array): Header {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3])
  if (magic !== MAGIC) throw new Error(`Not a page file: ${magic}`)
  const pageCount = view.getUint16(4, true)
  const units = view.getUint16(6, true)
  if (units !== UNITS) throw new Error(`Page file uses ${units} units, expected ${UNITS}`)
  const start = headerSize(pageCount)
  const offsets: number[] = []
  for (let i = 0; i <= pageCount; i++) offsets.push(view.getUint32(12 + 4 * i, true))
  return { pageCount, units, offsets, ornament: { start, end: start + view.getUint32(8, true) } }
}

// SVG path data, used by the app to build a native path in one call and by the print tests.
export function pathData(shape: Shape): string {
  const p = shape.points
  const parts: string[] = []
  let i = 0
  for (const verb of shape.verbs) {
    const end = i + POINTS[verb] * 2
    let text = 'MLQCZ'[verb]
    for (; i < end; i++) text += (i % 2 === 0 ? ' ' : ',') + p[i]
    parts.push(text)
  }
  return parts.join('')
}
