import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite'

// Personal data has its own file. A new Quran text or page file never touches it.
// MIGRATIONS only grows. Each entry runs once, in order.
const MIGRATIONS = [
  `CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
   CREATE TABLE positions (reading TEXT PRIMARY KEY, page INTEGER NOT NULL, updated_at TEXT NOT NULL) WITHOUT ROWID;`,
]

let db: SQLiteDatabase | null = null

export function personalDb(): SQLiteDatabase {
  if (db) return db
  const opened = openDatabaseSync('personal.db')
  opened.execSync('PRAGMA journal_mode = WAL')
  const version = opened.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0
  for (let i = version; i < MIGRATIONS.length; i++) {
    opened.withTransactionSync(() => opened.execSync(`${MIGRATIONS[i]} PRAGMA user_version = ${i + 1};`))
  }
  db = opened
  return opened
}

export type SettingKey = 'reading' | 'language' | 'theme' | 'listTextSize'

export const getSetting = (key: SettingKey): string | null =>
  personalDb().getFirstSync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key)?.value ?? null

export function setSetting(key: SettingKey, value: string) {
  personalDb().runSync('INSERT INTO settings VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value)
}

export const getPosition = (reading: string): number | null =>
  personalDb().getFirstSync<{ page: number }>('SELECT page FROM positions WHERE reading = ?', reading)?.page ?? null

export function setPosition(reading: string, page: number) {
  personalDb().runSync(
    'INSERT INTO positions VALUES (?, ?, ?) ON CONFLICT (reading) DO UPDATE SET page = excluded.page, updated_at = excluded.updated_at',
    reading,
    page,
    new Date().toISOString(),
  )
}
