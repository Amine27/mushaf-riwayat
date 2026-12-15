import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { ScrollView } from 'react-native-gesture-handler'
import { Pack, type Ayah } from '../data/pack'
import { arabicDigits } from '../i18n'
import type { ReadingId } from '../readings/registry'
import { useApp } from '../state/app'
import { fontOf, Label, useReadingFonts } from './ui'

type Props = { reading: ReadingId; page: number; top: number; bottom: number; note?: string; onPress?: () => void }

// The verses of one page as a list, in the font of the reading. Each verse starts on its own line,
// so it cannot look like the printed page.
export function PageVerses({ reading, page, top, bottom, note, onPress }: Props) {
  const { theme, listTextSize, verse } = useApp()
  const fontReady = useReadingFonts([reading])
  const [content, setContent] = useState<{ pack: Pack; ayahs: Ayah[] } | null>(null)

  useEffect(() => {
    let current = true
    Pack.open(reading)
      .then(async (pack) => ({ pack, ayahs: await pack.pageAyahs(page) }))
      .then((next) => current && setContent(next))
      .catch((error) => console.warn('Verses', error))
    return () => {
      current = false
    }
  }, [reading, page])

  if (!content || !fontReady) return null
  const quran = { fontFamily: fontOf(reading), fontSize: listTextSize, lineHeight: listTextSize * 2.1, color: theme.text }
  return (
    <ScrollView contentContainerStyle={{ paddingTop: top + 16, paddingBottom: bottom + 24, paddingHorizontal: 20 }}>
      <Pressable onPress={onPress} disabled={!onPress} accessible={false}>
        {note && (
          <Label tone="soft" style={styles.note}>
            {note}
          </Label>
        )}
        {content.ayahs.map((a) => (
          <View key={a.id}>
            {a.ayah === 1 && a.page === page && (
              <View style={[styles.surah, { borderColor: theme.line }]}>
                <Text style={[styles.surahName, { color: theme.accent }]}>{`سورة ${content.pack.surahs[a.surah - 1].nameAr}`}</Text>
                {content.pack.hasBasmalaLine(a.surah) && <Text style={[quran, styles.basmala]}>{content.pack.basmala}</Text>}
              </View>
            )}
            <Text
              style={[quran, styles.verse, { borderColor: theme.line }, verse?.surah === a.surah && verse.ayah === a.ayah && { backgroundColor: theme.line }]}
            >
              {a.text}
              <Text style={{ color: theme.accent }}>{` ${arabicDigits(a.ayah)}`}</Text>
            </Text>
          </View>
        ))}
      </Pressable>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  note: { textAlign: 'center', marginBottom: 16 },
  surah: { alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1 },
  surahName: { fontSize: 22, fontWeight: '600', writingDirection: 'rtl' },
  basmala: { textAlign: 'center', writingDirection: 'rtl' },
  verse: { textAlign: 'right', writingDirection: 'rtl', paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
})
