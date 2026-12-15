// Reads the filled outlines of an Adobe Illustrator file of the King Fahd Complex, through its PDF part.
// It stops on any drawing command that it does not know, so it cannot skip text without a message.

import { inflateSync } from 'node:zlib'
import { VERB } from '../../../src/mushaf/page-format.ts'

export type Ink = 'black' | 'white' | 'color'
export type Fill = { ink: Ink; paint: string; evenOdd: boolean; verbs: number[]; points: number[] }
type Matrix = [number, number, number, number, number, number]
type Value = number | string | Name | Value[] | Dict | Ref | null | boolean
type Dict = Map<string, Value>
class Name {
  text: string
  constructor(text: string) {
    this.text = text
  }
}
class Ref {
  id: number
  constructor(id: number) {
    this.id = id
  }
}
class Operator {
  text: string
  constructor(text: string) {
    this.text = text
  }
}

const SPACE = /[\s\0]/
const DELIMITER = /[\s\0()<>[\]{}/%]/

// Values and operators of PDF syntax. latin1 text keeps one character per byte.
class Lexer {
  at: number
  text: string
  constructor(text: string, at = 0) {
    this.text = text
    this.at = at
  }
  skip() {
    for (;;) {
      while (this.at < this.text.length && SPACE.test(this.text[this.at])) this.at++
      if (this.text[this.at] !== '%') return
      while (this.at < this.text.length && !/[\r\n]/.test(this.text[this.at])) this.at++
    }
  }
  next(): Value | Operator | undefined {
    this.skip()
    const { text } = this
    const c = text[this.at]
    if (c === undefined) return undefined
    if (c === '/') {
      const start = ++this.at
      while (this.at < text.length && !DELIMITER.test(text[this.at])) this.at++
      return new Name(text.slice(start, this.at))
    }
    if (c === '[') {
      this.at++
      return this.list(']')
    }
    if (c === '<' && text[this.at + 1] === '<') {
      this.at += 2
      const items = this.list('>>')
      const dict: Dict = new Map()
      for (let i = 0; i < items.length; i += 2) dict.set((items[i] as Name).text, items[i + 1])
      return dict
    }
    if (c === '<') {
      const end = text.indexOf('>', this.at)
      const hex = text.slice(this.at + 1, end)
      this.at = end + 1
      return hex
    }
    if (c === '(') {
      let depth = 0
      const start = this.at + 1
      for (; ; this.at++) {
        if (text[this.at] === '\\') this.at++
        else if (text[this.at] === '(') depth++
        else if (text[this.at] === ')' && --depth === 0) break
        else if (this.at >= text.length) throw new Error('Open string')
      }
      return text.slice(start, this.at++)
    }
    const start = this.at
    while (this.at < text.length && !DELIMITER.test(text[this.at])) this.at++
    if (this.at === start) throw new Error(`Unexpected ${JSON.stringify(text.slice(start, start + 20))}`)
    const word = text.slice(start, this.at)
    if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(word)) return Number(word)
    if (word === 'true' || word === 'false') return word === 'true'
    if (word === 'null') return null
    return new Operator(word)
  }
  private list(end: ']' | '>>'): Value[] {
    const items: Value[] = []
    for (;;) {
      this.skip()
      if (this.text.startsWith(end, this.at)) {
        this.at += end.length
        return items
      }
      const item = this.next()
      if (item === undefined) throw new Error('Open list')
      if (item instanceof Operator) {
        if (item.text !== 'R') throw new Error(`Operator ${item.text} in a list`)
        items.pop()
        items.push(new Ref(items.pop() as number))
      } else items.push(item)
    }
  }
}

class Pdf {
  text: string
  objects = new Map<number, { value: Value; stream: number }>()
  bytes: Uint8Array
  constructor(bytes: Uint8Array) {
    this.bytes = bytes
    this.text = Buffer.from(bytes).toString('latin1')
    const start = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(this.text.slice(-2048))
    if (!start) throw new Error('No PDF cross-reference')
    for (let at: number | undefined = Number(start[1]); at !== undefined; ) at = this.section(at)
  }
  private root: Ref | null = null

