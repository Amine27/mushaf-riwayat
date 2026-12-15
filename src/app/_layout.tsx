import { Stack, type ErrorBoundaryProps } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { StyleSheet, Text, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { STRINGS, phoneLanguage } from '../i18n'
import { AppProvider, useApp } from '../state/app'

export default function Layout() {
  return (
    <GestureHandlerRootView style={styles.fill}>
      <AppProvider>
        <Screens />
      </AppProvider>
    </GestureHandlerRootView>
  )
}

function Screens() {
  const { theme } = useApp()
  return (
    <>
      <StatusBar style={theme.name === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.paper } }}>
        <Stack.Screen name="index" options={{ autoHideHomeIndicator: true }} />
      </Stack>
    </>
  )
}

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const t = STRINGS[phoneLanguage()]
  return (
    <View style={[styles.fill, styles.error]}>
      <Text>{t.error}</Text>
      <Text>{error.message}</Text>
      <Text onPress={retry} accessibilityRole="button" style={styles.retry}>
        {t.retry}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  error: { alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24, backgroundColor: '#ffffff' },
  retry: { padding: 14, color: '#1f6b4f' },
})
