import { useEffect, useRef } from 'react'
import { FlatList, useWindowDimensions, View } from 'react-native'
import { PAGE_COUNT } from '../mushaf/use-pages'
import type { ReadingId } from '../readings/registry'
import { PageVerses } from './page-verses'

const PAGES = Array.from({ length: PAGE_COUNT }, (_, i) => i + 1)

type Props = { reading: ReadingId; page: number; onPage: (page: number) => void; onTap: () => void; top: number; bottom: number; note?: string }

// The verse list view. It keeps the page numbers of the Mushaf, so both views show the same place.
export function VersePager({ reading, page, onPage, onTap, top, bottom, note }: Props) {
  const { width } = useWindowDimensions()
  const list = useRef<FlatList<number>>(null)
  const shown = useRef(page)

  useEffect(() => {
    if (shown.current === page) return
    shown.current = page
    list.current?.scrollToIndex({ index: page - 1, animated: false })
  }, [page])

  return (
    <FlatList
      ref={list}
      key={width} // a new width needs new offsets
      data={PAGES}
      horizontal
      inverted // the next page is on the left
      pagingEnabled
      initialScrollIndex={page - 1}
      initialNumToRender={1}
      windowSize={3}
      maxToRenderPerBatch={1}
      showsHorizontalScrollIndicator={false}
      keyExtractor={String}
      getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
      onMomentumScrollEnd={(e) => {
        const next = Math.round(e.nativeEvent.contentOffset.x / width) + 1
        if (next === shown.current) return
        shown.current = next
        onPage(next)
      }}
      renderItem={({ item }) => <VersePage {...{ reading, width, top, bottom, note, onTap }} page={item} />}
    />
  )
}

function VersePage({ width, onTap, ...props }: Omit<Props, 'onPage'> & { width: number }) {
  return (
    <View style={{ width }}>
      <PageVerses {...props} onPress={onTap} />
    </View>
  )
}