  // One cross-reference section: a table or a compressed stream. The newest section comes first.
  private section(at: number): number | undefined {
    let trailer: Dict
    if (this.text.startsWith('xref', at)) {
      const lexer = new Lexer(this.text, at + 4)
      for (;;) {
        const first = lexer.next()
        if (first instanceof Operator && first.text === 'trailer') break
        const count = lexer.next() as number
        for (let i = 0; i < count; i++) {
          const offset = lexer.next() as number
          lexer.next()
          if ((lexer.next() as Operator).text === 'n') this.add((first as number) + i, offset)
        }
      }
      trailer = lexer.next() as Dict
      if (trailer.has('XRefStm')) this.section(trailer.get('XRefStm') as number)
    } else {
      const { value, stream } = this.read(at)
      trailer = value as Dict
      const data = this.data({ value, stream })
      const w = trailer.get('W') as number[]
      const index = (trailer.get('Index') as number[] | undefined) ?? [0, trailer.get('Size') as number]
      let p = 0
      const field = (size: number, otherwise: number) => {
        if (size === 0) return otherwise
        let n = 0
        for (let i = 0; i < size; i++) n = n * 256 + data[p++]
        return n
      }
      const packed: [number, number][] = []
      for (let i = 0; i < index.length; i += 2) {
        for (let k = 0; k < index[i + 1]; k++) {
          const [type, a] = [field(w[0], 1), field(w[1], 0), field(w[2], 0)]
          if (type === 1) this.add(index[i] + k, a)
          else if (type === 2) packed.push([index[i] + k, a])
        }
      }
      for (const [id, container] of packed) if (!this.objects.has(id)) this.unpack(container)
    }
    this.root ??= trailer.get('Root') as Ref
    return trailer.get('Prev') as number | undefined
  }
  private add(id: number, offset: number) {
    if (!this.objects.has(id)) this.objects.set(id, this.read(offset))
  }
  private read(offset: number) {
    const lexer = new Lexer(this.text, offset)
    lexer.next()
    lexer.next()
    if ((lexer.next() as Operator)?.text !== 'obj') throw new Error(`No object at ${offset}`)
    const value = lexer.next() as Value
    lexer.skip()
    let stream = -1
    if (this.text.startsWith('stream', lexer.at)) {
      stream = lexer.at + 6
      if (this.text[stream] === '\r') stream++
      if (this.text[stream] === '\n') stream++
    }
    return { value, stream }
  }
  private unpack(container: number) {
    const object = this.objects.get(container)!
    const dict = object.value as Dict
    const text = Buffer.from(this.data(object)).toString('latin1')
    const head = new Lexer(text)
    const first = this.get(dict.get('First')) as number
    for (let i = 0; i < (this.get(dict.get('N')) as number); i++) {
      const id = head.next() as number
      const at = head.next() as number
      if (!this.objects.has(id)) this.objects.set(id, { value: new Lexer(text, first + at).next() as Value, stream: -1 })
    }
  }
  get(value: Value | undefined): Value | undefined {
    return value instanceof Ref ? this.objects.get(value.id)?.value : value
  }
  dict(value: Value | undefined): Dict {
    return (this.get(value) as Dict | undefined) ?? new Map()
  }
  data({ value, stream }: { value: Value; stream: number }): Uint8Array {
    const dict = value as Dict
    const raw = this.bytes.subarray(stream, stream + (this.get(dict.get('Length')) as number))
    let filter = this.get(dict.get('Filter'))
    if (Array.isArray(filter)) {
      if (filter.length > 1) throw new Error('Two stream filters')
      filter = filter[0]
    }
    if (!filter) return raw
    if ((filter as Name).text !== 'FlateDecode') throw new Error(`Stream filter ${(filter as Name).text}`)
    const bytes = inflateSync(raw)
    const parms = this.dict(dict.get('DecodeParms'))
    const predictor = (parms.get('Predictor') as number | undefined) ?? 1
    if (predictor === 1) return bytes
    if (predictor < 10) throw new Error(`Predictor ${predictor}`)
    return unpredict(bytes, (parms.get('Columns') as number | undefined) ?? 1)
  }
  page(): Dict {
    let node = this.dict(this.dict(this.root).get('Pages'))
    for (;;) {
      const kids = this.get(node.get('Kids')) as Value[] | undefined
      if (!kids) return node
      if (kids.length !== 1) throw new Error(`${kids.length} pages in one file`)
      const child = this.dict(kids[0])
      if (!child.has('Resources') && node.has('Resources')) child.set('Resources', node.get('Resources')!)
      node = child
    }
  }
}

