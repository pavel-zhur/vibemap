import type MindElixir from '../index'
import { DirectionClass, type Grow } from '../types/index'

export interface MainLineParams {
  pT: number
  pL: number
  pW: number
  pH: number
  cT: number
  cL: number
  cW: number
  cH: number
  direction: DirectionClass
  containerHeight: number
  containerWidth?: number
  /** Down / up maps: the y of the run along the main nodes, halfway between the root and their row. */
  bus?: number
}

/**
 * One line from a parent to a child. Both boxes are the topics themselves
 * (`.me-tpc`), in the coordinates of the layer the line is drawn in.
 */
export interface SubLineParams {
  pT: number
  pL: number
  pW: number
  pH: number
  cT: number
  cL: number
  cW: number
  cH: number
  /** The way the parent's children grow — the side of the parent the line leaves from. */
  direction: DirectionClass
  /**
   * The parent is drawn as a box (a main node, a node in a row, a comment): the
   * line leaves from the middle of its side. Otherwise the parent is an
   * underlined node and the line leaves from its underline.
   */
  boxed: boolean
  /**
   * For a row (down / up): the y of the run along it — in the gap between the
   * parent's box and the row of children, clear of a comment above the parent.
   */
  bus?: number
}

/** How far below an underlined topic its underline runs. */
export const UNDERLINE = 6

// https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/d#path_commands

// rounded right-angle (orthogonal) connector for top-down layout:
// vertical -> horizontal -> vertical, with rounded corners
// works downward and upward alike; the horizontal run is at `midY`, halfway by default
const roundedVertical = function (x1: number, y1: number, x2: number, y2: number, midY = (y1 + y2) / 2, radius = 8) {
  if (x1 === x2) return `M ${x1} ${y1} V ${y2}`
  const dir = x2 > x1 ? 1 : -1
  const sy = y2 > y1 ? 1 : -1
  const r = Math.min(radius, Math.abs(x2 - x1) / 2, Math.abs(midY - y1), Math.abs(y2 - midY))
  return `M ${x1} ${y1} V ${midY - sy * r} Q ${x1} ${midY} ${x1 + dir * r} ${midY} H ${x2 - dir * r} Q ${x2} ${midY} ${x2} ${midY + sy * r} V ${y2}`
}

export function main({ pT, pL, pW, pH, cT, cL, cW, cH, direction, containerHeight, containerWidth, bus }: MainLineParams) {
  if (direction === DirectionClass.DOWN) {
    // top-down: from root bottom center to main node top center
    const x1 = pL + pW / 2
    const x2 = cL + cW / 2
    const y1 = pT + pH
    const y2 = cT
    return roundedVertical(x1, y1, x2, y2, bus)
  }
  if (direction === DirectionClass.UP) {
    // bottom-up: from root top center to main node bottom center
    return roundedVertical(pL + pW / 2, pT, cL + cW / 2, cT + cH, bus)
  }
  let x1 = pL + pW / 2
  const y1 = pT + pH / 2
  let x2
  if (direction === DirectionClass.LHS) {
    x2 = cL + cW
  } else {
    x2 = cL
  }
  const y2 = cT + cH / 2
  const pct = Math.abs(y2 - y1) / containerHeight
  const offset = (1 - pct) * 0.25 * (pW / 2)
  if (direction === DirectionClass.LHS) {
    x1 = x1 - pW / 10 - offset
  } else {
    x1 = x1 + pW / 10 + offset
  }
  return `M ${x1} ${y1} Q ${x1} ${y2} ${x2} ${y2}`
}

