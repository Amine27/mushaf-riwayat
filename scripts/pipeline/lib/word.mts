// The King Fahd Complex publishes the text of each reading as a Word file (version 20 to 22, 2022 to 2024), with the
// page breaks and line breaks of the printed Mushaf. It is newer than the data files (2020 and 2021), so it decides.
// The data files give the surah names and the juz, and every other difference between the two must be in REVIEWED.
// The app shows the pages of the print for five readings. There the print decides the signs of stops, sections and prostrations.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import type { ReadingId, SourceVerse } from './readings.mts'

const DIGITS = '٠١٢٣٤٥٦٧٨٩'
const LINES = 15
const OPENING_LINES = 8 // pages 1 and 2

export type Token = { text: string; verse: number; number: boolean } // verse is the index in the list of verses
// joined: the basmala has a shadda, because the last letter of the surah before merges into it.
export type Line = { kind: 'surah'; surah: number } | { kind: 'basmala'; surah: number; joined: boolean } | { kind: 'text'; tokens: Token[] }
export type Book = { pages: Line[][]; verses: SourceVerse[] }

// Places where the Word file and the data file have other letters or signs, or another verse end.
const REVIEWED: Partial<Record<ReadingId, string[]>> = {
  shubah: [
    '2:72', // another form of the hamza, also in 2:71 of the other readings
    '3:78', // the data misses a pause sign that the print has
    '19:38', // the data has a pause sign that the print does not have
  ],
  // Typing errors of the data in letters and vowels. The print agrees with the Word file in all of them.
  warsh: ['2:71', '3:60', '4:19', '4:76', '5:59', '6:70', '7:153', '8:32', '8:55', '9:100', '10:23', '16:2', '18:31', '18:52', '19:88', '20:106', '27:66', '33:37', '33:72', '34:23', '50:2', '58:10'],
  qalun: ['2:71', '33:37', '34:23', '58:10'],
  duri: ['2:71'],
  susi: [
    '3:77', // the Word file adds a pause sign
    '19:37', // the data adds a pause sign, the print has none
    '71:26', // the data ends the verse one word too early, the print agrees with the Word file
    '71:27',
  ],
  bazzi: [
    '2:71', // another form of the hamza
    '2:196', // pause signs that the data does not have: 2:196, 3:77, 8:19, 42:1, 53:28
    '3:77',
    '8:19',
    '10:16', // the data has the spelling of Qunbul for adrakum
    '42:1',
    '53:28',
    '84:12', // the data misses the small alef of yusalla
  ],
  qunbul: [
    '2:71', // the same as in Al-Bazzi
    '2:196',
    '3:77',
    '8:19',
    '42:1',
    '53:28',
    '67:17', // the data misses the waw at the start
    '4:135', // see CORRECTIONS
  ],
}

// The only change to the official text. Qunbul 4:135 has unzala in the Word file and an impossible form in the data
// file. Ibn Kathir reads unzila, and the official Al-Bazzi files, with the same reading of this verse, have unzila.
// A scholar must confirm it.
const CORRECTIONS = [{ id: 'qunbul', page: 100, from: 'أُنزَلَ', to: 'أُنزِلَ' }]

// Al-Susi, page 531: the Word file and the data break line 3 after "wa nahar, fi". The Al-Susi print of 1437H, the
// Al-Duri print of 1443H and all other readings start line 4 with "jannat". The words do not change.
const LINE_FIX = { id: 'susi', page: 531, line: 3 }

const PARTS = /<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:br w:type="page"\/>|<w:br\/>|<\/w:p>/g

function readLines(file: Uint8Array): string[][] {
  const xml = strFromU8(unzipSync(file, { filter: (f) => f.name === 'word/document.xml' })['word/document.xml'])
  if (/<w:(tab\/|(sym|del|cr)\b)/.test(xml)) throw new Error('The Word file has parts that this reader does not know')
  let text = ''
  for (const [part, letters] of xml.matchAll(PARTS)) text += letters ?? (part.includes('page') ? '\f' : '\n')
  if (text.includes('&')) throw new Error('The Word file has escaped characters')
  return text.split('\f').map((page) => page.split('\n').map((l) => l.trim()).filter(Boolean))
}

function fixLines(pages: string[][]) {
  const lines = pages[LINE_FIX.page - 1]
  const at = LINE_FIX.line - 1
  const normal = lines[at].normalize('NFC')
  const match = /^(.*لۡمُتَّقِينَ فِي) (جَنَّٰتٖ وَنَهَرٖ\s٥٤ فِي)$/.exec(normal)
  if (!match || match[1].length < 30) throw new Error(`Review the line correction of page ${LINE_FIX.page}: ${normal}`)
  lines[at] = match[1]
  lines[at + 1] = `${match[2]} ${lines[at + 1]}`
}

// Signs that differ between the Word file and the print: page, line, place of the word in the line, the word in the
// Word file, the word in the print. The signs of the print were found by their shape. Al-Duri has most of them,
// because its print of 1443H has new stop signs. Hafs and Shubah have the same number of signs per page in both.
type Sign = [page: number, line: number, at: number, from: string, to: string]
const PRINT_SIGNS = JSON.parse(readFileSync(join(import.meta.dirname, 'print-signs.json'), 'utf8')) as Partial<Record<ReadingId, Sign[]>>
const SIGNS = /[ۖۗۘۙۚۛ۞۩]/g

