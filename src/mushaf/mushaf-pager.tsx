import { Canvas, Group, Image, Rect, type SkImage } from '@shopify/react-native-skia'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { PixelRatio, StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, { clamp, useAnimatedStyle, useDerivedValue, useSharedValue, withDecay, withTiming } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import type { ReadingId } from '../readings/registry'
import type { Theme } from '../theme'
import type { VerseArea } from './page-format'
import { pageImage, release, verseAt, type Ink } from './render'
import { PAGE_COUNT, usePages } from './use-pages'

type Props = {
  reading: ReadingId
  page: number
  onPage: (page: number) => void
  onTap: () => void
  onVerse?: (surah: number, ayah: number) => void
  selected?: { surah: number; ayah: number } | null
  theme: Theme
  margin: number // keeps the page clear of the notch, above and below
  label: string
  hint: string
  renderMissing: (page: number) => ReactNode
}

type Part = { x: number; y: number; width: number; height: number } // in page units

const MAX_ZOOM = 4
const DOUBLE_TAP_ZOOM = 2
const NEVER = 100_000 // a distance that no finger reaches

// One canvas for all pages. A swipe only moves finished images, so no page is drawn during the touch.
// Page p is p widths to the left, because an Arabic book opens to the left.
export function MushafPager({ reading, page, onPage, onTap, onVerse, selected, theme, margin, label, hint, renderMissing }: Props) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  const { width, height } = size
  const density = PixelRatio.get()
  const ink = useMemo<Ink>(() => ({ text: theme.text, mark: theme.accent }), [theme])
  const pages = usePages(reading, page, ink, Math.round(width * density), Math.round((height - 2 * margin) * density))

  const offset = useSharedValue(page) // position in pages, for example 12.4 during a swipe
  const start = useSharedValue(page)
  const zoom = useSharedValue(1)
  const zoomStart = useSharedValue(1)
  const panX = useSharedValue(0)
  const panY = useSharedValue(0)
  const panStartX = useSharedValue(0)
  const panStartY = useSharedValue(0)
  const reported = useSharedValue(page) // the last page that a swipe reached
  // While zoomed, the visible part is drawn again at full sharpness.
  const [sharp, setSharp] = useState<(Part & { page: number; ink: Ink; image: SkImage }) | null>(null)

  useEffect(() => {
    if (sharp) return () => release([sharp.image])
  }, [sharp])

  // A page change from outside, for example from the index.
  useEffect(() => {
    if (reported.get() === page) return
    reported.set(page)
    offset.set(page)
    zoom.set(1)
    panX.set(0)
    panY.set(0)
  }, [page, reported, offset, zoom, panX, panY])

  const place = (p: number) => {
    const slot = pages.get(p)
    if (!slot || slot === 'missing') return null
    const { box } = slot.drawn.page
    const scale = Math.min(width / box.width, (height - 2 * margin) / box.height)
    return { slot, box, scale, left: (width - box.width * scale) / 2, top: (height - box.height * scale) / 2 }
  }

  const settle = (next: number) => {
    setSharp(null)
    reported.set(next)
    if (next !== page) onPage(next)
  }

  const sharpen = (z: number, x: number, y: number) => {
    const at = place(page)
    if (!at || z <= 1.05) return setSharp(null)
    const s = at.scale * z
    // The screen rectangle in page units, limited to the page.
    const left = Math.max(at.box.x, at.box.x + ((-width / 2 - x) / z + width / 2 - at.left) / at.scale)
    const top = Math.max(at.box.y, at.box.y + ((-height / 2 - y) / z + height / 2 - at.top) / at.scale)
    const right = Math.min(at.box.x + at.box.width, left + width / s)
    const bottom = Math.min(at.box.y + at.box.height, top + height / s)
    if (right <= left || bottom <= top) return setSharp(null)
    const part = { x: left, y: top, width: right - left, height: bottom - top }
    setSharp({ page, ink, ...part, image: pageImage(at.slot.drawn, ink, s * density, part) })
  }

  const press = (x: number, y: number) => {
    const at = place(page)
    if (!at || !onVerse) return
    const px = (x - width / 2 - panX.get()) / zoom.get() + width / 2
    const py = (y - height / 2 - panY.get()) / zoom.get() + height / 2
    const verse = verseAt(at.slot.drawn.page, at.box.x + (px - at.left) / at.scale, at.box.y + (py - at.top) / at.scale)
    if (verse) onVerse(verse.surah, verse.ayah)
  }

  const missing = pages.get(page) === 'missing'
  // The verses of a missing page scroll up and down, so only a sideways move turns the page.
  // Keep each gesture in one chain. The build step finds its callbacks only there and moves them to the UI thread.
  const pan = Gesture.Pan()
    .maxPointers(1)
    .activeOffsetX(missing ? [-12, 12] : [-8, 8])
    .activeOffsetY(missing ? [-NEVER, NEVER] : [-8, 8])
    .failOffsetY(missing ? [-12, 12] : [-NEVER, NEVER])
    .onStart(() => {
      start.set(offset.get())
      panStartX.set(panX.get())
      panStartY.set(panY.get())
    })
    .onUpdate((e) => {
      if (zoom.get() > 1.01) {
        panX.set(clamp(panStartX.get() + e.translationX, (-width * (zoom.get() - 1)) / 2, (width * (zoom.get() - 1)) / 2))
        panY.set(clamp(panStartY.get() + e.translationY, (-height * (zoom.get() - 1)) / 2, (height * (zoom.get() - 1)) / 2))
      } else offset.set(clamp(start.get() + e.translationX / width, 0.7, PAGE_COUNT + 0.3))
    })
    .onEnd((e) => {
      if (zoom.get() > 1.01) {
        const z = zoom.get()
        const limitX = (width * (z - 1)) / 2
        const limitY = (height * (z - 1)) / 2
        panY.set(withDecay({ velocity: e.velocityY, clamp: [-limitY, limitY], deceleration: 0.99 }))
        panX.set(withDecay({ velocity: e.velocityX, clamp: [-limitX, limitX], deceleration: 0.99 }, (done) => {
          if (done) scheduleOnRN(sharpen, z, panX.get(), panY.get())
        }))
        return
      }
      const from = Math.round(start.get())
      const moved = offset.get() - from
      const speed = e.velocityX / width
      const step = moved + speed * 0.15 > 0.35 ? 1 : moved + speed * 0.15 < -0.35 ? -1 : 0
      const target = clamp(from + step, 1, PAGE_COUNT)
      offset.set(withTiming(target, { duration: 220 }, (done) => {
        if (done) scheduleOnRN(settle, target)
      }))
    })

  const pinch = Gesture.Pinch()
    .onStart(() => {
      zoomStart.set(zoom.get())
      panStartX.set(panX.get())
      panStartY.set(panY.get())
    })
    .onUpdate((e) => {
      const z = clamp(zoomStart.get() * e.scale, 1, MAX_ZOOM)
      const ratio = z / zoomStart.get()
      // The point between the fingers stays in place.
      const fx = e.focalX - width / 2
      const fy = e.focalY - height / 2
      zoom.set(z)
      panX.set(clamp(fx - (fx - panStartX.get()) * ratio, (-width * (z - 1)) / 2, (width * (z - 1)) / 2))
      panY.set(clamp(fy - (fy - panStartY.get()) * ratio, (-height * (z - 1)) / 2, (height * (z - 1)) / 2))
    })
    .onEnd(() => {
      if (zoom.get() < 1.1) {
        zoom.set(withTiming(1))
        panX.set(withTiming(0))
        panY.set(withTiming(0))
        scheduleOnRN(setSharp, null)
      } else scheduleOnRN(sharpen, zoom.get(), panX.get(), panY.get())
    })

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .maxDelay(220)
    .onEnd((e) => {
      if (zoom.get() > 1.01) {
        zoom.set(withTiming(1))
        panX.set(withTiming(0))
        panY.set(withTiming(0))
        scheduleOnRN(setSharp, null)
        return
      }
      // The touched point stays in place.
      const x = (width / 2 - e.x) * (DOUBLE_TAP_ZOOM - 1)
      const y = (height / 2 - e.y) * (DOUBLE_TAP_ZOOM - 1)
      panX.set(withTiming(x))
      panY.set(withTiming(y))
      zoom.set(withTiming(DOUBLE_TAP_ZOOM, undefined, (done) => {
        if (done) scheduleOnRN(sharpen, DOUBLE_TAP_ZOOM, x, y)
      }))
    })
  const tap = Gesture.Tap().onEnd(() => scheduleOnRN(onTap))
  const longPress = Gesture.LongPress().onStart((e) => scheduleOnRN(press, e.x, e.y))
  const gesture = Gesture.Race(Gesture.Simultaneous(pinch, pan), longPress, Gesture.Exclusive(doubleTap, tap))

  const transform = useDerivedValue(() => [
    { translateX: width / 2 + panX.get() },
    { translateY: height / 2 + panY.get() },
    { scale: zoom.get() },
    { translateX: -width / 2 + offset.get() * width },
    { translateY: -height / 2 },
  ])

  const follow = useAnimatedStyle(() => ({ transform: [{ translateX: (offset.get() - page) * width }] }))

  const highlight = (areas: VerseArea[]) =>
    selected ? (areas.find((a) => a.surah === selected.surah && a.ayah === selected.ayah)?.rects ?? []) : []

  return (
    <View
      style={[styles.fill, { backgroundColor: theme.paper }]}
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      <GestureDetector gesture={gesture}>
        <View style={styles.fill} accessible={!missing} accessibilityLabel={label} accessibilityHint={hint} accessibilityRole="image" onAccessibilityTap={onTap}>
          <Canvas style={styles.fill}>
            <Group transform={transform}>
              {[...pages.keys()].map((p) => {
                const at = place(p)
                if (!at) return null
                const x = at.left - p * width
                const onScreen = (part: Part) => ({
                  x: x + (part.x - at.box.x) * at.scale,
                  y: at.top + (part.y - at.box.y) * at.scale,
                  width: part.width * at.scale,
                  height: part.height * at.scale,
                })
                return (
                  <Group key={p}>
                    <Image image={at.slot.image} x={x} y={at.top} width={at.box.width * at.scale} height={at.box.height * at.scale} fit="fill" />
                    {sharp?.page === p && sharp.ink === ink && (
                      <>
                        <Rect {...onScreen(sharp)} color={theme.paper} />
                        <Image image={sharp.image} {...onScreen(sharp)} fit="fill" />
                      </>
                    )}
                    {highlight(at.slot.drawn.page.areas).map((r, i) => (
                      <Rect key={i} {...onScreen({ x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top })} color={theme.accent} opacity={0.16} />
                    ))}
                  </Group>
                )
              })}
            </Group>
          </Canvas>
          {missing && <Animated.View style={[styles.fill, follow]}>{renderMissing(page)}</Animated.View>}
        </View>
      </GestureDetector>
    </View>
  )
}

const styles = StyleSheet.create({ fill: { ...StyleSheet.absoluteFill } })
