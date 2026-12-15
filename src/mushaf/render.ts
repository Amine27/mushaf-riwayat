import { FillType, Skia, type SkCanvas, type SkImage, type SkPath, type SkSurface } from '@shopify/react-native-skia'
import { VERB, type Page, type Shape } from './page-format'

export type Ink = { text: string; mark: string }
export type DrawnPage = { page: Page; paths: SkPath[]; ornament: SkPath[] }

function toPath(shape: Shape): SkPath {
  const b = Skia.PathBuilder.Make()
  const p = shape.points
  let i = 0
  for (const verb of shape.verbs) {
    if (verb === VERB.cubic) {
      b.cubicTo(p[i], p[i + 1], p[i + 2], p[i + 3], p[i + 4], p[i + 5])
      i += 6
    } else if (verb === VERB.line) {
      b.lineTo(p[i], p[i + 1])
      i += 2
    } else if (verb === VERB.quad) {
      b.quadTo(p[i], p[i + 1], p[i + 2], p[i + 3])
      i += 4
    } else if (verb === VERB.move) {
      b.moveTo(p[i], p[i + 1])
      i += 2
    } else b.close()
  }
  b.setFillType(shape.evenOdd ? FillType.EvenOdd : FillType.Winding)
  return b.detach()
}

export const preparePage = (page: Page, ornament: Shape[]): DrawnPage => ({
  page,
  paths: page.shapes.map(toPath),
  ornament: ornament.map(toPath),
})

const isGold = (color: number) => color >> 16 > 0x80 // the only non-black fill, on pages 1 and 2 of Al-Duri

function draw(canvas: SkCanvas, { page, paths, ornament }: DrawnPage, ink: Ink) {
  const text = Skia.Paint()
  text.setAntiAlias(true)
  text.setColor(Skia.Color(ink.text))
  const mark = text.copy()
  mark.setColor(Skia.Color(ink.mark))
  paths.forEach((path, i) => canvas.drawPath(path, isGold(page.shapes[i].color) ? mark : text))
  for (const m of page.marks) {
    canvas.save()
    canvas.translate(m.x, m.y)
    canvas.scale(m.scaleX, m.scaleY)
    for (const path of ornament) canvas.drawPath(path, mark)
    canvas.restore()
  }
}

// All images come from one surface. Skia's canvas object keeps its surface in memory until JavaScript cleans up,
// so a new surface for each page would add about 10 MB per page turn.
let shared: { surface: SkSurface; canvas: SkCanvas; width: number; height: number } | null = null

function canvasFor(width: number, height: number) {
  if (shared && shared.width >= width && shared.height >= height) return shared
  const size = { width: Math.max(width, shared?.width ?? 0), height: Math.max(height, shared?.height ?? 0) }
  const surface = Skia.Surface.Make(size.width, size.height)
  if (!surface) throw new Error('No memory for a page image')
  shared?.surface.dispose()
  shared = { surface, canvas: surface.getCanvas(), ...size }
  return shared
}

// Draws the page, or a part of it, into an image. scale is pixels per page unit.
// The raster surface is on the CPU, so the image can go to any thread.
export function pageImage(drawn: DrawnPage, ink: Ink, scale: number, part = drawn.page.box): SkImage {
  const width = Math.ceil(part.width * scale)
  const height = Math.ceil(part.height * scale)
  const { surface, canvas } = canvasFor(width, height)
  canvas.clear(Skia.Color('transparent'))
  canvas.save()
  canvas.scale(scale, scale)
  canvas.translate(-part.x, -part.y)
  draw(canvas, drawn, ink)
  canvas.restore()
  surface.flush()
  return surface.makeImageSnapshot({ x: 0, y: 0, width, height })
}

// JavaScript does not see the size of an image (about 10 MB), so it would free it much too late.
// The delay lets the canvas draw its next frame without the image first.
export function release(things: { dispose(): void }[]) {
  setTimeout(() => things.forEach((t) => t.dispose()), 1000)
}

export function verseAt(page: Page, x: number, y: number) {
  return page.areas.find((a) => a.rects.some((r) => x >= r.left && x < r.right && y >= r.top && y < r.bottom)) ?? null
}
