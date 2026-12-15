import { getLocales } from 'expo-localization'
import type { ReadingId } from '../readings/registry'

export type Language = 'ar' | 'fr' | 'en'
export const LANGUAGES: Record<Language, string> = { ar: 'العربية', fr: 'Français', en: 'English' }

const en = {
  chooseReading: 'Choose your reading',
  chooseReadingHint: 'The Mushaf opens in this reading. You can change it later.',
  readings: {
    hafs: 'Hafs from Asim',
    warsh: 'Warsh from Nafi',
    qalun: 'Qalun from Nafi',
    shubah: 'Shubah from Asim',
    duri: 'Al-Duri from Abu Amr',
    susi: 'Al-Susi from Abu Amr',
    bazzi: 'Al-Bazzi from Ibn Kathir',
    qunbul: 'Qunbul from Ibn Kathir',
  } as Record<ReadingId, string>,
  listOnly: 'Verse list. The printed pages are not available yet.',
  index: 'Index',
  verses: 'Verses',
  settings: 'Settings',
  reading: 'Reading',
  surahs: 'Surahs',
  juzs: 'Juz',
  goTo: 'Go to',
  page: 'Page',
  juz: 'Juz',
  go: 'Go',
  goToHint: 'Page (1 to 604), or surah:verse, for example 2:255',
  notFound: 'This page or verse does not exist in this reading.',
  verseCount: (n: number) => (n === 1 ? '1 verse' : `${n} verses`),
  meccan: 'Meccan',
  medinan: 'Medinan',
  language: 'Language',
  theme: 'Colors',
  themes: { system: 'System', light: 'Light', sepia: 'Sepia', dark: 'Dark' },
  textSize: 'Text size',
  larger: 'Larger text',
  smaller: 'Smaller text',
  pages: 'Mushaf pages',
  pageState: { waiting: 'Waiting', loading: 'Downloading', offline: 'No network. The download continues later.', complete: 'All pages are on this phone', unavailable: 'Only the first pages are in this version' },
  pageNotHere: 'This page is not on the phone yet. Here are its verses.',
  back: 'Back',
  menu: 'Show or hide the menus',
  error: 'The Mushaf could not open.',
  retry: 'Try again',
}

type Strings = typeof en

const fr: Strings = {
  chooseReading: 'Choisissez votre lecture',
  chooseReadingHint: 'Le Mushaf s’ouvre dans cette lecture. Vous pouvez la changer plus tard.',
  readings: {
    hafs: 'Hafs d’après Asim',
    warsh: 'Warch d’après Nafi',
    qalun: 'Qaloun d’après Nafi',
    shubah: 'Chouba d’après Asim',
    duri: 'Al-Douri d’après Abou Amr',
    susi: 'As-Soussi d’après Abou Amr',
    bazzi: 'Al-Bazzi d’après Ibn Kathir',
    qunbul: 'Qounboul d’après Ibn Kathir',
  },
  listOnly: 'Liste de versets. Les pages imprimées ne sont pas encore disponibles.',
  index: 'Index',
  verses: 'Versets',
  settings: 'Réglages',
  reading: 'Lecture',
  surahs: 'Sourates',
  juzs: 'Juz',
  goTo: 'Aller à',
  page: 'Page',
  juz: 'Juz',
  go: 'Aller',
  goToHint: 'Page (1 à 604), ou sourate:verset, par exemple 2:255',
  notFound: 'Cette page ou ce verset n’existe pas dans cette lecture.',
  verseCount: (n) => (n <= 1 ? `${n} verset` : `${n} versets`),
  meccan: 'Mecquoise',
  medinan: 'Médinoise',
  language: 'Langue',
  theme: 'Couleurs',
  themes: { system: 'Système', light: 'Clair', sepia: 'Sépia', dark: 'Sombre' },
  textSize: 'Taille du texte',
  larger: 'Agrandir le texte',
  smaller: 'Réduire le texte',
  pages: 'Pages du Mushaf',
  pageState: { waiting: 'En attente', loading: 'Téléchargement', offline: 'Pas de réseau. Le téléchargement reprendra plus tard.', complete: 'Toutes les pages sont sur ce téléphone', unavailable: 'Cette version contient seulement les premières pages' },
  pageNotHere: 'Cette page n’est pas encore sur le téléphone. Voici ses versets.',
  back: 'Retour',
  menu: 'Afficher ou masquer les menus',
  error: 'Le Mushaf n’a pas pu s’ouvrir.',
  retry: 'Réessayer',
}

const ar: Strings = {
  chooseReading: 'اختر الرواية',
  chooseReadingHint: 'يفتح المصحف بهذه الرواية، ويمكنك تغييرها لاحقًا.',
  readings: {
    hafs: 'حفص عن عاصم',
    warsh: 'ورش عن نافع',
    qalun: 'قالون عن نافع',
    shubah: 'شعبة عن عاصم',
    duri: 'الدوري عن أبي عمرو',
    susi: 'السوسي عن أبي عمرو',
    bazzi: 'البزي عن ابن كثير',
    qunbul: 'قنبل عن ابن كثير',
  },
  listOnly: 'عرض الآيات فقط، فالصفحات المطبوعة غير متوفرة بعد.',
  index: 'الفهرس',
  verses: 'الآيات',
  settings: 'الإعدادات',
  reading: 'الرواية',
  surahs: 'السور',
  juzs: 'الأجزاء',
  goTo: 'انتقال',
  page: 'صفحة',
  juz: 'الجزء',
  go: 'اذهب',
  goToHint: 'رقم الصفحة (١ إلى ٦٠٤) أو السورة:الآية، مثل ٢:٢٥٥',
  notFound: 'هذه الصفحة أو الآية غير موجودة في هذه الرواية.',
  verseCount: (n) => `آياتها ${arabicDigits(n)}`,
  meccan: 'مكية',
  medinan: 'مدنية',
  language: 'اللغة',
  theme: 'الألوان',
  themes: { system: 'النظام', light: 'فاتح', sepia: 'بني فاتح', dark: 'داكن' },
  textSize: 'حجم الخط',
  larger: 'تكبير الخط',
  smaller: 'تصغير الخط',
  pages: 'صفحات المصحف',
  pageState: { waiting: 'في الانتظار', loading: 'جارٍ التنزيل', offline: 'لا يوجد اتصال، وسيستمر التنزيل لاحقًا.', complete: 'جميع الصفحات محفوظة في الهاتف', unavailable: 'هذه النسخة تحتوي على الصفحات الأولى فقط' },
  pageNotHere: 'هذه الصفحة ليست في الهاتف بعد، وهذه آياتها.',
  back: 'رجوع',
  menu: 'إظهار القوائم أو إخفاؤها',
  error: 'تعذر فتح المصحف.',
  retry: 'إعادة المحاولة',
}

export const STRINGS: Record<Language, Strings> = { ar, fr, en }
export const isLanguage = (value: unknown): value is Language => value === 'ar' || value === 'fr' || value === 'en'

export function phoneLanguage(): Language {
  for (const { languageCode } of getLocales()) if (isLanguage(languageCode)) return languageCode
  return 'en'
}

export const arabicDigits = (n: number) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)])
// Accepts Arabic and Persian digits from the keyboard.
export const latinDigits = (text: string) =>
  text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
