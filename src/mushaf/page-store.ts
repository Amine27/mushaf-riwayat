import { Asset } from 'expo-asset'
import { Directory, File, FileMode, Paths, type FileHandle } from 'expo-file-system'
import { fetch } from 'expo/fetch'
import { getReading, type ReadingId } from '../readings/registry'
import { decodePage, decodeShapes, headerSize, readHeader, type Header, type Page, type Shape } from './page-format'

// The GitHub release with the page files. Installed apps know the SHA-256 of these files, so never change them.
// After a change of the pages, publish a new release and change the name here. The variable is for local tests.
const HOST = process.env.EXPO_PUBLIC_PAGES_URL ?? 'https://github.com/Amine27/mushaf-riwayat/releases/download/pages-1'
const PAGE_COUNT = 604
const CHUNK = 512 * 1024
const RETRY_MS = 15_000

export type Progress = { done: number; total: number; state: 'waiting' | 'loading' | 'offline' | 'complete' }

const stores = new Map<ReadingId, Promise<PageStore>>()

// The pages of one reading. The first pages ship inside the app. The rest arrives in chunks,
// and a page that the reader wants now goes first. A restart continues with the missing chunks.
export class PageStore {
  static open(reading: ReadingId): Promise<PageStore> {
    let store = stores.get(reading)
    if (!store) {
      store = PageStore.load(reading)
      stores.set(reading, store)
      store.catch(() => stores.delete(reading))
    }
    return store
  }

  private header: Header | null = null
  private handle: FileHandle | null = null
  private chunks: Uint8Array = new Uint8Array(0) // 1 when the chunk is on the phone
  private urgent: number[] = [] // chunks for pages that are on screen
  private waiters = new Map<number, (() => void)[]>()
  private listeners = new Set<(p: Progress) => void>()
  private running = false
  private state: Progress['state'] = 'waiting'

  private constructor(
    readonly reading: ReadingId,
    private readonly starter: Uint8Array,
    private readonly starterHeader: Header,
    readonly ornament: Shape[],
    private readonly file: File,
    private readonly record: File,
    private readonly bytes: number,
    private readonly sha256: string,
  ) {}

  private static async load(id: ReadingId): Promise<PageStore> {
    const { starterPages, pageFile } = getReading(id)
    const asset = await Asset.fromModule(starterPages).downloadAsync()
    const starter = await new File(asset.localUri!).bytes()
    const starterHeader = readHeader(starter)
    const ornament = decodeShapes(starter.subarray(starterHeader.ornament.start, starterHeader.ornament.end))

    const folder = new Directory(Paths.document, 'pages')
    folder.create({ intermediates: true, idempotent: true })
    const name = `${id}-${pageFile.sha256.slice(0, 12)}`
    for (const item of folder.list()) if (item.name.startsWith(`${id}-`) && !item.name.startsWith(name)) item.delete()

    const store = new PageStore(
      id,
      starter,
      starterHeader,
      ornament,
      new File(folder, `${name}.pages`),
      new File(folder, `${name}.chunks`),
      pageFile.bytes,
      pageFile.sha256,
    )
    store.resume()
    return store
  }

  private resume() {
    const total = Math.ceil(this.bytes / CHUNK)
    this.chunks = new Uint8Array(total)
    if (this.file.exists && this.record.exists) {
      const saved = this.record.bytesSync()
      if (saved.length === total) this.chunks = saved
    }
    if (!this.file.exists) this.file.create()
    this.handle = this.file.open(FileMode.ReadWrite)
    if (this.chunks[0]) this.readFullHeader()
    if (this.count() === total) this.state = 'complete'
  }

  private count() {
    return this.chunks.reduce((sum, c) => sum + c, 0)
  }

  progress(): Progress {
    return { done: this.count(), total: this.chunks.length, state: this.state }
  }

  subscribe(listener: (p: Progress) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private report(state: Progress['state']) {
    this.state = state
    const progress = this.progress()
    for (const l of this.listeners) l(progress)
  }

  // Resolves as soon as the page is on the phone. The caller can abort when the page leaves the screen.
  async page(page: number, signal?: AbortSignal): Promise<Page> {
    if (page <= this.starterHeader.pageCount) {
      const { offsets } = this.starterHeader
      return decodePage(this.starter.subarray(offsets[page - 1], offsets[page]))
    }
    if (!this.header) await this.need([0], signal)
    const { offsets } = this.header!
    const [start, end] = [offsets[page - 1], offsets[page]]
    const wanted: number[] = []
    for (let c = Math.floor(start / CHUNK); c <= Math.floor((end - 1) / CHUNK); c++) wanted.push(c)
    await this.need(wanted, signal)
    this.handle!.offset = start
    return decodePage(this.handle!.readBytesSync(end - start))
  }

  // True when page() can answer without the network.
  has(page: number): boolean {
    if (page <= this.starterHeader.pageCount) return true
    if (!this.header) return false
    const { offsets } = this.header
    for (let c = Math.floor(offsets[page - 1] / CHUNK); c <= Math.floor((offsets[page] - 1) / CHUNK); c++) if (!this.chunks[c]) return false
    return true
  }

  private need(chunks: number[], signal?: AbortSignal): Promise<unknown> {
    const missing = chunks.filter((c) => !this.chunks[c])
    if (missing.length === 0) return Promise.resolve()
    this.urgent = [...missing, ...this.urgent.filter((c) => !missing.includes(c))]
    this.download()
    const ready = Promise.all(missing.map((c) => new Promise<void>((resolve) => this.waiters.set(c, [...(this.waiters.get(c) ?? []), resolve]))))
    if (!signal) return ready
    const aborted = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))
    return Promise.race([ready, aborted])
  }

  // Downloads every missing chunk. Safe to call again at any time.
  async download() {
    if (this.running || this.state === 'complete') return
    this.running = true
    this.report('loading')
    for (;;) {
      const next = this.next()
      if (next === null) break
      try {
        await this.fetchChunk(next)
        this.report('loading')
      } catch {
        this.report('offline')
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
      }
    }
    this.running = false
    if ((await this.file.digest('SHA-256')).toLowerCase() === this.sha256) return this.report('complete')
    // The file on the host differs from the one this app was built with. Start again later.
    this.chunks.fill(0)
    this.header = null
    this.record.writeSync(this.chunks)
    this.report('offline')
  }

  private next(): number | null {
    while (this.urgent.length > 0) {
      const c = this.urgent.shift()!
      if (!this.chunks[c]) return c
    }
    const c = this.chunks.indexOf(0)
    return c === -1 ? null : c
  }

  private async fetchChunk(chunk: number) {
    const start = chunk * CHUNK
    const end = Math.min(start + CHUNK, this.bytes)
    const response = await fetch(`${HOST}/${this.reading}.pages`, { headers: { Range: `bytes=${start}-${end - 1}` } })
    if (response.status !== 206) throw new Error(`The host answered ${response.status}`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.length !== end - start) throw new Error('The chunk is incomplete')
    this.handle!.offset = start
    this.handle!.writeBytesSync(bytes)
    this.chunks[chunk] = 1
    this.record.writeSync(this.chunks)
    if (chunk === 0) this.readFullHeader()
    for (const resolve of this.waiters.get(chunk) ?? []) resolve()
    this.waiters.delete(chunk)
  }

  private readFullHeader() {
    this.handle!.offset = 0
    this.header = readHeader(this.handle!.readBytesSync(headerSize(PAGE_COUNT)))
  }
}
