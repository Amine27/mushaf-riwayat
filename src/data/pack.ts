import { Directory, File } from 'expo-file-system'
import { defaultDatabaseDirectory, importDatabaseFromAssetAsync, openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite'
import { endingBasmala, isBasmala } from './arabic/normalize'
import { getReading, type ReadingId } from '../readings/registry'

export type Surah = { surah: number; nameAr: string; nameEn: string; ayahCount: number; revelation: 'Meccan' | 'Medinan'; page: number }
export type Ayah = { id: number; surah: number; ayah: number; text: string; page: number; lastPage: number; juz: number }
export type JuzStart = { juz: number; surah: number; ayah: number; page: number; text: string }

const AYAH = 'id, surah, ayah, text, page, last_page AS lastPage, juz'
const opened = new Map<ReadingId, Promise<Pack>>()

// The Quran text of one reading. Verse numbers are the numbers of that reading.
export class Pack {
  private constructor(
    readonly reading: ReadingId,
    private readonly db: SQLiteDatabase,
    readonly surahs: Surah[],
    readonly basmala: string, // in the spelling of this reading
    private readonly basmalaIsVerse: boolean, // some readings count it as verse 1 of Al-Fatiha
  ) {}

  static open(reading: ReadingId): Promise<Pack> {
    let pack = opened.get(reading)
    if (!pack) {
      pack = Pack.load(reading)
      opened.set(reading, pack)
      pack.catch(() => opened.delete(reading))
    }
    return pack
  }

  private static async load(reading: ReadingId): Promise<Pack> {
    const { pack, packFile } = getReading(reading)
    // The name holds the content hash, so an app update with a corrected text opens the new file.
    const name = `pack-${reading}-${packFile.sha256.slice(0, 12)}.db`
    await importDatabaseFromAssetAsync(name, { assetId: pack })
    const db = await openDatabaseAsync(name)
    const surahs = await db.getAllAsync<Surah>(
      'SELECT surah, name_ar AS nameAr, name_en AS nameEn, ayah_count AS ayahCount, revelation, page FROM surahs ORDER BY surah',
    )
    if (surahs.length !== 114) throw new Error(`The ${reading} pack has ${surahs.length} surahs`)
    const verse = (sql: string) => db.getFirstAsync<{ text: string }>(`SELECT text FROM ayahs WHERE ${sql}`)
    // Verse 27:30 ends with the basmala, so every pack holds it in its own spelling.
    const source = await verse('surah = 27 AND ayah = (SELECT ayah FROM hafs_map WHERE surah = 27 AND hafs_ayah = 30)')
    const first = await verse('surah = 1 AND ayah = 1')
    removeOldFiles(reading, name)
    return new Pack(reading, db, surahs, endingBasmala(source!.text), isBasmala(first!.text))
  }

  // True when the print has a basmala line above the first verse of the surah.
  hasBasmalaLine(surah: number): boolean {
    return surah !== 9 && !(surah === 1 && this.basmalaIsVerse)
  }

  pageAyahs(page: number): Promise<Ayah[]> {
    return this.db.getAllAsync<Ayah>(`SELECT ${AYAH} FROM ayahs WHERE page <= ? AND last_page >= ? ORDER BY id`, page, page)
  }

  surahAyahs(surah: number): Promise<Ayah[]> {
    return this.db.getAllAsync<Ayah>(`SELECT ${AYAH} FROM ayahs WHERE surah = ? ORDER BY ayah`, surah)
  }

  ayah(surah: number, ayah: number): Promise<Ayah | null> {
    return this.db.getFirstAsync<Ayah>(`SELECT ${AYAH} FROM ayahs WHERE surah = ? AND ayah = ?`, surah, ayah)
  }

  juzStarts(): Promise<JuzStart[]> {
    return this.db.getAllAsync<JuzStart>(
      'SELECT juz, surah, ayah, page, text FROM ayahs WHERE id IN (SELECT MIN(id) FROM ayahs GROUP BY juz) ORDER BY juz',
    )
  }

  async toHafs(surah: number, ayah: number): Promise<number> {
    const row = await this.db.getFirstAsync<{ n: number }>('SELECT MAX(hafs_ayah) AS n FROM hafs_map WHERE surah = ? AND ayah = ?', surah, ayah)
    return row?.n ?? 1
  }

  async fromHafs(surah: number, hafsAyah: number): Promise<Ayah | null> {
    const row = await this.db.getFirstAsync<{ n: number }>('SELECT MIN(ayah) AS n FROM hafs_map WHERE surah = ? AND hafs_ayah = ?', surah, hafsAyah)
    return row ? this.ayah(surah, row.n) : null
  }
}

function removeOldFiles(reading: ReadingId, current: string) {
  for (const item of new Directory(`file://${defaultDatabaseDirectory}`).list()) {
    if (item instanceof File && item.name.startsWith(`pack-${reading}-`) && !item.name.startsWith(current)) item.delete()
  }
}

// The page of the same verse in another reading.
export async function samePlace(from: ReadingId, page: number, to: ReadingId): Promise<number> {
  const [source, target] = await Promise.all([Pack.open(from), Pack.open(to)])
  const ayahs = await source.pageAyahs(page)
  // The first verse that starts on this page is what the reader sees at the top.
  const first = ayahs.find((a) => a.page === page) ?? ayahs[0]
  if (!first) return page
  const found = await target.fromHafs(first.surah, await source.toHafs(first.surah, first.ayah))
  return found?.page ?? page
}
