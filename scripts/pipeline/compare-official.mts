// Compares every page of the app with the official Illustrator file of the King Fahd Complex, outline by outline.
// Needs data/raw/official/<reading>.zip. Run with: npm run compare:official -- warsh   (no argument compares all five)

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodePage, decodeShapes, readHeader } from '../../src/mushaf/page-format.ts'
import { readFills } from './lib/ai.mts'
import { findPlacement, flatOutlines, match, officialPages, place, PRINT_SCALE, type Outline } from './lib/official.mts'
import { OUT, PAGE_COUNT, RAW, READING_IDS, READINGS, type ReadingId } from './lib/readings.mts'

const TOLERANCE = 0.25 // page units: one pixel on a screen 1,440 pixels wide

// Differences that were checked by eye. Any other difference, or more of them on these pages, fails the check.
const REVIEWED: Partial<Record<ReadingId, Record<number, { reason: string; findings: number; outlines: number }>>> = {
  hafs: { 7: { reason: 'eight lines, 0.01 points high', findings: 1, outlines: 0 } },
  warsh: { 299: { reason: 'a speck of 0.13 x 0.21 units inside a letter edge', findings: 1, outlines: 1 } },
  duri: { 255: { reason: 'the print file draws two parts of a verse number twice', findings: 2, outlines: 6 } },
}

type Finding = { page: number; problem: string; outlines?: ReturnType<typeof short>[] }

const short = (o: Outline) => ({ x: +o.left.toFixed(2), y: +o.top.toFixed(2), w: +(o.right - o.left).toFixed(2), h: +(o.bottom - o.top).toFixed(2), area: +o.area.toFixed(3) })
const speck = (o: Outline) => Math.abs(o.area) < 0.01 // invisible: under a tenth of a pixel

function compare(id: ReadingId) {
  const bytes = readFileSync(join(OUT, 'pages', `${id}.pages`))
  const header = readHeader(bytes)
  const marker = flatOutlines(decodeShapes(bytes.subarray(header.ornament.start, header.ornament.end)))
  const bound = (pick: (o: Outline) => number, how: (...n: number[]) => number) => how(...marker.map(pick))
  const m0 = { left: bound((o) => o.left, Math.min), right: bound((o) => o.right, Math.max), top: bound((o) => o.top, Math.min), bottom: bound((o) => o.bottom, Math.max) }

  const printed = officialPages(new Uint8Array(readFileSync(join(RAW, 'official', `${id}.zip`))))

  const findings: Finding[] = []
  const total = { official: 0, matched: 0, outside: 0, specks: 0, marks: 0 }
  let worst = 0
  for (let p = 1; p <= PAGE_COUNT; p++) {
    const note = (problem: string, outlines?: Outline[]) => findings.push({ page: p, problem, outlines: outlines?.slice(0, 40).map(short) })
    const file = printed(p)
    if (!file) {
      note('no official file')
      continue
    }
    try {
      const { fills, skipped } = readFills(file)
      if (skipped.strokes + skipped.images + skipped.shadings > 0) note(`not compared: ${JSON.stringify(skipped)}`)
      const page = decodePage(bytes.subarray(header.offsets[p - 1], header.offsets[p]))
      const { x, y, width, height } = page.box
      const inBox = (o: Outline) => o.right > x && o.left < x + width && o.bottom > y && o.top < y + height
      const ours = flatOutlines(page.shapes)
      const official = flatOutlines(fills.filter((f) => f.ink === 'black'))
      const placement = findPlacement(official, ours, PRINT_SCALE)
      const result = match(place(official, placement), ours, TOLERANCE)
      worst = Math.max(worst, result.worst)
      const missing = result.missing.filter(inBox)
      total.official += official.length
      total.matched += result.matched
      total.outside += result.missing.length - missing.length
      total.specks += [...missing, ...result.extra].filter(speck).length
      if (missing.some((o) => !speck(o))) note('in the print, not in the app', missing.filter((o) => !speck(o)))
      if (result.extra.some((o) => !speck(o))) note('in the app, not in the print', result.extra.filter((o) => !speck(o)))

      // The center of each verse marker must lie in a colored marker of the print.
      const colored = place(flatOutlines(fills.filter((f) => f.ink === 'color')), placement).filter(inBox)
      const lonely = page.marks.filter((m) => {
        const [cx, cy] = [m.x + ((m0.left + m0.right) / 2) * m.scaleX, m.y + ((m0.top + m0.bottom) / 2) * m.scaleY]
        return !colored.some((o) => o.right - o.left < 40 && o.left < cx && o.right > cx && o.top < cy && o.bottom > cy)
      })
      total.marks += page.marks.length
      if (lonely.length > 0) note(`${lonely.length} of ${page.marks.length} verse markers have no marker in the print at that place`)
    } catch (error) {
      note(`error: ${(error as Error).message}`)
    }
  }
  const reviewed = Object.entries(REVIEWED[id] ?? {}).filter(([page, r]) => {
    const own = findings.filter((f) => f.page === Number(page))
    return own.length === r.findings && own.reduce((n, f) => n + (f.outlines?.length ?? 0), 0) === r.outlines
  })
  const open = findings.filter((f) => !reviewed.some(([page]) => Number(page) === f.page))
  console.log(`${id}: ${total.matched} of ${total.official} official outlines matched, worst ${worst.toFixed(3)} units, ${total.outside} in the margin (header, page number), ${total.specks} invisible specks, ${total.marks} markers, ${reviewed.length} reviewed pages, ${open.length} open findings`)
  for (const [page, r] of reviewed) console.log(`   page ${page} reviewed: ${r.reason}`)
  const groups = new Map<string, number[]>()
  for (const f of open) groups.set(f.problem, [...(groups.get(f.problem) ?? []), f.page])
  for (const [problem, pages] of groups) console.log(`   ${problem}: ${pages.length} pages: ${pages.slice(0, 20).join(' ')}${pages.length > 20 ? ' ...' : ''}`)
  return { reading: id, ...total, worst, findings, open: open.length }
}

const wanted = process.argv.slice(2) as ReadingId[]
const reports = (wanted.length > 0 ? wanted : READING_IDS.filter((id) => READINGS[id].svg)).map((id) => {
  const report = compare(id)
  mkdirSync(join(OUT, 'official'), { recursive: true })
  writeFileSync(join(OUT, 'official', `${id}.json`), JSON.stringify(report, null, 1))
  return report
})
if (reports.some((r) => r.open > 0)) process.exitCode = 1
