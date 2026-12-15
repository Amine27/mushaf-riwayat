// Builds the text pack (SQLite) of each reading from the King Fahd Complex data files.
// Run with: npm run build:packs -- warsh hafs   (no argument builds all eight)

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expandSmallAlef, normalizeArabic, searchWords } from '../../src/data/arabic/normalize.ts'
import { alignToHafs, publishedMap, type HafsMap } from './lib/hafs-map.mts'
import { PAGE_COUNT, READING_IDS, READINGS, readSource, readVerses, recordFile, ROOT, wordFile, type ReadingId, type SourceVerse } from './lib/readings.mts'

const SURAHS = 114
const HAFS_VERSES = 6236
const PUBLISHED = ['warsh', 'qalun', 'duri', 'susi']
// Verse 1:1 of these readings follows the basmala, so it also links to Hafs 1:1.
const BASMALA_LINK = ['duri', 'susi']

function check(id: ReadingId, verses: SourceVerse[]) {
  const fail = (text: string) => {
    throw new Error(`${id}: ${text}`)
  }
  if (verses.length !== READINGS[id].verses) fail(`${verses.length} verses, expected ${READINGS[id].verses}`)
  let previous: SourceVerse | null = null
  for (const v of verses) {
    const at = `${v.surah}:${v.ayah}`
    const next: boolean = previous?.surah === v.surah ? v.ayah === previous.ayah + 1 : v.ayah === 1 && v.surah === (previous?.surah ?? 0) + 1
    if (!next) fail(`${at} does not follow ${previous?.surah}:${previous?.ayah}`)
    if (v.text === '' || /�|\d/.test(v.text)) fail(`${at} has a bad text`)
    if (/[^ؠ-ي\s]/.test(normalizeArabic(v.text))) fail(`${at} has an unknown character: ${normalizeArabic(v.text)}`)
    if (!(v.firstPage >= (previous?.lastPage ?? 1) && v.lastPage >= v.firstPage && v.lastPage <= PAGE_COUNT)) fail(`${at} has page ${v.firstPage}-${v.lastPage}`)
    if (!(v.juz >= (previous?.juz ?? 1) && v.juz <= 30)) fail(`${at} has juz ${v.juz}`)
    previous = v
  }
  if (previous?.surah !== SURAHS) fail(`the last surah is ${previous?.surah}`)
  const pages = new Set(verses.flatMap((v) => [v.firstPage, v.lastPage]))
  if (pages.size !== PAGE_COUNT) fail(`${pages.size} pages have a verse`)
}

function links(id: ReadingId, verses: SourceVerse[], hafs: SourceVerse[]): HafsMap {
  const own = alignToHafs(verses, hafs)
  if (PUBLISHED.includes(id)) {
    const published = publishedMap(id)
    if (published.size !== verses.length) throw new Error(`${id}: the published links have ${published.size} verses`)
    for (const [key, ayahs] of published) {
      const expected = key === '1:1' && BASMALA_LINK.includes(id) ? [1, ...ayahs] : ayahs
      if (own.get(key)?.join() !== expected.join()) throw new Error(`${id}: ${key} links to ${own.get(key)}, the published link is ${ayahs}`)
    }
  }
  const covered = new Set([...own].flatMap(([key, ayahs]) => ayahs.map((a) => `${key.split(':')[0]}:${a}`)))
  if (own.size !== verses.length || covered.size !== HAFS_VERSES) throw new Error(`${id}: the links cover ${covered.size} Hafs verses`)
  return own
}

