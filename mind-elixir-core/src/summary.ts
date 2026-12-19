import type MindElixir from './index'
import type { SummarySvg, Topic } from '.'
import { DirectionClass, type Grow, type NodeObj } from './types/index'
import { generateUUID, getOffsetLT, setAttributes } from './utils'
import { classOfGrow, freeBoxOf, treeSideOf } from './utils/grow'
import { UNDERLINE } from './utils/generateBranch'
import { createLabel, editSvgText, svgNS } from './utils/svg'
import { calculatePrecisePosition } from './utils/svg'

export interface SummaryStyle {
  /**
   * stroke color of the summary
   */
  stroke?: string
  /**
   * color of the summary label
   */
  labelColor?: string
}

export interface SummaryOptions {
  style?: SummaryStyle
  kind?: 'outline'
}

/**
 * @public
 */
export interface Summary {
  id: string
  label: string
  /**
   * parent node id of the summary
   */
  parent: string
  /**
   * start index of the summary
   */
  start: number
  /**
   * end index of the summary
   */
  end: number
  /**
   * style of the summary
   */
  style?: SummaryStyle
  /**
   * How it is drawn: absent — a curly bracket with a label beside the nodes;
   * `outline` — a rounded polygon drawn around the nodes and everything under
   * them, with no label.
   */
  kind?: 'outline'
}

const calcRange = function (nodes: Topic[]) {
  // Returns `null` when the selection has no summarizable range: nothing
  // selected, a root node, or nodes whose closest common parent IS the root
  // (summaries live inside one main topic). The caller decides what to do —
  // these used to be `throw`s, and every caller is a UI action, so the error
  // only ever surfaced as an uncaught console error.
  if (nodes.length === 0) return null
  if (nodes.length === 1) {
    const obj = nodes[0].nodeObj
    const parent = nodes[0].nodeObj.parent
    if (!parent) return null
    // a range runs over ordinary children only: not a comment, not a child of the second kind
    const i = (parent.children ?? []).findIndex(child => obj === child)
    if (i === -1) return null
    return {
      parent: parent.id,
      start: i,
      end: i,
    }
  }
  let maxLen = 0
  const parentChains = nodes.map(item => {
    let node = item.nodeObj
    const parentChain = []
    while (node.parent) {
      const parent = node.parent
      const siblings = parent.children
      const index = siblings?.indexOf(node) ?? -1
      node = parent
      parentChain.unshift({ node, index })
    }
    if (parentChain.length > maxLen) maxLen = parentChain.length
    return parentChain
  })
  let index = 0
  // find minimum common parent
  findMcp: for (; index < maxLen; index++) {
    const base = parentChains[0][index]?.node
    for (let i = 1; i < parentChains.length; i++) {
      const parentChain = parentChains[i]
      if (parentChain[index]?.node !== base) {
        break findMcp
      }
    }
  }
  if (!index) return null
  const range = parentChains.map(chain => chain[index - 1].index as number).sort((a, b) => a - b)
  if (range[0] === -1) return null // a comment or a child of the second kind
  const min = range[0] || 0
  const max = range[range.length - 1] || 0
  const parent = parentChains[0][index - 1].node
  if (!parent.parent) return null

  return {
    parent: parent.id,
    start: min,
    end: max,
  }
}

const creatGroup = function (id: string) {
  const group = document.createElementNS(svgNS, 'g') as SummarySvg
  group.setAttribute('id', id)
  return group
}

const createPath = function (d: string, color?: string) {
  const path = document.createElementNS(svgNS, 'path')
  setAttributes(path, {
    d,
    stroke: color || '#666',
    fill: 'none',
    'stroke-linecap': 'round',
    'stroke-width': '2',
  })
  return path
}

const getWrapper = (tpc: Topic) => tpc.parentElement.parentElement

/**
 * Space between an enclosing summary's bracket and the bracket/label of the
 * summaries it encloses.
 */
const GAP = 12

/**
 * Vertical offset from the bottom of the nodes to the summary bracket.
 */
const BRACKET_OFFSET = 28

/**
 * Gap between the bracket stem and the top of its label in the
 * top-down layout, giving multi-line labels room to breathe.
 */
const DOWN_LABEL_GAP = 8

