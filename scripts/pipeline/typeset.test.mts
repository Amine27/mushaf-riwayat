// Checks the pages that the builder typesets from the Word files. Run npm run build:packs and npm run build:pages first.
// By default it draws a sample of the words. Run with ALL_WORDS=1 for every different word.

import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { Resvg } from '@resvg/resvg-js'
import { normalizeArabic } from '../../src/data/arabic/normalize.ts'
import { decodePage, decodeShapes, pathData, readHeader } from '../../src/mushaf/page-format.ts'
import { outlines } from './lib/box.mts'
import { OUT, PAGE_COUNT, READING_IDS, READINGS, readWord, ROOT, type ReadingId } from './lib/readings.mts'
import { Typesetter } from './lib/typeset.mts'

// The place of each verse end: the number of markers on each line of a page.
function markersPerLine(id: ReadingId): string[] {
  const bytes = readFileSync(join(OUT, 'pages', `${id}.pages`))
  const { offsets, ornament } = readHeader(bytes)
  const own = outlines(decodeShapes(bytes.subarray(ornament.start, ornament.end)))
  const middle = (Math.min(...own.map((o) => o.top)) + Math.max(...own.map((o) => o.bottom))) / 2
  return offsets.slice(0, -1).map((start, i) => {
    const counts = new Array(15).fill(0)
    for (const m of decodePage(bytes.subarray(start, offsets[i + 1])).marks) counts[Math.round((m.y + middle * m.scaleY - 24) / 35.8)] += 1
    return counts.join(' ')
  })
}

// Al-Duri has the same verses as Al-Susi and its pages are the print of 1443H. So the line breaks of the Word file are
// those of the print. Page 562 has one more verse in Al-Duri, see splitMulk.
test('susi: each line has the same verse ends as the Al-Duri print', () => {
  const [susi, duri] = [markersPerLine('susi'), markersPerLine('duri')]
  const different = susi.flatMap((line, i) => (i >= 2 && line !== duri[i] ? [i + 1] : []))
  assert.deepEqual(different, [562])
})

// All King Fahd prints have the same lines, so a line starts with the same word in each reading. Letters that differ
// between the readings are left out of the comparison.
test('each line starts with the same word in the three Word files', () => {
  const skeleton = (t: string) => normalizeArabic(t).replace(/[\sاويىءئؤأإآه]/g, '')
  const starts = (id: ReadingId) =>
    readWord(id).pages.flatMap((page, p) =>
      page.map((l, i) => ({ at: `${p + 1}:${i + 1}`, word: l.kind === 'text' ? skeleton(l.tokens.find((t) => !t.number)!.text) : l.kind })),
    )
  const [susi, bazzi, qunbul] = [starts('susi'), starts('bazzi'), starts('qunbul')]
  const differ = (a: typeof susi, b: typeof susi) => a.flatMap((x, i) => (x.word === b[i].word ? [] : [x.at]))
  // 577:8 and 1:2 have another word. 573:3 has another spelling. 272:8 and 337:12 have another letter.
  // 577:4 is one word later in Al-Bazzi and Qunbul. The prints of Al-Duri and Hafs agree with Al-Susi.
  assert.deepEqual(differ(bazzi, qunbul), ['577:8'])
  assert.deepEqual(differ(bazzi, susi), ['1:2', '272:8', '337:12', '573:3', '577:4', '577:8'])
})

const SCALE = 2.5
const PAD = 20

