import { useKeepAwake } from 'expo-keep-awake'
import { NavigationBar } from 'expo-navigation-bar'
import { Redirect, router, useFocusEffect } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useCallback, useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context'
import { PageVerses } from '../components/page-verses'
import { Button, Label } from '../components/ui'
import { VersePager } from '../components/verse-pager'
import { Pack, type Ayah } from '../data/pack'
import { arabicDigits } from '../i18n'
import { MushafPager } from '../mushaf/mushaf-pager'
import { getReading, type ReadingId } from '../readings/registry'
import { useApp } from '../state/app'

export default function Index() {
  const { reading } = useApp()
  return reading ? <Mushaf key={reading} reading={reading} /> : <Redirect href="/choose-reading" />
}

function Mushaf({ reading }: { reading: ReadingId }) {
  const { page, verse, goTo, setVerse, theme, t, language, rtl } = useApp()
  const insets = useSafeAreaInsets()
  // The largest top inset so far. It stays the same when the bars hide, so the page does not move.
  // On the very first launch, the value at start can still be 0.
  const [notch, setNotch] = useState(initialWindowMetrics?.insets.top ?? 0)
  if (insets.top > notch) setNotch(insets.top)
  const hasPages = getReading(reading).pageFile !== null
  const [listView, setListView] = useState(!hasPages)
  const [bars, setBars] = useState(false)
  const [focused, setFocused] = useState(true)
  const [place, setPlace] = useState<{ page: number; surah: string; juz: number } | null>(null)
  useKeepAwake()

  useFocusEffect(
    useCallback(() => {
      setFocused(true)
      return () => {
        setFocused(false)
        setBars(false)
      }
    }, []),
  )

  useEffect(() => {
    let current = true
    Pack.open(reading)
      .then(async (pack) => {
        const ayahs = await pack.pageAyahs(page)
        const first: Ayah | undefined = ayahs.find((a) => a.page === page) ?? ayahs[0]
        if (!current || !first) return
        const { nameAr, nameEn } = pack.surahs[first.surah - 1]
        setPlace({ page, surah: language === 'ar' ? nameAr : nameEn, juz: first.juz })
      })
      .catch((error) => console.warn('Place', error))
    return () => {
      current = false
    }
  }, [reading, page, language])

  const toggle = () => setBars((b) => !b)
  const turn = (next: number) => {
    setBars(false)
    goTo(next)
  }
  const number = (n: number) => (language === 'ar' ? arabicDigits(n) : String(n))
  const where = `${place?.surah ?? ''}، ${t.juz} ${place ? number(place.juz) : ''}، ${t.page} ${number(page)}`.replaceAll('،', language === 'ar' ? '،' : ',')
  const hidden = focused && !bars
  const bar = [styles.bar, { backgroundColor: theme.bar, borderColor: theme.line, direction: rtl ? ('rtl' as const) : ('ltr' as const) }]

  return (
    <View style={[styles.fill, { backgroundColor: theme.paper }]}>
      <StatusBar hidden={hidden} style={theme.name === 'dark' ? 'light' : 'dark'} />
      <NavigationBar hidden={hidden} style={theme.name === 'dark' ? 'light' : 'dark'} />
      {listView ? (
        <VersePager reading={reading} page={page} onPage={turn} onTap={toggle} top={notch} bottom={0} note={hasPages ? undefined : t.listOnly} />
      ) : (
        <MushafPager
          reading={reading}
          page={page}
          onPage={turn}
          onTap={toggle}
          onVerse={(surah, ayah) => setVerse({ surah, ayah })}
          selected={verse}
          theme={theme}
          margin={notch}
          label={where}
          hint={t.menu}
          renderMissing={(p) => <PageVerses reading={reading} page={p} top={notch} bottom={0} note={t.pageNotHere} />}
        />
      )}
      {bars && (
        <>
          <View style={[bar, styles.top, { paddingTop: insets.top + 8 }]}>
            <View style={styles.fill}>
              <Label bold size={18}>
                {place?.surah ?? ''}
              </Label>
              <Label tone="soft" size={14}>{`${t.juz} ${place ? number(place.juz) : ''}   ${t.page} ${number(page)}`}</Label>
            </View>
            <Button label={language === 'ar' ? getReading(reading).nameAr : t.readings[reading]} onPress={() => router.push('/choose-reading')} />
          </View>
          <View style={[bar, styles.bottom, { paddingBottom: insets.bottom + 8 }]}>
            <Button style={styles.fill} label={t.index} onPress={() => router.push('/contents')} />
            {hasPages && <Button style={styles.fill} label={t.verses} active={listView} onPress={() => setListView((v) => !v)} />}
            <Button style={styles.fill} label={t.settings} onPress={() => router.push('/settings')} />
          </View>
        </>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  top: { top: 0, paddingBottom: 8, borderBottomWidth: 1 },
  bottom: { bottom: 0, paddingTop: 8, borderTopWidth: 1 },
})
