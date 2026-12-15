// Serves data/out/pages on this computer, with range requests, for tests of the page download.
// Start the app with EXPO_PUBLIC_PAGES_URL=http://10.0.2.2:8090 on the Android emulator.

import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

const FOLDER = join(import.meta.dirname, '../data/out/pages')
const PORT = 8090

createServer((request, response) => {
  const name = /^\/([a-z]+\.pages)$/.exec(request.url ?? '')?.[1]
  const file = name && join(FOLDER, name)
  if (!file || !existsSync(file)) return response.writeHead(404).end()
  const { size } = statSync(file)
  const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? '')
  const start = range ? Number(range[1]) : 0
  const end = range ? Math.min(Number(range[2]), size - 1) : size - 1
  if (start > end) return response.writeHead(416).end()
  response.writeHead(range ? 206 : 200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': end - start + 1,
    'Accept-Ranges': 'bytes',
    ...(range && { 'Content-Range': `bytes ${start}-${end}/${size}` }),
  })
  createReadStream(file, { start, end }).pipe(response)
}).listen(PORT, '127.0.0.1', () => console.log(`Pages at http://127.0.0.1:${PORT}`))