/**
 * Rebuild the nesting relationship between summaries with a single traversal
 * of the tree. Returns the summaries ordered so that every summary comes
 * after the ones it encloses, plus the summaries each one directly encloses.
 */
const buildNesting = function (root: NodeObj, summaries: Summary[]) {
  if (summaries.length === 0) return { order: [] as Summary[], contained: new Map<string, Summary[]>() }
  const byParent = new Map<string, Summary[]>()
  for (const summary of summaries) {
    const list = byParent.get(summary.parent)
    if (list) list.push(summary)
    else byParent.set(summary.parent, [summary])
  }
  const nodeById = new Map<string, NodeObj>()
  const indexInParent = new Map<NodeObj, number>()
  const order: Summary[] = []
  const visit = (node: NodeObj) => {
    nodeById.set(node.id, node)
    const children = node.children
    if (children) {
      for (let i = 0; i < children.length; i++) {
        indexInParent.set(children[i], i)
        visit(children[i])
      }
    }
    if (node.comment) visit(node.comment)
    node.freeChildren?.forEach(visit)
    const list = byParent.get(node.id)
    if (list) {
      // inner ranges first so enclosing summaries are drawn after their inner ones
      list.sort((a, b) => b.start - a.start || a.end - b.end)
      order.push(...list)
    }
  }
  visit(root)
  const isContained = (x: Summary, s: Summary) => {
    const sParent = nodeById.get(s.parent)
    if (!sParent) return false
    let node = nodeById.get(x.parent)
    while (node) {
      if (node === sParent) return x.start >= s.start && x.end <= s.end
      if (node.parent === sParent) {
        const index = indexInParent.get(node)
        return index !== undefined && index >= s.start && index <= s.end
      }
      node = node.parent
    }
    return false
  }
  const contained = new Map<string, Summary[]>()
  const processed: Summary[] = []
  for (const summary of order) {
    const inner: Summary[] = []
    for (const previous of processed) {
      if (isContained(previous, summary)) inner.push(previous)
    }
    contained.set(summary.id, inner)
    processed.push(summary)
  }
  return { order, contained }
}

/**
 * Remove a summary from the data and the DOM without firing any event.
 * Used by the render phase, which must not produce undo history.
 */
const detachSummary = function (mei: MindElixir, id: string) {
  const index = mei.summaries.findIndex(summary => summary.id === id)
  if (index === -1) return false
  mei.summaries.splice(index, 1)
  mei.nodes.querySelector('#s-' + id)?.remove()
  mei.nodes.querySelector('#label-s-' + id)?.remove()
  return true
}

/** The way the summarized nodes sit from their parent. */
const getDirection = function (mei: MindElixir, { parent, start }: Summary): DirectionClass {
  const parentObj = mei.findEle(parent).nodeObj
  const wrapper = getWrapper(mei.findEle(parentObj.children![start].id))
  // siblings in an indented tree stand in a column: the bracket goes on its far side
  const sit = (treeSideOf(wrapper) || wrapper.dataset.sit || 'right') as Grow
  return classOfGrow[sit]
}

interface Extent {
  top: number
  right: number
  bottom: number
  left: number
}

/* ---------------------------------------------------------------------------
 * Outlines: a convex polygon with rounded corners around a range of siblings
 * and everything under them (topics and lines), with a margin.
 * ------------------------------------------------------------------------- */

/** Space between the topics and an outline that encloses no other outline. */
const OUTLINE_MARGIN = 10
/** Extra space for each outline nested inside. */
const OUTLINE_STEP = 9
const OUTLINE_RADIUS = 8

const outlineMargin = (level: number) => OUTLINE_MARGIN + (level - 1) * OUTLINE_STEP

/** For every outline: 1 + the deepest level of the outlines inside it. */
const outlineLevels = function (root: NodeObj, summaries: Summary[]) {
  const { order, contained } = buildNesting(
    root,
    summaries.filter(s => s.kind === 'outline')
  )
  const levels = new Map<string, number>()
  for (const s of order) levels.set(s.id, 1 + Math.max(0, ...(contained.get(s.id) || []).map(x => levels.get(x.id) || 0)))
  return levels
}

