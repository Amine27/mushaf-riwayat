import { useFonts } from 'expo-font'
import { router, useCanGoBack } from 'expo-router'
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View, type PressableProps, type TextProps } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { getReading, type ReadingId } from '../readings/registry'
import { useApp } from '../state/app'

export const fontOf = (reading: ReadingId) => `quran-${reading}`

// True when the fonts of these readings are ready. Text in a missing font can show wrong signs.
export function useReadingFonts(readings: ReadingId[]): boolean {
  const [loaded, error] = useFonts(Object.fromEntries(readings.map((id) => [fontOf(id), getReading(id).font])))
  if (error) throw error
  return loaded
}

type Tone = 'text' | 'soft' | 'accent' | 'onAccent'

// In a right-to-left layout, React Native reads textAlign 'left' as the start side, which is the right.
export function Label({ tone = 'text', size = 16, bold, style, ...props }: TextProps & { tone?: Tone; size?: number; bold?: boolean }) {
  const { theme, rtl } = useApp()
  return (
    <Text
      {...props}
      style={[{ color: theme[tone], fontSize: size, fontWeight: bold ? '600' : '400', writingDirection: rtl ? 'rtl' : 'ltr', textAlign: 'left' }, style]}
    />
  )
}

export function Button({ label, active, onPress, style, ...props }: Omit<PressableProps, 'children' | 'style'> & { label: string; active?: boolean; style?: object }) {
  const { theme } = useApp()
  return (
    <Pressable
      {...props}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active, disabled: !!props.disabled }}
      android_ripple={{ color: theme.line }}
      style={[styles.button, { borderColor: active ? theme.accent : theme.line, backgroundColor: active ? theme.accent : 'transparent' }, props.disabled && { opacity: 0.4 }, style]}
    >
      <Label tone={active ? 'onAccent' : 'text'} style={styles.center}>
        {label}
      </Label>
    </Pressable>
  )
}

// A screen with a title and, after the first choice of a reading, a way back.
export function Screen({ title, children }: { title: string; children: ReactNode }) {
  const { theme, rtl, t } = useApp()
  const insets = useSafeAreaInsets()
  const canGoBack = useCanGoBack()
  return (
    <View style={[styles.fill, { backgroundColor: theme.bar, paddingTop: insets.top, direction: rtl ? 'rtl' : 'ltr' }]}>
      <View style={[styles.header, { borderColor: theme.line }]}>
        <Label size={20} bold style={styles.fill} accessibilityRole="header">
          {title}
        </Label>
        {canGoBack && <Button label={t.back} onPress={() => router.back()} />}
      </View>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { textAlign: 'center' },
  button: { minHeight: 48, minWidth: 48, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1 },
})