// PNG row filters, one byte per sample. Only the cross-reference streams use them.
function unpredict(bytes: Uint8Array, columns: number): Uint8Array {
  const rows = bytes.length / (columns + 1)
  const out = new Uint8Array(rows * columns)
  for (let r = 0; r < rows; r++) {
    const type = bytes[r * (columns + 1)]
    for (let c = 0; c < columns; c++) {
      const value = bytes[r * (columns + 1) + 1 + c]
      const up = r > 0 ? out[(r - 1) * columns + c] : 0
      const left = c > 0 ? out[r * columns + c - 1] : 0
      if (type === 2) out[r * columns + c] = value + up
      else if (type === 1) out[r * columns + c] = value + left
      else if (type === 0) out[r * columns + c] = value
      else throw new Error(`Row filter ${type}`)
    }
  }
  return out
}

const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
]

// Commands that do not draw and do not move anything. The text settings are here, the text commands (BT, Tj) are not.
const NEUTRAL = new Set(['gs', 'BDC', 'BMC', 'EMC', 'MP', 'DP', 'W', 'W*', 'w', 'J', 'j', 'M', 'd', 'ri', 'i', 'CS', 'SCN', 'SC', 'G', 'RG', 'K', 'BX', 'EX', 'TL', 'Tc', 'Tw', 'Tz', 'Ts', 'Tr', 'Tf'])

export type Skipped = { strokes: number; images: number; shadings: number }

