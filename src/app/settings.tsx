import { router } from 'expo-router'
import { useEffect, useState, type ReactNode } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button, fontOf, Label, Screen, useReadingFonts } from '../components/ui'
import { LANGUAGES, type Language } from '../i18n'
import { PageStore, type Progress } from '../mushaf/page-store'
import { getReading, type ReadingId } from '../readings/registry'
import { useApp } from '../state/app'
import type { ThemeSetting } from '../theme'

const SIZES = { min: 18, max: 48, step: 4 }

export default function Settings() {
  const { reading, language, setLanguage, theme, themeSetting, setTheme, listTextSize, setListTextSize, t } = useApp()
  const insets = useSafeAreaInsets()
  if (!reading) return null
  return (
    <Screen title={t.settings}>
      <ScrollView contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}>
        <Section title={t.reading}>
          <Button label={t.readings[reading]} onPress={() => router.push('/choose-reading')} />
          {getReading(reading).editionAr && <Text style={[styles.edition, { color: theme.soft }]}>{getReading(reading).editionAr}</Text>}
          <Pages reading={reading} />
        </Section>
        <Section title={t.language}>
          <View style={styles.row}>
            {(Object.keys(LANGUAGES) as Language[]).map((l) => (
              <Button key={l} style={styles.fill} label={LANGUAGES[l]} active={l === language} onPress={() => setLanguage(l)} />
            ))}
          </View>
        </Section>
        <Section title={t.theme}>
          <View style={styles.row}>
            {(Object.keys(t.themes) as ThemeSetting[]).map((name) => (
              <Button key={name} style={styles.half} label={t.themes[name]} active={name === themeSetting} onPress={() => setTheme(name)} />
            ))}
          </View>
        </Section>
        <Section title={t.textSize}>
          <View style={styles.row}>
            <Button style={styles.fill} label="−" accessibilityLabel={t.smaller} disabled={listTextSize <= SIZES.min} onPress={() => setListTextSize(listTextSize - SIZES.step)} />
            <Button style={styles.fill} label="+" accessibilityLabel={t.larger} disabled={listTextSize >= SIZES.max} onPress={() => setListTextSize(listTextSize + SIZES.step)} />
          </View>
          <Sample reading={reading} />
        </Section>
      </ScrollView>
    </Screen>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Label bold tone="soft" accessibilityRole="header">
        {title}
      </Label>
      {children}
    </View>
  )
}

function Sample({ reading }: { reading: ReadingId }) {
  const { listTextSize, theme } = useApp()
  if (!useReadingFonts([reading])) return null
  return (
    <Text style={[styles.sample, { color: theme.text, fontFamily: fontOf(reading), fontSize: listTextSize, lineHeight: listTextSize * 2.1 }]}>
      {getReading(reading).sampleAr}
    </Text>
  )
}

function Pages({ reading }: { reading: ReadingId }) {
  const { t } = useApp()
  const [progress, setProgress] = useState<Progress | null>(null)
  const hasPages = getReading(reading).pageFile !== null

  useEffect(() => {
    if (!hasPages) return
    let stop: (() => void) | undefined
    let current = true
    PageStore.open(reading)
      .then((store) => {
        if (!current) return
        setProgress(store.progress())
        stop = store.subscribe(setProgress)
      })
      .catch((error) => console.warn('Pages', error))
    return () => {
      current = false
      stop?.()
    }
  }, [reading, hasPages])

  if (!hasPages) return <Label tone="soft">{t.listOnly}</Label>
  if (!progress) return null
  const percent = progress.state === 'loading' || progress.state === 'offline' ? ` ${Math.floor((100 * progress.done) / progress.total)}%` : ''
  return <Label tone="soft">{`${t.pages}: ${t.pageState[progress.state]}${percent}`}</Label>
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { padding: 16, gap: 28 },
  section: { gap: 10 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  half: { flexGrow: 1, flexBasis: '40%' },
  edition: { writingDirection: 'rtl', textAlign: 'center' },
  sample: { textAlign: 'center', writingDirection: 'rtl' },
})
