// Links each verse of a reading to the Hafs verses that hold the same words.
// The link finds translations and the same place in another reading. It never changes the Quran text.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeArabic } from '../../../src/data/arabic/normalize.ts'
import { RAW, type ReadingId, type SourceVerse } from './readings.mts'

export type HafsMap = Map<string, number[]> // "surah:ayah" to the Hafs verse numbers in the same surah
type Word = { ayah: number; form: string }

// Consonants that rarely change between readings. Long vowels and hamza carriers are dropped.
const skeleton = (word: string) => normalizeArabic(word).replace(/[اويه]/g, '')

const wordsOf = (verses: SourceVerse[]): Word[] =>
  verses.flatMap((v) =>
    v.text
      .split(/\s+/)
      .filter((w) => normalizeArabic(w) !== '')
      .map((w) => ({ ayah: v.ayah, form: skeleton(w) })),
  )

// Longest common subsequence: for each word of a, the index of its word in b, or -1.
function align(a: Word[], b: Word[]): Int32Array {
  const width = b.length + 1
  const table = new Uint16Array((a.length + 1) * width)
  const same = (i: number, j: number) => a[i].form !== '' && a[i].form === b[j].form
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = same(i, j)
        ? table[(i + 1) * width + j + 1] + 1
        : Math.max(table[(i + 1) * width + j], table[i * width + j + 1])
    }
  }
  const match = new Int32Array(a.length).fill(-1)
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (same(i, j)) match[i++] = j++
    else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i++
    else j++
  }
  return match
}

const groupBySurah = (verses: SourceVerse[]) => {
  const groups = new Map<number, SourceVerse[]>()
  for (const v of verses) groups.set(v.surah, [...(groups.get(v.surah) ?? []), v])
  return groups
}

export function alignToHafs(verses: SourceVerse[], hafs: SourceVerse[]): HafsMap {
  const result: HafsMap = new Map()
  const hafsSurahs = groupBySurah(hafs)
  for (const [surah, group] of groupBySurah(verses)) {
    const own = wordsOf(group)
    const other = wordsOf(hafsSurahs.get(surah)!)
    const match = align(own, other)
    // A word without a match lies between the matches around it, at the same distance.
    const place = own.map((_, i) => {
      if (match[i] >= 0) return match[i]
      let back = i
      while (back >= 0 && match[back] < 0) back--
      let next = i
      while (next < own.length && match[next] < 0) next++
      // Hafs has no word here. Follow the neighbour in the same verse of this reading.
      if (back >= 0 && next < own.length && match[next] - match[back] === 1) {
        return own[back].ayah === own[i].ayah ? match[back] : match[next]
      }
      const low = back >= 0 ? match[back] + (i - back) : next < own.length ? match[next] - (next - i) : i
      const high = next < own.length ? match[next] - 1 : other.length - 1
      return Math.max(0, Math.min(low, high, other.length - 1))
    })
    const linked = new Map<number, Set<number>>()
    own.forEach((w, i) => {
      const set = linked.get(w.ayah) ?? new Set<number>()
      set.add(other[place[i]].ayah)
      linked.set(w.ayah, set)
    })
    // The basmala of Al-Fatiha is Hafs verse 1. Other counts print it without a number.
    if (surah === 1 && !linked.get(1)!.has(1)) linked.get(1)!.add(1)
    for (const [ayah, set] of linked) result.set(`${surah}:${ayah}`, [...set].sort((x, y) => x - y))
  }
  return result
}

// The published links, for the readings that have them.
export function publishedMap(id: ReadingId): HafsMap {
  const file = JSON.parse(readFileSync(join(RAW, 'hafs-map', `${id}.json`), 'utf8')) as Record<
    string,
    { chapter: number; verse: number; number_in_hafs: number[] }[]
  >
  return new Map(Object.values(file).flat().map((v) => [`${v.chapter}:${v.verse}`, [...v.number_in_hafs].sort((a, b) => a - b)]))
}
