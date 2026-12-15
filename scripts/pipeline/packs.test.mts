// Checks the built packs against the source files. Run npm run build:packs first.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import { endingBasmala, isBasmala, normalizeArabic, searchMatch } from '../../src/data/arabic/normalize.ts'
import { RAW, READING_IDS, ROOT, wordFile, type ReadingId } from './lib/readings.mts'

const open = (id: ReadingId) => new DatabaseSync(join(ROOT, 'assets/packs', `${id}.db`), { readOnly: true })
type Row = { surah: number; ayah: number; text: string }

const find = (db: DatabaseSync, query: string) =>
  db
    .prepare('SELECT surah, ayah, text FROM ayahs WHERE id IN (SELECT rowid FROM search WHERE search MATCH ?) ORDER BY id')
    .all(searchMatch(query)!) as Row[]

// The text of the Word file without the surah names and the basmala lines.
function wordText(id: ReadingId) {
  const xml = strFromU8(unzipSync(readFileSync(join(RAW, wordFile(id))))['word/document.xml'])
  const text = xml.replace(/<w:br[^>]*>|<\/w:p>/g, '\n').replace(/<wp[^>]*>[^<]+/g, '').replace(/<[^>]+>/g, '')
  const lines = text.normalize('NFC').split('\n').map((l) => l.trim()).filter((l) => l !== '')
  const basmalaIsVerse = lines[1].endsWith('١')
  const kept = lines.filter((l, i) => !l.startsWith('سُورَةُ ') && !(lines[i - 1]?.startsWith('سُورَةُ ') && isBasmala(l)) || (i === 1 && basmalaIsVerse))
  // The one reviewed correction, see CORRECTIONS in word.mts.
  return kept.join('\n').replace(id === 'qunbul' ? 'أُنزَلَ'.normalize('NFC') : /$^/, 'أُنزِلَ')
}

for (const id of READING_IDS) {
  test(`${id}: the whole text is the source text`, () => {
    // Reads the raw file again, without the builder code, so a builder bug cannot hide here.
    const raw = wordText(id)
    // The signs of these three follow the print, see the next test.
    const signs = ['warsh', 'qalun', 'duri'].includes(id) ? /[ۖۗۘۙۚۛ۞۩]/g : /$^/g
    const clean = (s: string) => s.normalize('NFC').replace(signs, '').replace(/[٠-٩\s\u00a0\u200f]/g, '')
    const db = open(id)
    const rows = db.prepare('SELECT text FROM ayahs ORDER BY id').all() as Row[]
    assert.equal(clean(rows.map((r) => r.text).join('')), clean(raw))
    db.close()
  })

  test(`${id}: search works with every spelling`, () => {
    const db = open(id)
    const fatiha = id === 'hafs' || id === 'shubah' || id === 'bazzi' || id === 'qunbul' ? 2 : 1
    const keys = (q: string) => find(db, q).map((r) => `${r.surah}:${r.ayah}`)
    for (const q of ['العالمين', 'العلمين', 'ٱلۡعَٰلَمِينَ', 'العالم']) assert.ok(keys(q).includes(`1:${fatiha}`), `${q} must find 1:${fatiha}`)
    assert.deepEqual(keys('الحمد لله رب العالمين').slice(0, 1), [`1:${fatiha}`])
    for (const q of ['صراط', 'الصراط']) assert.ok(keys(q).some((k) => k.startsWith('1:')), `${q} must find Al-Fatiha`)
    for (const q of ['الصلاة', 'الصلاه', 'الصلوة', 'الصَّلَاةَ']) assert.ok(keys(q).some((k) => /^2:[23]$/.test(k)), `${q} must find 2:2 or 2:3`)
    assert.ok(keys('الكتاب').length > 100, 'الكتاب')
    assert.ok(keys('يؤمنون بالغيب').some((k) => /^2:[23]$/.test(k)), 'يؤمنون بالغيب')
    assert.equal(searchMatch('abc "x" *'), null)
    db.close()
  })

  test(`${id}: the basmala line comes from verse 27:30`, () => {
    const db = open(id)
    const text = (sql: string) => (db.prepare(`SELECT text FROM ayahs WHERE ${sql}`).get() as { text: string }).text
    assert.ok(endingBasmala(text('surah = 27 AND ayah = (SELECT ayah FROM hafs_map WHERE surah = 27 AND hafs_ayah = 30)')))
    assert.equal(isBasmala(text('surah = 1 AND ayah = 1')), ['hafs', 'shubah', 'bazzi', 'qunbul'].includes(id))
    db.close()
  })

  test(`${id}: every verse has a Hafs link and every page has a verse`, () => {
    const db = open(id)
    const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n
    assert.equal(n('SELECT COUNT(*) n FROM ayahs a WHERE NOT EXISTS (SELECT 1 FROM hafs_map m WHERE m.surah = a.surah AND m.ayah = a.ayah)'), 0)
    assert.equal(n('SELECT COUNT(DISTINCT surah * 1000 + hafs_ayah) n FROM hafs_map'), 6236)
    assert.equal(n('WITH RECURSIVE p(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM p WHERE x < 604) SELECT COUNT(*) n FROM p WHERE NOT EXISTS (SELECT 1 FROM ayahs WHERE x BETWEEN page AND last_page)'), 0)
    assert.equal(n("SELECT COUNT(*) n FROM surahs WHERE revelation NOT IN ('Meccan', 'Medinan')"), 0)
    db.close()
  })
}