/** The wrappers of a summary's range, or `null` when it is stale or not rendered. */
const rangeWrappers = function (mei: MindElixir, { parent, start, end }: Summary) {
  const parentObj = mei.findEle(parent).nodeObj
  const wrappers: HTMLElement[] = []
  for (let i = start; i <= end; i++) {
    const child = parentObj.children?.[i]
    if (!child) return null
    wrappers.push(getWrapper(mei.findEle(child.id)))
  }
  return wrappers
}

/**
 * Give the outlines room: pad the first and the last wrapper of each outlined
 * range along the way its siblings follow each other, so that neighbours keep
 * clear of the outline. Writes only (the directions it reads are attributes).
 */
export const reserveOutlineSpace = function (mei: MindElixir) {
  mei.nodes.querySelectorAll<HTMLElement>('.me-wrapper[data-outline-room]').forEach(w => {
    w.style.padding = ''
    delete w.dataset.outlineRoom
  })
  if (!mei.summaries.some(s => s.kind === 'outline')) return
  const levels = outlineLevels(mei.nodeData, mei.summaries)
  const room = new Map<HTMLElement, number[]>() // top right bottom left
  const need = (w: HTMLElement, side: number, px: number) => {
    const r = room.get(w) || [0, 0, 0, 0]
    r[side] = Math.max(r[side], px)
    room.set(w, r)
  }
  for (const summary of mei.summaries) {
    if (summary.kind !== 'outline') continue
    let wrappers: HTMLElement[] | null
    try {
      wrappers = rangeWrappers(mei, summary)
    } catch {
      continue // collapsed
    }
    if (!wrappers) continue
    const px = outlineMargin(levels.get(summary.id) || 1) + 4
    const treeSide = treeSideOf(wrappers[0])
    const sit = treeSide || wrappers[0].dataset.sit
    const inRow = sit === 'down' || sit === 'up'
    // clear of the neighbours on either end of the range
    need(wrappers[0], inRow ? 3 : 0, px)
    need(wrappers[wrappers.length - 1], inRow ? 1 : 2, px)
    // and clear of the parent, so the lines fanning out from it to the other
    // children do not cut through the outline
    const towardParent = { right: 3, left: 1, down: 0, up: 2 }[sit || 'right'] ?? 3
    for (const w of wrappers) need(w, towardParent, px)
  }
  for (const [w, r] of room) {
    w.style.padding = r.map(v => v + 'px').join(' ')
    w.dataset.outlineRoom = ''
  }
}

type Rect = { l: number; t: number; r: number; b: number }
type Point = [number, number]

/** The convex hull of `points`, clockwise on screen (monotone chain). */
const convexHull = function (points: Point[]): Point[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (pts.length < 3) return pts
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: Point[]) => {
    const out: Point[] = []
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop()
      out.push(p)
    }
    out.pop()
    return out
  }
  return [...half(pts), ...half([...pts].reverse())]
}

/** A closed path through `points` with every corner rounded. */
const roundedPolygon = function (points: [number, number][]) {
  const n = points.length
  const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1])
  const toward = (a: [number, number], b: [number, number], d: number): [number, number] => {
    const len = dist(a, b)
    return [a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len]
  }
  let d = ''
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n]
    const cur = points[i]
    const next = points[(i + 1) % n]
    const r = Math.min(OUTLINE_RADIUS, dist(prev, cur) / 2, dist(cur, next) / 2)
    const a = toward(cur, prev, r)
    const b = toward(cur, next, r)
    d += `${i === 0 ? 'M' : 'L'} ${a[0]} ${a[1]} Q ${cur[0]} ${cur[1]} ${b[0]} ${b[1]} `
  }
  return d + 'Z'
}

type Box = { l: number; t: number; r: number; b: number }

const boxIn = (mei: MindElixir, el: HTMLElement): Box => {
  const { offsetLeft, offsetTop } = getOffsetLT(mei.nodes, el)
  return { l: offsetLeft, t: offsetTop, r: offsetLeft + el.offsetWidth, b: offsetTop + el.offsetHeight }
}

/**
 * The areas the lines of a node cross on their way to its children and to its
 * children of the second kind: between the node and the row or column they
 * stand in, as wide or as high as that row or column. An outline drawn around
 * the topics alone would let those lines run in and out of it.
 */
