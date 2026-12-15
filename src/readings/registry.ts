import files from './files.json'

export type ReadingId = 'hafs' | 'shubah' | 'warsh' | 'qalun' | 'duri' | 'susi' | 'bazzi' | 'qunbul'

type BuiltFile = { sha256: string; bytes: number }

export type Reading = {
  id: ReadingId
  nameAr: string
  fullNameAr: string
  editionAr: string // the edition of the pages
  sampleAr: string // the same words in each reading, in its own spelling
  font: number
  pack: number
  starterPages: number // the first pages, bundled
  packFile: BuiltFile
  pageFile: BuiltFile
}

const packs = files.packs as Record<ReadingId, BuiltFile>
const pages = files.pages as Record<ReadingId, BuiltFile>

const entry = (
  id: ReadingId,
  nameAr: string,
  fullNameAr: string,
  editionAr: string,
  sampleAr: string,
  font: number,
  pack: number,
  starterPages: number,
): Reading => ({ id, nameAr, fullNameAr, editionAr, sampleAr, font, pack, starterPages, packFile: packs[id], pageFile: pages[id] })

const KFC = 'مصحف المدينة النبوية، مجمع الملك فهد'
// No print file is available for these, so the pages use the official text, lines and font.
const KFC_TEXT = 'نص مجمع الملك فهد وخطه، ١٤٤٣هـ، بأسطر مصحف المدينة'

/* eslint-disable @typescript-eslint/no-require-imports -- Metro needs a literal require for each asset */
export const READINGS: Reading[] = [
  entry('hafs', 'حفص', 'حفص عن عاصم', `${KFC}، ١٤٤١هـ`, 'مَٰلِكِ يَوۡمِ ٱلدِّينِ', require('../../assets/fonts/hafs.ttf'), require('../../assets/packs/hafs.db'), require('../../assets/pages/hafs.pages')),
  entry('warsh', 'ورش', 'ورش عن نافع', `${KFC}، ١٤٤٢هـ`, 'مَلِكِ يَوْمِ اِ۬لدِّينِۖ', require('../../assets/fonts/warsh.ttf'), require('../../assets/packs/warsh.db'), require('../../assets/pages/warsh.pages')),
  entry('qalun', 'قالون', 'قالون عن نافع', `${KFC}، ١٤٤٣هـ`, 'مَلِكِ يَوْمِ اِ۬لدِّينِۖ', require('../../assets/fonts/qalun.ttf'), require('../../assets/packs/qalun.db'), require('../../assets/pages/qalun.pages')),
  entry('shubah', 'شعبة', 'شعبة عن عاصم', `${KFC}، ١٤٤٣هـ`, 'مَٰلِكِ يَوۡمِ ٱلدِّينِ', require('../../assets/fonts/shubah.ttf'), require('../../assets/packs/shubah.db'), require('../../assets/pages/shubah.pages')),
  entry('duri', 'الدوري', 'الدوري عن أبي عمرو', `${KFC}، ١٤٤٣هـ`, 'مَلِكِ يَوۡمِ اِ۬لدِّينِ', require('../../assets/fonts/duri.ttf'), require('../../assets/packs/duri.db'), require('../../assets/pages/duri.pages')),
  entry('susi', 'السوسي', 'السوسي عن أبي عمرو', KFC_TEXT, 'مَّلِكِ يَوۡمِ اِ۬لدِّينِ', require('../../assets/fonts/susi.ttf'), require('../../assets/packs/susi.db'), require('../../assets/pages/susi.pages')),
  entry('bazzi', 'البزي', 'البزي عن ابن كثير', KFC_TEXT, 'مَلِكِ يَوۡمِ ٱلدِّينِ', require('../../assets/fonts/bazzi.ttf'), require('../../assets/packs/bazzi.db'), require('../../assets/pages/bazzi.pages')),
  entry('qunbul', 'قنبل', 'قنبل عن ابن كثير', KFC_TEXT, 'مَلِكِ يَوۡمِ ٱلدِّينِ', require('../../assets/fonts/qunbul.ttf'), require('../../assets/packs/qunbul.db'), require('../../assets/pages/qunbul.pages')),
]
/* eslint-enable @typescript-eslint/no-require-imports */

export const getReading = (id: ReadingId): Reading => READINGS.find((r) => r.id === id)!
export const isReadingId = (value: unknown): value is ReadingId => READINGS.some((r) => r.id === value)
