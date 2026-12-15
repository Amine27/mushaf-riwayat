import { VERB, type Mark, type Page, type Shape } from '../../../src/mushaf/page-format.ts'

type Box = Page['box']
type Bounds = { left: number; right: number; top: number; bottom: number }

const POINTS = { [VERB.move]: 1, [VERB.line]: 1, [VERB.quad]: 2, [VERB.cubic]: 3, [VERB.close]: 0 } as Record<number, number>

// One source shape can hold all letters of the page, so the bounds are per outline.
export function outlines(shapes: Shape[]): Bounds[] {
  const found: Bounds[] = []
  for (const { verbs, points } of shapes) {
    let i = 0
    for (const verb of verbs) {
      if (verb === VERB.move) found.push({ left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity })
      const b = found[found.length - 1]
      for (let k = 0; k < POINTS[verb]; k++, i += 2) {
        b.left = Math.min(b.left, points[i])
        b.right = Math.max(b.right, points[i])
        b.top = Math.min(b.top, points[i + 1])
        b.bottom = Math.max(b.bottom, points[i + 1])
      }
    }
  }
  return found
}

export const touches = (b: Bounds, box: Box) =>
  b.right > box.x && b.left < box.x + box.width && b.bottom > box.y && b.top < box.y + box.height

// The source box follows the binding margin of the print, so left and right pages sit differently, and it cuts
// one letter edge (Shubah, page 313). This box has the text in the middle. It keeps the width and the scale,
// unless the text is wider. With fill, the box is as narrow as the text allows: the source has no ornamental frame
// on pages 1 and 2, so their text would look small. Outlines that are fully outside are the print's header and margin notes: they stay out.
export function centeredBox(source: Box, shapes: Shape[], marks: Mark[], ornament: Shape[], fill = false): Box {
  const inside = outlines(shapes).filter((b) => touches(b, source))
  const own = outlines(ornament)
  const [oLeft, oRight] = [Math.min(...own.map((b) => b.left)), Math.max(...own.map((b) => b.right))]
  let left = Infinity
  let right = -Infinity
  for (const b of inside) {
    left = Math.min(left, b.left)
    right = Math.max(right, b.right)
  }
  for (const m of marks) {
    left = Math.min(left, m.x + oLeft * m.scaleX)
    right = Math.max(right, m.x + oRight * m.scaleX)
  }
  const grid = (n: number) => Math.round(n * 32) / 32
  const width = fill ? Math.ceil((right - left) * 1.1) : Math.max(source.width, Math.ceil(right - left) + 2)
  const x = grid((left + right - width) / 2)
  if (!fill) return { ...source, x, width }
  const height = grid((width * source.height) / source.width)
  const top = Math.min(...inside.map((b) => b.top))
  const bottom = Math.max(...inside.map((b) => b.bottom))
  return { x, y: grid((top + bottom - height) / 2), width, height }
}