function revelationPlaces(): Map<number, string> {
  const xml = readFileSync(join(ROOT, 'data/raw/text/quran-data.xml'), 'utf8')
  return new Map([...xml.matchAll(/<sura index="(\d+)"[^>]*type="([^"]+)"/g)].map((m) => [Number(m[1]), m[2]]))
}

function write(id: ReadingId, verses: SourceVerse[], hafs: SourceVerse[]) {
  const map = links(id, verses, hafs)
  const modern = new Map(hafs.map((v) => [`${v.surah}:${v.ayah}`, v.modern ?? '']))
  const linkCount = new Map<string, number>()
  for (const [key, ayahs] of map) for (const a of ayahs) linkCount.set(`${key.split(':')[0]}:${a}`, (linkCount.get(`${key.split(':')[0]}:${a}`) ?? 0) + 1)

  mkdirSync(join(ROOT, 'assets/packs'), { recursive: true })
  const path = join(ROOT, 'assets/packs', `${id}.db`)
  rmSync(path, { force: true })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA page_size = 4096;
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE surahs (surah INTEGER PRIMARY KEY, name_ar TEXT NOT NULL, name_en TEXT NOT NULL,
      ayah_count INTEGER NOT NULL, revelation TEXT NOT NULL, page INTEGER NOT NULL);
    CREATE TABLE ayahs (id INTEGER PRIMARY KEY, surah INTEGER NOT NULL, ayah INTEGER NOT NULL, text TEXT NOT NULL,
      page INTEGER NOT NULL, last_page INTEGER NOT NULL, juz INTEGER NOT NULL);
    CREATE UNIQUE INDEX ayahs_key ON ayahs (surah, ayah);
    CREATE INDEX ayahs_page ON ayahs (page);
    CREATE TABLE hafs_map (surah INTEGER NOT NULL, hafs_ayah INTEGER NOT NULL, ayah INTEGER NOT NULL,
      PRIMARY KEY (surah, hafs_ayah, ayah)) WITHOUT ROWID;
    CREATE INDEX hafs_map_own ON hafs_map (surah, ayah);
    CREATE VIRTUAL TABLE search USING fts5 (words, content = '', detail = 'none', prefix = '2 3 4',
      tokenize = 'unicode61 remove_diacritics 0');
  `)
  db.exec('BEGIN')
  const meta = db.prepare('INSERT INTO meta VALUES (?, ?)')
  meta.run('reading', id)
  meta.run('verses', String(verses.length))
  const origin = READINGS[id].svg ? 'github.com/thetruetruth/quran-data-kfgqpc' : 'github.com/nuqayah/qpc-fonts (Word file, version 20)'
  meta.run('source', `King Fahd Glorious Quran Printing Complex, through ${origin}`)
  const places = revelationPlaces()
  const surah = db.prepare('INSERT INTO surahs VALUES (?, ?, ?, ?, ?, ?)')
  for (let s = 1; s <= SURAHS; s++) {
    const own = verses.filter((v) => v.surah === s)
    surah.run(s, own[0].surahAr, own[0].surahEn, own.length, places.get(s)!, own[0].firstPage)
  }
  const ayah = db.prepare('INSERT INTO ayahs VALUES (?, ?, ?, ?, ?, ?, ?)')
  const link = db.prepare('INSERT INTO hafs_map VALUES (?, ?, ?)')
  const search = db.prepare('INSERT INTO search (rowid, words) VALUES (?, ?)')
  verses.forEach((v, i) => {
    const key = `${v.surah}:${v.ayah}`
    ayah.run(i + 1, v.surah, v.ayah, v.text, v.firstPage, v.lastPage, v.juz)
    const linked = map.get(key)!
    for (const a of linked) link.run(v.surah, a, v.ayah)
    // The modern spelling comes from Hafs, so it counts only where the Hafs verse has no other owner.
    const spelled = linked.filter((a) => linkCount.get(`${v.surah}:${a}`) === 1 && !(id !== 'hafs' && v.surah === 1 && a === 1)).map((a) => modern.get(`${v.surah}:${a}`) ?? '')
    const words = new Set([normalizeArabic(v.text), expandSmallAlef(v.text), ...spelled.map(normalizeArabic)].flatMap(searchWords))
    search.run(i + 1, [...words].join(' '))
  })
  db.exec('COMMIT')
  db.exec("INSERT INTO search (search) VALUES ('optimize')")
  db.exec('VACUUM')
  db.close()
  const bytes = readFileSync(path)
  console.log(`${id}: ${verses.length} verses, ${(bytes.length / 1e6).toFixed(1)} MB`)
  recordFile('packs', id, bytes)
}

const hafs = readVerses('hafs')
check('hafs', hafs)
const wanted = process.argv.slice(2) as ReadingId[]
for (const id of wanted.length > 0 ? wanted : READING_IDS) {
  readSource(`text/${id}.json`)
  if (!READINGS[id].svg) readSource(wordFile(id))
  if (PUBLISHED.includes(id)) readSource(`hafs-map/${id}.json`)
  const verses = readVerses(id)
  check(id, verses)
  write(id, verses, hafs)
}