const connectorAreas = function (mei: MindElixir, wrapper: HTMLElement): Box[] {
  const host = wrapper.firstElementChild as HTMLElement
  const p = boxIn(mei, host.firstElementChild as HTMLElement)
  const out: Box[] = []
  const add = (container: Element | undefined, side: string | undefined) => {
    if (!container || !side || container.children.length === 0) return
    const kids = Array.from(container.children, w => boxIn(mei, (w.firstElementChild as HTMLElement).firstElementChild as HTMLElement))
    const top = Math.min(p.t, ...kids.map(k => k.t))
    const bottom = Math.max(p.b + UNDERLINE, ...kids.map(k => k.b + UNDERLINE))
    const centers = [(p.l + p.r) / 2, ...kids.map(k => (k.l + k.r) / 2)]
    if (side === 'right') out.push({ l: p.r, r: Math.min(...kids.map(k => k.l)), t: top, b: bottom })
    else if (side === 'left') out.push({ l: Math.max(...kids.map(k => k.r)), r: p.l, t: top, b: bottom })
    else if (side === 'down') out.push({ l: Math.min(...centers), r: Math.max(...centers), t: p.b, b: Math.min(...kids.map(k => k.t)) })
    else out.push({ l: Math.min(...centers), r: Math.max(...centers), t: Math.max(...kids.map(k => k.b)), b: p.t })
  }
  const children = wrapper.children[1]
  if (children?.classList.contains('me-children')) {
    if (wrapper.dataset.tree) {
      // an indented tree: the line runs along the column from under the node
      const kids = Array.from(children.children, w => boxIn(mei, (w.firstElementChild as HTMLElement).firstElementChild as HTMLElement))
      const xs = [p.l, p.r, ...kids.map(k => (wrapper.dataset.tree === 'right' ? k.l : k.r))]
      const ys = [p.t, p.b + UNDERLINE, ...kids.map(k => (k.t + k.b) / 2)]
      out.push({ l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) })
    } else add(children, wrapper.dataset.grow)
  }
  add(freeBoxOf(host), wrapper.dataset.free)
  return out
}

const drawOutline = function (
  mei: MindElixir,
  summary: Summary,
  level: number,
  inner: Summary[],
  shapes: Map<string, Point[]>,
  extents?: Map<string, Extent>
) {
  const { id, style } = summary
  const wrappers = rangeWrappers(mei, summary)
  if (!wrappers) {
    console.warn('Child not found')
    return null
  }
  const m = outlineMargin(level)
  const areas: Box[] = []
  for (const wrapper of wrappers) {
    wrapper.querySelectorAll<HTMLElement>('.me-tpc').forEach(tpc => areas.push(boxIn(mei, tpc)))
    for (const w of [wrapper, ...wrapper.querySelectorAll<HTMLElement>('.me-wrapper')]) areas.push(...connectorAreas(mei, w))
  }
  const rects: Rect[] = areas.map(a => ({ l: a.l - m, t: a.t - m, r: a.r + m, b: a.b + m }))
  // whatever the outlines inside take, with a step of room around them
  for (const s of inner) {
    for (const [x, y] of shapes.get(s.id) || []) {
      rects.push({ l: x - OUTLINE_STEP, r: x + OUTLINE_STEP, t: y - OUTLINE_STEP, b: y + OUTLINE_STEP })
    }
  }
  // the smallest convex polygon holding every topic, every line and every inner
  // outline, each with its margin; the layout keeps everything else out of it
  // (see `reserveOutlineSpace`)
  const hull = convexHull(
    rects.flatMap(
      r =>
        [
          [r.l, r.t],
          [r.r, r.t],
          [r.r, r.b],
          [r.l, r.b],
        ] as Point[]
    )
  )
  shapes.set(id, hull)
  const d = roundedPolygon(hull)
  const mainTpc = wrappers[0].closest('.me-main > .me-wrapper')?.querySelector<HTMLElement>('.me-tpc')
  const color = style?.stroke || mainTpc?.style.borderColor || mei.theme.cssVar['--color']
  const group = creatGroup('s-' + id)
  const hotzone = document.createElementNS(svgNS, 'path')
  setAttributes(hotzone, { d, stroke: 'transparent', fill: 'none', 'stroke-width': '12' })
  const path = document.createElementNS(svgNS, 'path')
  setAttributes(path, { d, stroke: color, fill: color, 'fill-opacity': '0.07', 'stroke-width': '1.5', 'stroke-linejoin': 'round', class: 'outline' })
  group.append(path, hotzone)
  group.summaryObj = summary
  mei.outlineSvg.appendChild(group)
  extents?.set(id, {
    left: Math.min(...hull.map(p => p[0])),
    right: Math.max(...hull.map(p => p[0])),
    top: Math.min(...hull.map(p => p[1])),
    bottom: Math.max(...hull.map(p => p[1])),
  })
  return group
}

