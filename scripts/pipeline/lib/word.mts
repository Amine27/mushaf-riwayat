// Al-Susi, Al-Bazzi and Qunbul: the King Fahd Complex publishes the text of each reading as a signed Word file
// (version 20, April 2022), with the page breaks and line breaks of the printed Mushaf. It is newer than the data
// files (versions 0.7 and 0.9, 2020 and 2021), so it decides. The data files give the surah names and the juz, and
// every other difference between the two must be in REVIEWED.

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
  if (/<w:(tab|sym|del|cr)\b[^>]*\/?>/.test(xml)) throw new Error('The Word file has parts that this reader does not know')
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

const letters = (text: string) => text.normalize('NFC').replace(/[\s‏]+/g, '')
const arabic = (n: number) => [...String(n)].map((d) => DIGITS[Number(d)]).join('')
const BASMALA = /^بِ(ّ)?سۡمِ \S+ \S+ \S+$/

export function readBook(id: ReadingId, file: Uint8Array, data: SourceVerse[]): Book {
  const own: { tokens: string[]; firstPage: number; firstLine: number; lastPage: number; lastLine: number }[] = []
  let open = false
  let surah = 0
  let ayah = 0
  let named = false // the line before has the surah name
  const corrected = new Set<(typeof CORRECTIONS)[number]>()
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
      for (const word of text.replaceAll('‏', '').replace(/۞\s*/g, '۞ ').split(/(?<!۞)\s+/)) {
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

  const differences: string[] = []
  const verses = own.map(({ tokens, firstPage, firstLine, lastPage, lastLine }, i): SourceVerse => {
    const source = data[i]
    const key = `${source.surah}:${source.ayah}`
    const text = tokens.join(' ')
    if (letters(text) !== letters(source.text)) differences.push(key)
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
