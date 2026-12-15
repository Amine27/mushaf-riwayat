// Builds the page file of each reading. Five readings come from the print files of the King Fahd Complex, through the
// quran-svg release archives. The other three come from the Word file and the font of the Complex.
// Run with: npm run build:pages -- warsh hafs   (no argument builds all eight)

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { decodePage, decodeShapes, encodeFile, encodePage, encodeShapes, readHeader, VERB, type Shape, type VerseArea } from '../../src/mushaf/page-format.ts'
import { centeredBox } from './lib/box.mts'
import { FROM_PRINT, fromPrint, officialPages } from './lib/official.mts'
import { OUT, PAGE_COUNT, READING_IDS, READINGS, readSource, readVerses, readWord, recordFile, ROOT, wordFile, type ReadingId } from './lib/readings.mts'
import { parsePage, parsePath, parseRects } from './lib/svg.mts'
import { readLayout, Typesetter } from './lib/typeset.mts'

const STARTER_PAGES = 4 // ship inside the app, so the first opening needs no network

type SourceArea = { surahNumber: number; ayahNumber: number; polygon: string }

// Reviewed differences between the page source and the official text. Each one needs a reason here.
const KNOWN_DIFFERENCES: Partial<Record<ReadingId, string[]>> = {}

// The ornament keeps its own units (about 1,000 across), so the page precision is more than enough.
function markerShapes(ornament: string): Shape[] {
  const { verbs, points } = parsePath(ornament, [1, 0, 0, 1, 0, 0])
  if (verbs.includes(VERB.cubic)) throw new Error('The marker drawing changed')
  return [{ color: 0x231f20, evenOdd: true, verbs: Uint8Array.from(verbs), points: Float32Array.from(points) }]
}

function buildFromPrint(id: ReadingId) {
  const name = READINGS[id].svg
  if (!name) throw new Error(`${id} has no vector pages`)
  const svgs = unzipSync(readSource(`pages/${name}-svg.zip`))
  const areaFiles = unzipSync(readSource(`pages/${name}-json.zip`))

  const onPage = new Map<number, string[]>()
  for (const v of readVerses(id)) {
    for (let p = v.firstPage; p <= v.lastPage; p++) onPage.set(p, [...(onPage.get(p) ?? []), `${v.surah}:${v.ayah}`])
  }

  const fixes = FROM_PRINT[id] ?? {}
  const printed = FROM_PRINT[id] ? officialPages(readSource(`official/${id}.zip`)) : () => null
  let ornament: string | null = null
  let ornamentShapes: Shape[] = []
  const differences: string[] = []
  const blobs: Uint8Array[] = []
  for (let p = 1; p <= PAGE_COUNT; p++) {
    const file = String(p).padStart(3, '0')
    try {
      const page = parsePage(strFromU8(svgs[`svg/${file}.svg`]))
      if (page.ornament === null) throw new Error('no verse marker')
      if (ornament === null) {
        ornament = page.ornament
        ornamentShapes = markerShapes(ornament)
      }
      if (ornament !== page.ornament) throw new Error('the marker drawing differs from page 1')

      const areas = new Map<string, VerseArea>()
      for (const a of JSON.parse(strFromU8(areaFiles[`${file}.json`])) as SourceArea[]) {
        const key = `${a.surahNumber}:${a.ayahNumber}`
        if (areas.has(key)) throw new Error(`verse ${key} has two areas`)
        areas.set(key, { surah: a.surahNumber, ayah: a.ayahNumber, rects: parseRects(a.polygon) })
      }
      const expected = onPage.get(p) ?? []
      const extra = [...areas.keys()].filter((k) => !expected.includes(k))
      const missing = expected.filter((k) => !areas.has(k))
      if (extra.length + missing.length > 0) differences.push(`page ${p}: extra ${extra.join(' ')}, missing ${missing.join(' ')}`)

      let { box, shapes, marks } = page
      let verses = [...areas.values()]
      if (p in fixes) {
        const fixed = fromPrint(printed(p)!, page, verses, fixes[p])
        ;({ box, shapes, marks, areas: verses } = fixed)
        console.log(`${id} page ${p}: letters from the print, scale ${fixed.scale.x.toFixed(4)} x ${fixed.scale.y.toFixed(4)}`)
      }
      blobs.push(encodePage({ box: centeredBox(box, shapes, marks, ornamentShapes, p <= 2), shapes, marks, areas: verses }))
    } catch (error) {
      throw new Error(`${id} page ${p}: ${(error as Error).message}`, { cause: error })
    }
  }

  const unexpected = differences.filter((d) => !KNOWN_DIFFERENCES[id]?.includes(d))
  if (unexpected.length > 0) throw new Error(`${id} verse areas differ from the text:\n${unexpected.join('\n')}`)

  save(id, ornamentShapes, blobs)
}

// Surah names and basmala lines come from a reading with the same spelling of the basmala.
function buildFromText(id: ReadingId) {
  const drawn = readFileSync(join(OUT, 'pages', `${id === 'susi' ? 'duri' : 'hafs'}.pages`))
  const { ornament, offsets } = readHeader(drawn)
  const printed = offsets.slice(0, -1).map((start, i) => decodePage(drawn.subarray(start, offsets[i + 1])))
  const layout = readLayout(printed, decodeShapes(drawn.subarray(ornament.start, ornament.end)))

  readSource(wordFile(id))
  const font = join(ROOT, 'assets/fonts', `${id}.ttf`)
  const typesetter = new Typesetter(font, readFileSync(font), layout)
  const pages = typesetter.pages(readWord(id))
  if (pages.length !== PAGE_COUNT) throw new Error(`${id} has ${pages.length} pages`)
  save(id, typesetter.ornament, pages.map(encodePage))
}

function save(id: ReadingId, ornament: Shape[], blobs: Uint8Array[]) {
  const ornamentBlob = encodeShapes(ornament)
  const bytes = encodeFile(ornamentBlob, blobs)
  const starter = encodeFile(ornamentBlob, blobs.slice(0, STARTER_PAGES))
  mkdirSync(join(OUT, 'pages'), { recursive: true })
  mkdirSync(join(ROOT, 'assets/pages'), { recursive: true })
  writeFileSync(join(OUT, 'pages', `${id}.pages`), bytes)
  writeFileSync(join(ROOT, 'assets/pages', `${id}.pages`), starter)
  console.log(`${id}: ${(bytes.length / 1e6).toFixed(1)} MB, starter ${(starter.length / 1e3).toFixed(0)} KB`)
  recordFile('pages', id, bytes)
}

const wanted = process.argv.slice(2) as ReadingId[]
const ids = wanted.length > 0 ? wanted : READING_IDS
for (const id of ids) (READINGS[id].svg ? buildFromPrint : buildFromText)(id)