const drawSummary = function (mei: MindElixir, summary: Summary, inner: Summary[] = [], extents?: Map<string, Extent>) {
  const { id, label: summaryText, parent, start, end, style } = summary
  const { nodes, theme, summarySvg } = mei
  const parentEl = mei.findEle(parent)
  const parentObj = parentEl.nodeObj
  const side = getDirection(mei, summary)
  let left = Infinity
  let right = 0
  let startTop = 0
  let endBottom = 0
  let maxBottom = 0
  let minTop = Infinity
  let startLeft = Infinity
  let endRight = 0
  for (let i = start; i <= end; i++) {
    const child = parentObj.children?.[i]
    if (!child) {
      // the range is stale, let the caller decide when to clean it up
      console.warn('Child not found')
      return null
    }
    const wrapper = getWrapper(mei.findEle(child.id))
    const { offsetLeft, offsetTop } = getOffsetLT(nodes, wrapper)
    const offset = start === end ? 10 : 20
    if (i === start) startTop = offsetTop + offset
    if (i === end) endBottom = offsetTop + wrapper.offsetHeight - offset
    if (i === start) startLeft = offsetLeft + offset
    if (i === end) endRight = offsetLeft + wrapper.offsetWidth - offset
    if (offsetTop + wrapper.offsetHeight > maxBottom) maxBottom = offsetTop + wrapper.offsetHeight
    if (offsetTop < minTop) minTop = offsetTop
    if (offsetLeft < left) left = offsetLeft
    if (wrapper.offsetWidth + offsetLeft > right) right = wrapper.offsetWidth + offsetLeft
  }
  // shift the bracket outward so it doesn't overlap the summaries it encloses
  // the curve of the bracket extends 10px from the bracket line towards the nodes
  let push = 0
  if (inner.length > 0 && extents) {
    if (side === DirectionClass.UP) {
      let innerTop = Infinity
      for (const s of inner) {
        const e = extents.get(s.id)
        if (e && e.top < innerTop) innerTop = e.top
      }
      if (innerTop !== Infinity) push = Math.max(0, minTop - innerTop + GAP)
    } else if (side === DirectionClass.DOWN) {
      let innerBottom = -Infinity
      for (const s of inner) {
        const e = extents.get(s.id)
        if (e && e.bottom > innerBottom) innerBottom = e.bottom
      }
      if (innerBottom !== -Infinity) push = Math.max(0, innerBottom - maxBottom + GAP)
    } else if (side === DirectionClass.LHS) {
      let innerLeft = Infinity
      for (const s of inner) {
        const e = extents.get(s.id)
        if (e && e.left < innerLeft) innerLeft = e.left
      }
      if (innerLeft !== Infinity) push = Math.max(0, left + 10 - innerLeft + GAP)
    } else {
      let innerRight = -Infinity
      for (const s of inner) {
        const e = extents.get(s.id)
        if (e && e.right > innerRight) innerRight = e.right
      }
      if (innerRight !== -Infinity) push = Math.max(0, innerRight - right + 10 + GAP)
    }
  }
  let path
  let text
  const strokeColor = style?.stroke || theme.cssVar['--color']
  const labelColor = style?.labelColor || theme.cssVar['--color']
  const groupId = 's-' + id
  // Render label with markdown if available
  const renderedLabel = mei.markdown ? mei.markdown(summaryText, summary) : summaryText
  if (side === DirectionClass.UP) {
    // a row growing up: horizontal bracket above the sibling group, label above it
    const y = minTop - BRACKET_OFFSET - push
    const mid = (startLeft + endRight) / 2
    path = createPath(`M ${startLeft} ${y + 10} c 0 -5 5 -10 10 -10 L ${endRight - 10} ${y} c 5 0 10 5 10 10 M ${mid} ${y} v -10`, strokeColor)
    text = createLabel(renderedLabel, mid, y - 10 - DOWN_LABEL_GAP, {
      anchor: 'middle',
      valign: 'bottom',
      color: labelColor,
      dataType: 'summary',
      svgId: groupId,
      html: !!mei.markdown,
    })
  } else if (side === DirectionClass.DOWN) {
    // top-down layout: horizontal bracket below the sibling group
    const y = maxBottom + BRACKET_OFFSET + push
    const mid = (startLeft + endRight) / 2
    path = createPath(`M ${startLeft} ${y - 10} c 0 5 5 10 10 10 L ${endRight - 10} ${y} c 5 0 10 -5 10 -10 M ${mid} ${y} v 10`, strokeColor)
    // top-align the label at the stem end so multi-line labels grow downwards
    // instead of covering the bracket
    text = createLabel(renderedLabel, mid, y + 10 + DOWN_LABEL_GAP, {
      anchor: 'middle',
      valign: 'top',
      color: labelColor,
      dataType: 'summary',
      svgId: groupId,
      html: !!mei.markdown,
    })
  } else {
    const offset = !parentObj.parent ? 0 : 10
    const top = startTop + offset
    const bottom = endBottom + offset
    const md = (top + bottom) / 2
    if (side === DirectionClass.LHS) {
      path = createPath(
        `M ${left + 10 - push} ${top} c -5 0 -10 5 -10 10 L ${left - push} ${bottom - 10} c 0 5 5 10 10 10 M ${left - push} ${md} h -10`,
        strokeColor
      )
      text = createLabel(renderedLabel, left - 20 - push, md, {
        anchor: 'end',
        color: labelColor,
        dataType: 'summary',
        svgId: groupId,
        html: !!mei.markdown,
      })
    } else {
      path = createPath(
        `M ${right - 10 + push} ${top} c 5 0 10 5 10 10 L ${right + push} ${bottom - 10} c 0 5 -5 10 -10 10 M ${right + push} ${md} h 10`,
        strokeColor
      )
      text = createLabel(renderedLabel, right + 20 + push, md, {
        anchor: 'start',
        color: labelColor,
        dataType: 'summary',
        svgId: groupId,
        html: !!mei.markdown,
      })
    }
  }
  const group = creatGroup(groupId)
  group.appendChild(path)
  // Add label to the label container instead of SVG group
  mei.labelContainer.appendChild(text)
  calculatePrecisePosition(text)
  group.summaryObj = summary
  group.labelEl = text // Store reference to label element
  summarySvg.appendChild(group)
  // record the visual extent (bracket + label) for enclosing summaries
  const labelW = text.offsetWidth
  const labelH = text.offsetHeight
  let extent: Extent
  if (side === DirectionClass.UP) {
    const y = minTop - BRACKET_OFFSET - push
    const mid = (startLeft + endRight) / 2
    extent = {
      top: y - 10 - DOWN_LABEL_GAP - labelH,
      bottom: y + 10,
      left: Math.min(startLeft, mid - labelW / 2),
      right: Math.max(endRight, mid + labelW / 2),
    }
  } else if (side === DirectionClass.DOWN) {
    const y = maxBottom + BRACKET_OFFSET + push
    const mid = (startLeft + endRight) / 2
    extent = {
      top: y - 10,
      bottom: y + 10 + DOWN_LABEL_GAP + labelH,
      left: Math.min(startLeft, mid - labelW / 2),
      right: Math.max(endRight, mid + labelW / 2),
    }
  } else if (side === DirectionClass.LHS) {
    const offset = !parentObj.parent ? 0 : 10
    const md = (startTop + offset + endBottom + offset) / 2
    extent = {
      left: left - 20 - push - labelW,
      right: left - push + 10,
      top: Math.min(startTop + offset, md - labelH / 2),
      bottom: Math.max(endBottom + offset, md + labelH / 2),
    }
  } else {
    const offset = !parentObj.parent ? 0 : 10
    const md = (startTop + offset + endBottom + offset) / 2
    extent = {
      left: right + push - 10,
      right: right + 20 + push + labelW,
      top: Math.min(startTop + offset, md - labelH / 2),
      bottom: Math.max(endBottom + offset, md + labelH / 2),
    }
  }
  extents?.set(id, extent)
  return group
}

