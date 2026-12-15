import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readBook, type Book } from './word.mts'

export const ROOT = join(import.meta.dirname, '../../..')
export const RAW = join(ROOT, 'data/raw')
export const OUT = join(ROOT, 'data/out')
export const PAGE_COUNT = 604

export type ReadingId = 'hafs' | 'shubah' | 'warsh' | 'qalun' | 'duri' | 'susi' | 'bazzi' | 'qunbul'

// verses is the count in the print (and in the text files of the King Fahd Complex, except for duri, see splitMulk).
// svg is the name in quran-svg. The pages of the readings without it come from the Word file, see typeset.mts.
export const READINGS: Record<ReadingId, { verses: number; svg?: string }> = {
  hafs: { verses: 6236, svg: 'hafs' },
  shubah: { verses: 6236, svg: 'shubah' },
  warsh: { verses: 6214, svg: 'warsh' },
  qalun: { verses: 6214, svg: 'qalon' },
  duri: { verses: 6218, svg: 'douri' },
  susi: { verses: 6217 },
  bazzi: { verses: 6220 },
  qunbul: { verses: 6220 },
}

export const READING_IDS = Object.keys(READINGS) as ReadingId[]

export type SourceVerse = {
  surah: number
  ayah: number
  text: string
  modern: string | null
  firstPage: number
  lastPage: number
  juz: number
  firstLine: number
  lastLine: number
  surahAr: string
  surahEn: string
}

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩'
const TAIL = /[\s ‏]*([٠-٩]+)[\s ‏]*$/

// The official text of a reading, with the verse numbers and the signs of the print.
export function readVerses(id: ReadingId): SourceVerse[] {
  const { verses } = readWord(id)
  if (id === 'duri') splitMulk(verses)
  return verses
}

export function readWord(id: ReadingId): Book {
  return readBook(id, readFileSync(join(RAW, wordFile(id))), readData(id))
}

export const wordFile = (id: ReadingId) => `word/${id}/${id}.docx`

// Reads an official data file. The verse number at the end of each text is checked, then removed,
// because the app draws the number itself.
function readData(id: ReadingId): SourceVerse[] {
  const rows = JSON.parse(readFileSync(join(RAW, 'text', `${id}.json`), 'utf8').replace(/^﻿/, '')) as Record<string, string | number>[]
  const verses = rows.map((r): SourceVerse => {
    const surah = Number(r.sura_no ?? r.sora)
    const ayah = Number(r.aya_no)
    const text = String(r.aya_text)
    const tail = text.match(TAIL)
    const printed = tail ? Number([...tail[1]].map((c) => ARABIC_DIGITS.indexOf(c)).join('')) : NaN
    if (printed !== ayah) throw new Error(`${id} ${surah}:${ayah} ends with the number ${printed}`)
    const [firstPage, lastPage] = String(r.page).split('-').map(Number)
    return {
      surah,
      ayah,
      text: text.slice(0, tail!.index).trim(),
      modern: r.aya_text_emlaey === undefined ? null : String(r.aya_text_emlaey).trim(),
      firstPage,
      lastPage: lastPage ?? firstPage,
      juz: Number(r.jozz),
      firstLine: Number(r.line_start),
      lastLine: Number(r.line_end),
      surahAr: String(r.sura_name_ar ?? r.sora_name_ar).trim(),
      surahEn: String(r.sura_name_en ?? r.sora_name_en).trim(),
    }
  })
  return verses
}

// The official Al-Duri print (1443H, page 562) ends verse 67:9 after "nadhir", so Al-Mulk has 31
// verses. The official text files join verses 9 and 10. The print decides here.
// The text itself does not change. Only the verse end is added.
function splitMulk(verses: SourceVerse[]) {
  const at = verses.findIndex((v) => v.surah === 67 && v.ayah === 9)
  const joined = verses[at]
  const first = joined.text.split(' ').slice(0, 5).join(' ') // kept as it is in the source
  const same = first.normalize('NFC') === 'قَالُواْ بَلَىٰ قَد جَّآءَنَا نَذِيرٞ'.normalize('NFC')
  if (!same || joined.firstLine !== 12 || joined.lastLine !== 13) {
    throw new Error('The text of 67:9 in Al-Duri changed. Review the correction in splitMulk')
  }
  for (const v of verses) if (v.surah === 67 && v.ayah > 9) v.ayah += 1
  verses.splice(
    at,
    1,
    { ...joined, text: first, firstLine: 11, lastLine: 12 },
    { ...joined, ayah: 10, text: joined.text.slice(first.length).trim() },
  )
}

export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

const LOCK = join(import.meta.dirname, '../sources.lock.json')

// The first build records the hash of each source file. Later builds fail if a file differs.
export function readSource(path: string): Buffer {
  const bytes = readFileSync(join(RAW, path))
  const lock = existsSync(LOCK) ? (JSON.parse(readFileSync(LOCK, 'utf8')) as Record<string, string>) : {}
  const hash = sha256(bytes)
  if (lock[path] === undefined) {
    lock[path] = hash
    const sorted = Object.fromEntries(Object.entries(lock).sort(([a], [b]) => a.localeCompare(b)))
    writeFileSync(LOCK, JSON.stringify(sorted, null, 2) + '\n')
  } else if (lock[path] !== hash) {
    throw new Error(`${path} differs from sources.lock.json`)
  }
  return bytes
}

export type BuiltFile = { sha256: string; bytes: number }
const BUILT = join(ROOT, 'src/readings/files.json')

// The app reads this list. File names on the phone hold the hash, so a corrected file always
// replaces the old one, with no version number to remember.
export function recordFile(kind: 'packs' | 'pages', id: ReadingId, bytes: Uint8Array) {
  const all = existsSync(BUILT) ? (JSON.parse(readFileSync(BUILT, 'utf8')) as Record<string, Record<string, BuiltFile>>) : {}
  all[kind] = { ...all[kind], [id]: { sha256: sha256(bytes), bytes: bytes.length } }
  writeFileSync(BUILT, JSON.stringify(all, null, 2) + '\n')
}
