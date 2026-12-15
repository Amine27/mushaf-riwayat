// Compares each compact page with its source SVG, as pixels. Build the page files first.
// By default it samples pages. Run with ALL_PAGES=1 for all 604 pages of each reading.

import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { Resvg } from '@resvg/resvg-js'
import { strFromU8, unzipSync } from 'fflate'
import { decodePage, decodeShapes, pathData, readHeader, type Page, type Shape } from '../../src/mushaf/page-format.ts'
import { outlines, touches } from './lib/box.mts'
import { FROM_PRINT } from './lib/official.mts'
import { OUT, PAGE_COUNT, RAW, READING_IDS, READINGS } from './lib/readings.mts'
import { parsePage } from './lib/svg.mts'

const SAMPLE = [1, 2, 3, 50, 77, 106, 187, 208, 300, 377, 440, 502, 562, 582, 595, 600, 603, 604]
const WIDTH = 1440

const hex = (color: number) => '#' + color.toString(16).padStart(6, '0')
const draw = (s: Shape) => `<path d="${pathData(s)}" fill="${hex(s.color)}" fill-rule="${s.evenOdd ? 'evenodd' : 'nonzero'}"/>`

function toSvg(page: Page, ornament: Shape[], box: Page['box']) {
  const { x, y, width, height } = box
  const marks = page.marks.map(
    (m) => `<g transform="matrix(${m.scaleX} 0 0 ${m.scaleY} ${m.x} ${m.y})">${ornament.map(draw).join('')}</g>`,
  )
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${width} ${height}">${page.shapes.map(draw).join('')}${marks.join('')}</svg>`
}

const render = (svg: string) => new Resvg(svg, { background: 'white', fitTo: { mode: 'width', value: WIDTH } }).render()

for (const id of READING_IDS) {
  const file = join(OUT, 'pages', `${id}.pages`)
  const source = READINGS[id].svg
  if (!source) continue
  const skip = existsSync(file) ? false : `${file} is missing. Run npm run build:pages.`
  test(`${id}: compact pages look the same as the source pages`, { skip }, () => {
    const bytes = readFileSync(file)
    const header = readHeader(bytes)
    assert.equal(header.pageCount, PAGE_COUNT)
    const ornament = decodeShapes(bytes.subarray(header.ornament.start, header.ornament.end))
    const svgs = unzipSync(readFileSync(join(RAW, 'pages', `${source}-svg.zip`)))
    // Pages with letters from the official file differ from this source. npm run compare:official checks them.
    const pages = (process.env.ALL_PAGES ? Array.from({ length: PAGE_COUNT }, (_, i) => i + 1) : SAMPLE).filter((p) => !(p in (FROM_PRINT[id] ?? {})))
    let worst = { page: 0, changed: 0 }
    for (const p of pages) {
      const svg = strFromU8(svgs[`svg/${String(p).padStart(3, '0')}.svg`])
      const source = parsePage(svg)
      const page = decodePage(bytes.subarray(header.offsets[p - 1], header.offsets[p]))
      // The app shows page.box. It can differ from the source box, but it must not cut any letter.
      const { x, y, width, height } = page.box
      for (const b of outlines(page.shapes).filter((o) => touches(o, source.box))) {
        assert.ok(b.left >= x && b.right <= x + width && b.top >= y && b.bottom <= y + height, `page ${p}: the page box cuts a letter`)
      }
      const original = render(svg)
      const compact = render(toSvg(page, ornament, source.box))
      assert.equal(compact.width, original.width)
      assert.equal(compact.height, original.height)
      const a = original.pixels
      const b = compact.pixels
      let changed = 0
      // Rounding can change the gray level at an edge. A lost or moved shape changes black to white.
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 96) changed += 1
      if (changed > worst.changed) worst = { page: p, changed }
      assert.ok(changed <= 3, `page ${p}: ${changed} pixels differ`)
    }
    console.log(`${id}: ${pages.length} pages, worst page ${worst.page} with ${worst.changed} changed pixels`)
  })
}