export const createSummary = function (this: MindElixir, options: SummaryOptions = {}) {
  const { currentNodes: nodes, summaries, bus } = this
  // `currentNodes` is `[]` (not null) when nothing is selected, so the range —
  // not the array — decides whether there is anything to summarize.
  const range = calcRange(nodes)
  if (!range) return
  const { parent, start, end } = range
  const summary: Summary = { id: generateUUID(), parent, start, end, label: options.kind === 'outline' ? '' : 'summary', style: options.style }
  if (options.kind) summary.kind = options.kind
  summaries.push(summary)
  // an outline takes room in the layout; a bracket only needs the summaries re-rendered
  if (summary.kind === 'outline') this.linkDiv()
  else this.renderSummary()
  const g = this.nodes.querySelector('#s-' + summary.id) as SummarySvg | null
  if (g) this.editSummary(g)
  bus.fire('operation', {
    name: 'createSummary',
    target: summary,
  })
}

export const createSummaryFrom = function (this: MindElixir, summary: Omit<Summary, 'id'>) {
  // now I know the goodness of overloading
  const id = generateUUID()
  const newSummary = { ...summary, id }
  this.summaries.push(newSummary)
  if (newSummary.kind === 'outline') this.linkDiv()
  else this.renderSummary()
  this.bus.fire('operation', {
    name: 'createSummary',
    target: newSummary,
  })
}