// The numbers come from the pages: every sign of the print was counted by its shape.
test('the signs are the signs of the print', () => {
  const counts = (id: ReadingId) => {
    const db = open(id)
    const text = (db.prepare('SELECT text FROM ayahs').all() as Row[]).map((r) => r.text).join('')
    db.close()
    return Object.fromEntries([...'ۖۗۚۘۛ۞۩'].map((s) => [s, text.split(s).length - 1]))
  }
  assert.deepEqual(counts('duri'), { 'ۖ': 1682, 'ۗ': 436, 'ۚ': 2197, 'ۘ': 26, 'ۛ': 14, '۞': 433, '۩': 15 })
  for (const [id, sections] of [['warsh', 435], ['qalun', 441]] as const) {
    const { '۞': section, '۩': prostration } = counts(id)
    assert.deepEqual([section, prostration], [sections, 11])
  }
})

const linked = (id: ReadingId, surah: number, ayah: number) => {
  const db = open(id)
  const rows = db.prepare('SELECT hafs_ayah FROM hafs_map WHERE surah = ? AND ayah = ? ORDER BY hafs_ayah').all(surah, ayah) as { hafs_ayah: number }[]
  db.close()
  return rows.map((r) => r.hafs_ayah)
}

test('verse 71:26 of Al-Susi ends as in the print, page 571', () => {
  const db = open('susi')
  const { text } = db.prepare('SELECT text FROM ayahs WHERE surah = 71 AND ayah = 26').get() as Row
  db.close()
  assert.ok(text.endsWith('نَارٗا'), text)
})

test('known numbering differences', () => {
  assert.deepEqual(linked('hafs', 1, 1), [1])
  assert.deepEqual(linked('warsh', 1, 1), [1, 2])
  assert.deepEqual(linked('warsh', 1, 6), [7])
  assert.deepEqual(linked('warsh', 1, 7), [7])
  assert.deepEqual(linked('warsh', 2, 1), [1, 2])
  assert.deepEqual(linked('duri', 67, 9), [9])
  assert.deepEqual(linked('duri', 67, 10), [9])
})

test('the normal form keeps Arabic letters only', () => {
  assert.equal(normalizeArabic('ٱلصَّلَوٰةَ'), 'الصلوه')
  assert.equal(normalizeArabic('شَےْءٖ'), 'شي')
})
