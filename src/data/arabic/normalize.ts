// Search forms of Arabic text. The pack builder and the app search use the same functions,
// so this file has no React Native or Node import.

// Quranic signs, tashkeel, superscript alef, tatweel and the small annotation marks.
const MARKS = /[ؐ-ؚـً-ٰٟۖ-ۭ࣓-ࣿ​-‏⁠﻿]/g

// One form per letter. A hamza often differs between readings and between spellings,
// so its carrier stays and the hamza itself goes.
export function normalizeArabic(text: string): string {
  return text
    .normalize('NFKC')
    .replace(MARKS, '')
    .replace(/[آأإٱٲٳٵ]/g, 'ا') // alef forms
    .replace(/[ؤٶ]/g, 'و') // waw with hamza
    .replace(/[ئىیےۓېٸٮ]/g, 'ي') // ya forms
    .replace(/ة/g, 'ه') // ta marbuta
    .replace(/ک/g, 'ك')
    .replace(/ڧ/g, 'ق') // Maghribi qaf
    .replace(/ڢ/g, 'ف') // Maghribi fa
    .replace(/[ءٴ]/g, '') // hamza alone
}

// The Uthmani spelling writes many long "a" sounds as a small alef over the line.
// This gives the common modern spelling: ٱلۡعَٰلَمِينَ to العالمين, ٱلصَّلَوٰةَ to الصلاه.
export function expandSmallAlef(text: string): string {
  return normalizeArabic(
    text
      .normalize('NFC')
      .replace(/و(?=[ً-ٟۖ-ۭ]*ٰ)/g, '') // waw that only carries the alef
      .replace(/ى(?=[ً-ٟۖ-ۭ]*ٰ)(?=\S)/g, 'ى') // ya carrier stays
      .replace(/(?<!ى[ً-ٟۖ-ۭ]*)ٰ/g, 'ا'),
  )
}

export const searchWords = (normalized: string) => normalized.split(/[^ؠ-ي]+/).filter(Boolean)

// An FTS5 query. Every word must be in the verse, and the last one can be incomplete.
// Words hold Arabic letters only, so the quotes cannot be escaped.
export function searchMatch(query: string): string | null {
  const words = searchWords(normalizeArabic(query))
  if (words.length === 0) return null
  return words.map((w, i) => (i === words.length - 1 ? `"${w}"*` : `"${w}"`)).join(' AND ')
}

export const isBasmala = (text: string) => normalizeArabic(text) === normalizeArabic('بسم الله الرحمن الرحيم')

// The basmala at the end of verse 27:30, exactly as the verse spells it.
export function endingBasmala(verse: string): string {
  const basmala = verse.trim().split(/\s+/).slice(-4).join(' ')
  if (!isBasmala(basmala)) throw new Error('The verse does not end with the basmala')
  return basmala
}
