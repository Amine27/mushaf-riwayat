import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { fontOf, Label, Screen, useReadingFonts } from '../components/ui'
import { READINGS, type ReadingId } from '../readings/registry'
import { useApp } from '../state/app'

const ALL = READINGS.map((r) => r.id)

export default function ChooseReading() {
  const { reading, setReading, theme, t, language } = useApp()
  const insets = useSafeAreaInsets()
  const fontsReady = useReadingFonts(ALL)
  const [opening, setOpening] = useState<ReadingId | null>(null)
  const [failed, setFailed] = useState(false)

  const choose = async (id: ReadingId) => {
    if (opening) return
    setOpening(id)
    setFailed(false)
    try {
      if (id !== reading) await setReading(id)
      router.dismissTo('/')
    } catch (error) {
      console.warn('Reading', error)
      setFailed(true)
      setOpening(null)
    }
  }

  return (
    <Screen title={t.chooseReading}>
      <ScrollView contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 16 }]}>
        <Label tone={failed ? 'accent' : 'soft'}>{failed ? t.error : t.chooseReadingHint}</Label>
        {READINGS.map((r) => {
          const active = r.id === reading || r.id === opening
          return (
            <Pressable
              key={r.id}
              onPress={() => choose(r.id)}
              accessibilityRole="button"
              accessibilityLabel={t.readings[r.id]}
              accessibilityState={{ selected: r.id === reading, busy: r.id === opening }}
              android_ripple={{ color: theme.line }}
              style={[styles.card, { borderColor: active ? theme.accent : theme.line, backgroundColor: theme.paper }]}
            >
              <View style={styles.names}>
                <Label bold size={18}>
                  {language === 'ar' ? r.fullNameAr : t.readings[r.id]}
                </Label>
                {language !== 'ar' && <Text style={[styles.arabic, { color: theme.soft }]}>{r.fullNameAr}</Text>}
              </View>
              <Text style={[styles.sample, { color: theme.text, fontFamily: fontOf(r.id), opacity: fontsReady ? 1 : 0 }]}>{r.sampleAr}</Text>
              {r.editionAr ? (
                <Text style={[styles.edition, { color: theme.soft }]}>{r.editionAr}</Text>
              ) : (
                <Label tone="soft" size={13}>
                  {t.listOnly}
                </Label>
              )}
            </Pressable>
          )
        })}
      </ScrollView>
    </Screen>
  )
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 12 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 4 },
  names: { gap: 2 },
  arabic: { fontSize: 16, writingDirection: 'rtl' },
  sample: { fontSize: 26, lineHeight: 52, textAlign: 'center', writingDirection: 'rtl' },
  edition: { fontSize: 13, writingDirection: 'rtl', textAlign: 'center' },
})