export const removeSummary = function (this: MindElixir, id: string) {
  const target = this.summaries.find(summary => summary.id === id)
  if (!target || !detachSummary(this, id)) return
  // clear stale selection so a following Delete/F2 won't act on the removed summary
  if (this.currentSummary?.summaryObj.id === id) this.unselectSummary()
  // re-render so enclosing summaries pull their brackets/labels back inward
  // after the removed summary no longer occupies space (nested summary case);
  // an outline also gives back the room it took in the layout
  if (target.kind === 'outline') this.linkDiv()
  else this.renderSummary()
  this.bus.fire('operation', {
    name: 'removeSummary',
    target,
  })
}

export const selectSummary = function (this: MindElixir, el: SummarySvg) {
  const label = el.labelEl
  if (label) {
    label.classList.add('selected')
  } else {
    el.classList.add('selected') // an outline has no label
  }
  this.currentSummary = el
  this.bus.fire('selectSummary', el.summaryObj)
}

export const unselectSummary = function (this: MindElixir) {
  this.currentSummary?.labelEl?.classList.remove('selected')
  this.currentSummary?.classList.remove('selected')
  this.currentSummary = null
  this.bus.fire('unselectSummary')
}

export const renderSummary = function (this: MindElixir) {
  this.summarySvg.innerHTML = ''
  this.outlineSvg.innerHTML = ''
  // outlines lie under everything else
  this.nodes.insertAdjacentElement('afterbegin', this.outlineSvg)
  // remove stale summary labels, keep arrow labels intact
  this.labelContainer.querySelectorAll('.svg-label[data-type="summary"]').forEach(el => el.remove())
  if (this.summaries.length === 0) {
    this.nodes.insertAdjacentElement('beforeend', this.summarySvg)
    return
  }
  const staleIds: string[] = []
  const { order, contained } = buildNesting(this.nodeData, this.summaries)
  const levels = outlineLevels(this.nodeData, this.summaries)
  const extents = new Map<string, Extent>()
  const shapes = new Map<string, Point[]>()
  // draw innermost summaries first so enclosing ones can account for their extents
  for (const summary of order) {
    try {
      const g =
        summary.kind === 'outline'
          ? drawOutline(this, summary, levels.get(summary.id) || 1, contained.get(summary.id) || [], shapes, extents)
          : drawSummary(this, summary, contained.get(summary.id) || [], extents)
      if (g === null) staleIds.push(summary.id)
    } catch (e) {
      // a collapsed node can't be measured; keep the summary in the data
      console.warn('Node may not be expanded')
    }
  }
  // clean up after the iteration, mutating `summaries` inside it would skip summaries
  staleIds.forEach(id => detachSummary(this, id))
  this.nodes.insertAdjacentElement('beforeend', this.summarySvg)
}

export const editSummary = function (this: MindElixir, el: SummarySvg) {
  if (!el) return
  if (!el.labelEl) return
  editSvgText(this, el.labelEl, el.summaryObj)
}