const letters = (text: string) => text.normalize('NFC').replace(/[\s\u200fـ]+/g, '')
const arabic = (n: number) => [...String(n)].map((d) => DIGITS[Number(d)]).join('')
const BASMALA = /^بِّ?س[ْۡ]مِ \S+ \S+ \S+$/

export function readBook(id: ReadingId, file: Uint8Array, data: SourceVerse[]): Book {
  const own: { tokens: string[]; firstPage: number; firstLine: number; lastPage: number; lastLine: number }[] = []
  let open = false
  let surah = 0
  let ayah = 0
  let named = false // the line before has the surah name
  const corrected = new Set<(typeof CORRECTIONS)[number]>()
  const signs = PRINT_SIGNS[id] ?? []
  let placed = 0
  const source = readLines(file)
  if (id === LINE_FIX.id) fixLines(source)
  const pages = source.map((lines, i) => {
    const page = i + 1
    if (lines.length !== (page <= 2 ? OPENING_LINES : LINES)) throw new Error(`${id} page ${page} has ${lines.length} lines`)
    return lines.map((source, k): Line => {
      const line = k + 1
      let text = source
      for (const c of CORRECTIONS) {
        if (c.id !== id || c.page !== page || !text.includes(c.from)) continue
        text = text.replace(c.from, c.to)
        corrected.add(c)
      }
      if (!open && text.startsWith('سُورَةُ ')) {
        surah += 1
        ayah = 0
        named = true
        return { kind: 'surah', surah }
      }
      // Al-Bazzi and Qunbul count the basmala of the first surah as verse 1.
      if (named && !(surah === 1 && data[0].text.startsWith('بِسۡمِ')) && BASMALA.test(text.normalize('NFC'))) {
        named = false
        return { kind: 'basmala', surah, joined: text.normalize('NFC').startsWith('بّ') || text.includes('ّسۡمِ') }
      }
      named = false
      const tokens: Token[] = []
      // The Warsh file misses the space before one verse number.
      const words = text.replaceAll('\u200f', '').replace(/۞\s*/g, '۞\u00a0').replace(/(?<=[^\s٠-٩])(?=[٠-٩])/g, ' ').split(/(?<!۞)\s+/)
      for (const [signPage, signLine, at, from, to] of signs) {
        if (signPage !== page || signLine !== line) continue
        if (words[at - 1] !== from || letters(from.replace(SIGNS, '')) !== letters(to.replace(SIGNS, ''))) throw new Error(`${id} page ${page} line ${line}: review the sign of ${from}`)
        words[at - 1] = to
        placed += 1
      }
      for (const word of words) {
        if (!open) own.push({ tokens: [], firstPage: page, firstLine: line, lastPage: page, lastLine: line })
        const verse = own.length - 1
        const number = /^[٠-٩]+$/.test(word)
        if (!open && number) throw new Error(`${id} page ${page} line ${line}: a verse has no words`)
        if (!number && /[٠-٩]/.test(word)) throw new Error(`${id} page ${page} line ${line}: a number inside ${word}`)
        open = !number
        if (number) {
          ayah += 1
          const source = data[verse]
          if (word !== arabic(ayah) || source?.surah !== surah || source.ayah !== ayah) throw new Error(`${id} page ${page} line ${line}: verse ${surah}:${ayah} has the number ${word}`)
          own[verse].lastPage = page
          own[verse].lastLine = line
        } else own[verse].tokens.push(word)
        tokens.push({ text: word, verse, number })
      }
      return { kind: 'text', tokens }
    })
  })
  if (open || own.length !== data.length) throw new Error(`${id}: the Word file has ${own.length} verses`)
  if (CORRECTIONS.some((c) => c.id === id && !corrected.has(c))) throw new Error(`${id}: review the corrections`)
  if (placed !== signs.length) throw new Error(`${id}: ${signs.length - placed} signs of the print have no place`)

  const differences: string[] = []
  const verses = own.map(({ tokens, firstPage, firstLine, lastPage, lastLine }, i): SourceVerse => {
    const source = data[i]
    const key = `${source.surah}:${source.ayah}`
    const text = tokens.join(' ')
    // Where the print decides the signs, only the letters and vowels count here.
    const compared = (t: string) => letters(signs.length > 0 ? t.replace(SIGNS, '') : t)
    if (compared(text) !== compared(source.text)) differences.push(key)
    // The page is always the same. Two lines of the data are wrong: 38:75 and 38:77 end where the next verse starts.
    if (firstPage !== source.firstPage || lastPage !== source.lastPage) throw new Error(`${id} ${key} is on page ${firstPage}-${lastPage}, the data has ${source.firstPage}-${source.lastPage}`)
    const sameEnd = lastLine === source.lastLine || (['38:75', '38:77'].includes(key) && lastLine === source.lastLine - 1)
    const fixed = id === LINE_FIX.id && ['54:54', '54:55'].includes(key)
    if (!fixed && (firstLine !== source.firstLine || !sameEnd)) throw new Error(`${id} ${key} is on lines ${firstLine}-${lastLine}, the data has ${source.firstLine}-${source.lastLine}`)
    return { ...source, text, firstPage, lastPage, firstLine, lastLine }
  })
  const expected = REVIEWED[id] ?? []
  const unknown = [...differences.filter((d) => !expected.includes(d)), ...expected.filter((d) => !differences.includes(d))]
  if (unknown.length > 0) throw new Error(`${id}: review the differences between the Word file and the data: ${unknown.join(', ')}`)
  return { pages, verses }
}