export function readFills(bytes: Uint8Array): { fills: Fill[]; skipped: Skipped } {
  const pdf = new Pdf(bytes)
  const page = pdf.page()
  const fills: Fill[] = []
  const skipped: Skipped = { strokes: 0, images: 0, shadings: 0 }

  const run = (text: string, resources: Dict, start: Matrix, inherited: string) => {
    const xobjects = pdf.dict(resources.get('XObject'))
    const spaces = pdf.dict(resources.get('ColorSpace'))
    const spaceName = (name: string): string => {
      const space = pdf.get(spaces.get(name))
      if (space instanceof Name) return space.text
      if (!Array.isArray(space)) return name
      const kind = (space[0] as Name).text
      return kind === 'Separation' ? `Separation ${(space[1] as Name).text}` : kind
    }
    let state = { m: start, paint: inherited, space: 'DeviceGray' }
    const stack: (typeof state)[] = []
    let verbs: number[] = []
    let points: number[] = []
    let x = 0
    let y = 0
    const put = (px: number, py: number) => {
      const { m } = state
      points.push(m[0] * px + m[2] * py + m[4], m[1] * px + m[3] * py + m[5])
      x = px
      y = py
    }
    const finish = (paint: boolean, evenOdd = false) => {
      if (paint && verbs.length > 0) fills.push({ ink: inkOf(state.paint), paint: state.paint, evenOdd, verbs, points })
      verbs = []
      points = []
    }
    const lexer = new Lexer(text)
    let args: Value[] = []
    for (let token = lexer.next(); token !== undefined; token = lexer.next()) {
      if (!(token instanceof Operator)) {
        args.push(token)
        continue
      }
      const n = args as number[]
      switch (token.text) {
        case 'q': stack.push({ ...state }); break
        case 'Q': state = stack.pop()!; break
        case 'cm': state.m = multiply(n as Matrix, state.m); break
        case 'm': verbs.push(VERB.move); put(n[0], n[1]); break
        case 'l': verbs.push(VERB.line); put(n[0], n[1]); break
        case 'c': verbs.push(VERB.cubic); put(n[0], n[1]); put(n[2], n[3]); put(n[4], n[5]); break
        case 'v': verbs.push(VERB.cubic); put(x, y); put(n[0], n[1]); put(n[2], n[3]); break
        case 'y': verbs.push(VERB.cubic); put(n[0], n[1]); put(n[2], n[3]); put(n[2], n[3]); break
        case 'h': verbs.push(VERB.close); break
        case 're': {
          const [rx, ry, w, h] = n
          verbs.push(VERB.move, VERB.line, VERB.line, VERB.line, VERB.close)
          put(rx, ry); put(rx + w, ry); put(rx + w, ry + h); put(rx, ry + h)
          break
        }
        case 'f': case 'F': finish(true); break
        case 'f*': finish(true, true); break
        case 'B': case 'b': skipped.strokes++; finish(true); break
        case 'B*': case 'b*': skipped.strokes++; finish(true, true); break
        case 'S': case 's': skipped.strokes++; finish(false); break
        case 'n': finish(false); break
        case 'cs': state.space = (args[0] as Name).text; state.paint = `${spaceName(state.space)} default`; break
        case 'k': state.paint = `DeviceCMYK ${n.join(' ')}`; break
        case 'g': state.paint = `DeviceGray ${n.join(' ')}`; break
        case 'rg': state.paint = `DeviceRGB ${n.join(' ')}`; break
        case 'sc': case 'scn': state.paint = `${spaceName(state.space)} ${args.map((a) => (a instanceof Name ? a.text : a)).join(' ')}`; break
        case 'sh': skipped.shadings++; break
        case 'Do': {
          const ref = xobjects.get((args[0] as Name).text) as Ref
          const object = pdf.objects.get(ref.id)!
          const dict = object.value as Dict
          const kind = (dict.get('Subtype') as Name).text
          if (kind === 'Image') skipped.images++
          else if (kind === 'Form') {
            const own = (pdf.get(dict.get('Matrix')) as Matrix | undefined) ?? [1, 0, 0, 1, 0, 0]
            const inner = dict.has('Resources') ? pdf.dict(dict.get('Resources')) : resources
            run(Buffer.from(pdf.data(object)).toString('latin1'), inner, multiply(own, state.m), state.paint)
          } else throw new Error(`XObject ${kind}`)
          break
        }
        default:
          if (!NEUTRAL.has(token.text)) throw new Error(`Unknown drawing command ${token.text}`)
      }
      args = []
    }
    if (verbs.length > 0) throw new Error('A path was not painted')
  }

  const contents = pdf.get(page.get('Contents'))
  const refs = (Array.isArray(contents) ? contents : [page.get('Contents')]) as Ref[]
  const text = refs.map((r) => Buffer.from(pdf.data(pdf.objects.get(r.id)!)).toString('latin1')).join('\n')
  run(text, pdf.dict(page.get('Resources')), [1, 0, 0, 1, 0, 0], 'DeviceGray 0')
  return { fills, skipped }
}

function inkOf(paint: string): Ink {
  const black = ['DeviceCMYK 0 0 0 1', 'DeviceGray 0', 'DeviceRGB 0 0 0', 'Separation Black 1']
  const white = ['DeviceCMYK 0 0 0 0', 'DeviceGray 1', 'DeviceRGB 1 1 1', 'Separation Black 0']
  return black.includes(paint) ? 'black' : white.includes(paint) ? 'white' : 'color'
}
