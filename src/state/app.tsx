import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { useColorScheme } from 'react-native'
import { getPosition, getSetting, setPosition, setSetting } from '../data/personal'
import { samePlace } from '../data/pack'
import { isLanguage, phoneLanguage, STRINGS, type Language } from '../i18n'
import { isReadingId, type ReadingId } from '../readings/registry'
import { isThemeSetting, THEMES, type ThemeSetting } from '../theme'

export type Verse = { surah: number; ayah: number }

function useAppState() {
  const [reading, setReadingState] = useState<ReadingId | null>(() => {
    const saved = getSetting('reading')
    return isReadingId(saved) ? saved : null
  })
  const [page, setPageState] = useState(() => (reading ? (getPosition(reading) ?? 1) : 1))
  const [language, setLanguageState] = useState<Language>(() => {
    const saved = getSetting('language')
    return isLanguage(saved) ? saved : phoneLanguage()
  })
  const [themeSetting, setThemeState] = useState<ThemeSetting>(() => {
    const saved = getSetting('theme')
    return isThemeSetting(saved) ? saved : 'system'
  })
  const [listTextSize, setListTextSizeState] = useState(() => Number(getSetting('listTextSize')) || 26)
  const scheme = useColorScheme()
  const theme = THEMES[themeSetting === 'system' ? (scheme === 'dark' ? 'dark' : 'light') : themeSetting]

  // The verse that the pages highlight, for example after "go to 2:255".
  const [verse, setVerse] = useState<Verse | null>(null)

  const goTo = useCallback(
    (next: number, nextVerse: Verse | null = null) => {
      setPageState(next)
      setVerse(nextVerse)
      if (reading) setPosition(reading, next)
    },
    [reading],
  )

  // Opens the new reading at the verse that was on screen. The first choice opens page 1.
  const setReading = useCallback(
    async (next: ReadingId) => {
      const nextPage = reading ? await samePlace(reading, page, next) : (getPosition(next) ?? 1)
      setSetting('reading', next)
      setPosition(next, nextPage)
      setPageState(nextPage)
      setVerse(null)
      setReadingState(next)
    },
    [reading, page],
  )

  const setLanguage = useCallback((next: Language) => {
    setSetting('language', next)
    setLanguageState(next)
  }, [])
  const setTheme = useCallback((next: ThemeSetting) => {
    setSetting('theme', next)
    setThemeState(next)
  }, [])
  const setListTextSize = useCallback((next: number) => {
    setSetting('listTextSize', String(next))
    setListTextSizeState(next)
  }, [])

  return useMemo(
    () => ({
      reading, setReading, page, verse, setVerse, goTo, language, setLanguage, t: STRINGS[language], rtl: language === 'ar',
      theme, themeSetting, setTheme, listTextSize, setListTextSize,
    }),
    [reading, setReading, page, verse, setVerse, goTo, language, setLanguage, theme, themeSetting, setTheme, listTextSize, setListTextSize],
  )
}

const AppContext = createContext<ReturnType<typeof useAppState> | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  return <AppContext.Provider value={useAppState()}>{children}</AppContext.Provider>
}

export function useApp() {
  const app = useContext(AppContext)
  if (!app) throw new Error('useApp needs AppProvider')
  return app
}
