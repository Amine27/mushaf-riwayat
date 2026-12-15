import type { SkImage } from '@shopify/react-native-skia'
import { useEffect, useRef, useState } from 'react'
import type { ReadingId } from '../readings/registry'
import { PageStore } from './page-store'
import { pageImage, preparePage, type DrawnPage, type Ink } from './render'

export type ReadyPage = { drawn: DrawnPage; image: SkImage }
export type Slot = ReadyPage | 'missing'
export const PAGE_COUNT = 604

// Keeps the images of the current page and its neighbours. The current page comes first,
// and each page is its own task, so a touch can run between two pages.
export function usePages(reading: ReadingId, page: number, ink: Ink, width: number, height: number): Map<number, Slot> {
  const key = `${reading}|${ink.text}|${ink.mark}|${width}x${height}`
  const [slots, setSlots] = useState<{ key: string; pages: Map<number, Slot> }>({ key, pages: new Map() })
  const latest = useRef(slots)

  useEffect(() => {
    if (width === 0 || height === 0) return
    const abort = new AbortController()
    const wanted = [page, page + 1, page - 1, page + 2].filter((p) => p >= 1 && p <= PAGE_COUNT)
    const pages = new Map(latest.current.key === key ? latest.current.pages : [])
    for (const p of pages.keys()) if (!wanted.includes(p)) pages.delete(p)
    const publish = () => {
      latest.current = { key, pages: new Map(pages) }
      setSlots(latest.current)
    }
    const load = async () => {
      const store = await PageStore.open(reading)
      for (const p of wanted) {
        if (abort.signal.aborted) return
        const slot = pages.get(p)
        if (slot && slot !== 'missing') continue
        if (!store.has(p)) {
          pages.set(p, 'missing')
          publish()
        }
        try {
          const started = performance.now()
          const decoded = await store.page(p, abort.signal)
          const read = performance.now()
          const drawn = preparePage(decoded, store.ornament)
          const built = performance.now()
          const image = pageImage(drawn, ink, Math.min(width / decoded.box.width, height / decoded.box.height))
          if (__DEV__ || process.env.EXPO_PUBLIC_TIMINGS) {
            const ms = (a: number, b: number) => (b - a).toFixed(0)
            console.log(`[page] ${reading} ${p}: read ${ms(started, read)} ms, paths ${ms(read, built)} ms, image ${ms(built, performance.now())} ms`)
          }
          if (abort.signal.aborted) return
          pages.set(p, { drawn, image })
          publish()
        } catch (error) {
          if (!abort.signal.aborted) console.warn(`Page ${p}`, error)
        }
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
      store.download()
    }
    load().catch((error) => console.warn('Page file', error))
    return () => abort.abort()
    // key holds every input except page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, page])

  return slots.key === key ? slots.pages : new Map()
}