for (const id of READING_IDS) {
  const file = join(OUT, 'pages', `${id}.pages`)
  const skip = existsSync(file) ? false : `${file} is missing. Run npm run build:pages.`

  test(`${id}: each page has the verses of the text pack`, { skip }, () => {
    const bytes = readFileSync(file)
    const { offsets } = readHeader(bytes)
    const db = new DatabaseSync(join(ROOT, 'assets/packs', `${id}.db`), { readOnly: true })
    const verses = db.prepare('SELECT surah, ayah, last_page FROM ayahs WHERE ? BETWEEN page AND last_page ORDER BY id')
    for (let p = 1; p <= PAGE_COUNT; p++) {
      const page = decodePage(bytes.subarray(offsets[p - 1], offsets[p]))
      const expected = verses.all(p) as { surah: number; ayah: number; last_page: number }[]
      const key = (v: { surah: number; ayah: number }) => v.surah * 1000 + v.ayah
      assert.deepEqual(page.areas.map(key).sort((a, b) => a - b), expected.map(key), `page ${p}`)
      assert.equal(page.marks.length, expected.filter((v) => v.last_page === p).length, `page ${p}: verse markers`)
    }
    db.close()
  })

  if (READINGS[id].svg) continue

  test(`${id}: no letter is outside the page`, { skip }, () => {
    const bytes = readFileSync(file)
    const { offsets } = readHeader(bytes)
    for (let p = 1; p <= PAGE_COUNT; p++) {
      const { box, shapes } = decodePage(bytes.subarray(offsets[p - 1], offsets[p]))
      for (const o of outlines(shapes)) {
        assert.ok(o.left >= box.x && o.right <= box.x + box.width && o.top >= box.y && o.bottom <= box.y + box.height, `page ${p}`)
      }
    }
  })

  // resvg gives the digits of a number the wrong order, so the glyph names of the font check the numbers.
  test(`${id}: each verse number is one glyph with its digits`, () => {
    const numbers = Array.from({ length: 286 }, (_, i) => String(i + 1))
    const input = numbers.map((n) => [...n].map((d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]).join('')).join('\n')
    const options = ['--direction=rtl', '--script=arab', '--language=ar', '--no-clusters', '--no-positions']
    const run = spawnSync('hb-shape', [join(ROOT, 'assets/fonts', `${id}.ttf`), ...options], { input })
    const expected = numbers.map((n) => (n.length === 1 ? `[_${769 + Number(n)}]` : `[${[...n].map((d) => `a00${d}`).join('_')}]`))
    assert.deepEqual(run.stdout.toString().trim().split('\n'), expected)
  })

  // resvg puts the signs ۞ and ۩ on the wrong side of the word, so they are left out.
  // It also loses the width of the dot of an eased hamza at the end of a word (9 words of Al-Bazzi).
  // resvg reads the font and places the letters with its own code, so an error in truetype.mts or typeset.mts shows here.
  test(`${id}: the words look the same in another text renderer`, () => {
    const path = join(ROOT, 'assets/fonts', `${id}.ttf`)
    const typesetter = new Typesetter(path, readFileSync(path), { headings: new Map(), lines: [] })
    const all = [...new Set(readWord(id).pages.flat().flatMap((l) => (l.kind === 'text' ? l.tokens.filter((t) => !t.number && !/\u06df\u06da?$/.test(t.text)).map((t) => t.text.replace(/[۞۩\s]/g, '')) : [])))]
    const texts = all.filter((_, i) => process.env.ALL_WORDS || i % 15 === 0)
    const different: string[] = []
    for (const { text, size, width, shape } of typesetter.outlines(texts)) {
      const render = (body: string) =>
        new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width + 2 * PAD} 64">${body}</svg>`, {
          font: { fontFiles: [path], loadSystemFonts: false },
          background: 'white',
          fitTo: { mode: 'height', value: 64 * SCALE },
        }).render().pixels
      const ours = render(`<path d="${pathData(shape)}" transform="translate(${PAD} 40)"/>`)
      const theirs = render(`<text direction="rtl" x="${PAD}" y="40" font-size="${size}">${text}</text>`)
      let ink = 0
      let changed = 0
      for (let i = 0; i < ours.length; i += 4) {
        if (theirs[i] < 128) ink += 1
        if (Math.abs(ours[i] - theirs[i]) > 128) changed += 1
      }
      assert.ok(ink > 20, `${text} is not drawn`)
      if (changed > 3) different.push(`${text}: ${changed} of ${ink} pixels`)
    }
    assert.deepEqual(different, [])
    console.log(`${id}: ${texts.length} of ${all.length} words checked`)
  })
}