export function sub(this: MindElixir, { pT, pL, pW, pH, cT, cL, cW, cH, direction, boxed, bus }: SubLineParams) {
  if (direction === DirectionClass.DOWN || direction === DirectionClass.UP) {
    // a row of boxes: from the parent's bottom (top) center to the child's top (bottom) center
    const x1 = pL + pW / 2
    const x2 = cL + cW / 2
    if (direction === DirectionClass.DOWN) return roundedVertical(x1, boxed ? pT + pH : pT + pH + UNDERLINE, x2, cT, bus)
    return roundedVertical(x1, pT, x2, cT + cH, bus)
  }
  // a column of underlined nodes: an S-curve into the child's underline, then along it
  const GAP = parseInt(this.container.style.getPropertyValue('--node-gap-x'))
  const y1 = boxed ? pT + pH / 2 : pT + pH + UNDERLINE
  const y2 = cT + cH + UNDERLINE
  const right = direction === DirectionClass.RHS
  const s = right ? 1 : -1
  const x1 = right ? pL + pW : pL
  const x2 = right ? cL : cL + cW
  const end = right ? cL + cW : cL
  // The curve takes the first stretch after the parent; anything wider is a
  // straight run at the child's underline. The run is wider when a comment
  // above the parent pushes its children away, or when the child's own
  // children stand above or below it and the child is centered under them —
  // the run then passes beside those, not through them.
  const half = Math.min(GAP, Math.abs(x2 - x1) / 2)
  const xMid = x1 + s * half
  const curveEnd = xMid + s * half
  // Make S-curve more stretched as vertical distance increases, but must clamp to half:
  // Otherwise control points will cross start/end points, curve will turn back and bulge in the middle
  const offset = Math.min((Math.abs(y1 - y2) / 300) * half, half)
  return `M ${x1} ${y1} C ${xMid - s * offset} ${y1} ${xMid + s * offset} ${y2} ${curveEnd} ${y2} H ${end}`
}

type Box = { T: number; L: number; W: number; H: number }

/**
 * The line from a node to its comment: from the node's top, near the comment's
 * side, up to the comment's bottom, near the node.
 */
export function commentLine(o: Box, c: Box, side: 'left' | 'right') {
  const inset = (w: number) => Math.min(14, w / 3)
  const x1 = side === 'right' ? o.L + o.W - inset(o.W) : o.L + inset(o.W)
  const y1 = o.T
  const x2 = side === 'right' ? c.L + inset(c.W) : c.L + c.W - inset(c.W)
  const y2 = c.T + c.H
  const ym = (y1 + y2) / 2
  return `M ${x1} ${y1} C ${x1} ${ym} ${x2} ${ym} ${x2} ${y2}`
}

/**
 * The line from a node to one of its children of the second kind. Those are
 * boxes, so the line meets the middle of the child's near side.
 */
export function freeLine(p: Box, c: Box, side: Grow, boxed: boolean) {
  if (side === 'down') return roundedVertical(p.L + p.W / 2, boxed ? p.T + p.H : p.T + p.H + UNDERLINE, c.L + c.W / 2, c.T)
  if (side === 'up') return roundedVertical(p.L + p.W / 2, p.T, c.L + c.W / 2, c.T + c.H)
  const right = side === 'right'
  const x1 = right ? p.L + p.W : p.L
  const y1 = boxed ? p.T + p.H / 2 : p.T + p.H + UNDERLINE
  const x2 = right ? c.L : c.L + c.W
  const y2 = c.T + c.H / 2
  const xm = (x1 + x2) / 2
  return `M ${x1} ${y1} C ${xm} ${y1} ${xm} ${y2} ${x2} ${y2}`
}

/**
 * A line of an indented tree: down (or up) along the column from under the
 * parent's leaning edge, then across into the middle of the child's near side.
 */
export function treeLine(p: Box, c: Box, side: 'left' | 'right', grow: Grow, boxed: boolean, radius = 8) {
  const inset = Math.min(18, p.W / 2)
  const x1 = side === 'right' ? p.L + inset : p.L + p.W - inset
  const y1 = grow === 'up' ? p.T : boxed ? p.T + p.H : p.T + p.H + UNDERLINE
  const x2 = side === 'right' ? c.L : c.L + c.W
  const y2 = c.T + c.H / 2
  const sy = y2 > y1 ? 1 : -1
  const sx = x2 > x1 ? 1 : -1
  const r = Math.min(radius, Math.abs(y2 - y1), Math.abs(x2 - x1))
  return `M ${x1} ${y1} V ${y2 - sy * r} Q ${x1} ${y2} ${x1 + sx * r} ${y2} H ${x2}`
}
