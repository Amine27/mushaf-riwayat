import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button, fontOf, Label, Screen, useReadingFonts } from '../components/ui'
import { Pack, type JuzStart, type Surah } from '../data/pack'
import { arabicDigits, latinDigits } from '../i18n'
import { PAGE_COUNT } from '../mushaf/use-pages'
import type { ReadingId } from '../readings/registry'
import { useApp, type Verse } from '../state/app'

export default function Contents() {
  const { reading } = useApp()
  return reading && <Lists reading={reading} />
}

function Lists({ reading }: { reading: ReadingId }) {
  const { page, goTo, t, theme, language, rtl } = useApp()
  const insets = useSafeAreaInsets()
  useReadingFonts([reading])
  const [data, setData] = useState<{ pack: Pack; juzs: JuzStart[] } | null>(null)
  const [tab, setTab] = useState<'surahs' | 'juzs'>('surahs')
  const [query, setQuery] = useState('')
  const [notFound, setNotFound] = useState(false)

  useEffect(() => {
    Pack.open(reading)
      .then(async (pack) => setData({ pack, juzs: await pack.juzStarts() }))
      .catch((error) => console.warn('Index', error))
  }, [reading])

  const open = (target: number, verse: Verse | null = null) => {
    goTo(target, verse)
    router.dismissTo('/')
  }

  // The submit event has the final text. The state can be one keystroke behind.
  const go = async (text: string) => {
    const numbers = latinDigits(text).match(/\d+/g)?.map(Number) ?? []
    if (numbers.length === 1 && numbers[0] >= 1 && numbers[0] <= PAGE_COUNT) return open(numbers[0])
    const found = numbers.length === 2 ? await data?.pack.ayah(numbers[0], numbers[1]) : null
    if (found) return open(found.page, { surah: found.surah, ayah: found.ayah })
    setNotFound(true)
  }

  const number = (n: number) => (language === 'ar' ? arabicDigits(n) : String(n))
  const row = (key: number, title: string, detail: string, target: number, active: boolean, verse?: Verse) => (
    <Pressable
      onPress={() => open(target, verse)}
      accessibilityRole="button"
      android_ripple={{ color: theme.line }}
      style={[styles.row, { borderColor: theme.line }]}
    >
      <Label tone={active ? 'accent' : 'soft'} bold={active} style={styles.number}>
        {number(key)}
      </Label>
      <View style={styles.fill}>
        <Label bold tone={active ? 'accent' : 'text'}>
          {title}
        </Label>
        <Label tone="soft" size={13}>
          {detail}
        </Label>
      </View>
      <Label tone="soft">{number(target)}</Label>
    </Pressable>
  )

  const surahRow = ({ item, index }: { item: Surah; index: number }) => {
    const next = data!.pack.surahs[index + 1]
    const active = item.page <= page && (!next || next.page > page)
    const title = language === 'ar' ? item.nameAr : `${item.nameEn}  ${item.nameAr}`
    return row(item.surah, title, `${item.revelation === 'Meccan' ? t.meccan : t.medinan}, ${t.verseCount(item.ayahCount)}`.replace(',', language === 'ar' ? '،' : ','), item.page, active)
  }

  const juzRow = ({ item, index }: { item: JuzStart; index: number }) => {
    const next = data!.juzs[index + 1]
    const active = item.page <= page && (!next || next.page > page)
    const surah = data!.pack.surahs[item.surah - 1]
    return (
      <View>
        {row(item.juz, `${t.juz} ${number(item.juz)}`, `${language === 'ar' ? surah.nameAr : surah.nameEn} ${number(item.ayah)}`, item.page, active, item)}
        <Text numberOfLines={1} style={[styles.start, { color: theme.text, fontFamily: fontOf(reading), textAlign: rtl ? 'left' : 'right' }]}>
          {item.text}
        </Text>
      </View>
    )
  }

  const listStyle = { paddingBottom: insets.bottom + 16 }
  return (
    <Screen title={t.index}>
      <View style={styles.tools}>
        <View style={styles.line}>
          <TextInput
            value={query}
            onChangeText={(text) => {
              setQuery(text)
              setNotFound(false)
            }}
            onSubmitEditing={(e) => go(e.nativeEvent.text)}
            keyboardType="numbers-and-punctuation"
            returnKeyType="go"
            placeholder={t.goTo}
            placeholderTextColor={theme.soft}
            accessibilityLabel={t.goToHint}
            style={[styles.input, { color: theme.text, borderColor: notFound ? theme.accent : theme.line }]}
          />
          <Button label={t.go} onPress={() => go(query)} disabled={!query.trim()} />
        </View>
        <Label size={13} tone={notFound ? 'accent' : 'soft'} accessibilityLiveRegion="polite">
          {notFound ? t.notFound : t.goToHint}
        </Label>
        <View style={styles.line}>
          <Button style={styles.fill} label={t.surahs} active={tab === 'surahs'} onPress={() => setTab('surahs')} />
          <Button style={styles.fill} label={t.juzs} active={tab === 'juzs'} onPress={() => setTab('juzs')} />
        </View>
      </View>
      {data &&
        (tab === 'surahs' ? (
          <FlatList key="surahs" data={data.pack.surahs} keyExtractor={(s) => String(s.surah)} renderItem={surahRow} contentContainerStyle={listStyle} keyboardShouldPersistTaps="handled" />
        ) : (
          <FlatList key="juzs" data={data.juzs} keyExtractor={(j) => String(j.juz)} renderItem={juzRow} contentContainerStyle={listStyle} keyboardShouldPersistTaps="handled" />
        ))}
    </Screen>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  tools: { padding: 16, gap: 10 },
  line: { flexDirection: 'row', gap: 10 },
  input: { flex: 1, minHeight: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingHorizontal: 16, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
  number: { width: 36, textAlign: 'center' },
  start: { fontSize: 20, lineHeight: 42, paddingHorizontal: 16, writingDirection: 'rtl' },
})
