import type MindElixir from './index'
import { createPath, createLinkSvg } from './utils/svg'
import { getOffsetLT } from './utils/index'
import { UNDERLINE, commentLine, freeLine, treeLine } from './utils/generateBranch'
import { classOfGrow, commentWrapperOf, expanderOf, freeBoxOf, syncLayout } from './utils/grow'
import { reserveOutlineSpace } from './summary'
import { directionOf } from './utils/dom'
import type { Wrapper, Topic, Expander } from './types/dom'
import type { Grow } from './types/index'

/** How a `<path>` is stroked: an ordinary line, the line to a comment, the line to a child of the second kind. */
type Stroke = 'line' | 'comment' | 'free'

/** One `<path>`. `d` may hold several `M …` subpaths when they share a stroke. */
type SubPath = { d: string; color: string; stroke: Stroke }

/**
 * Fold a sublink into `out`, merging it into the previous `<path>` when both
 * share a stroke. Every sublink used to be its own element, and inserting
 * thousands of fresh elements into the live document (style resolution
 * included) measured ~6 ms at 5.5k nodes — more than the string building and
 * the geometry reads combined. Subpaths render identically because `main`/`sub`
 * always return absolute commands starting with `M`.
 */
const pushSubPath = (out: SubPath[], d: string, color: string, stroke: Stroke = 'line') => {
  const last = out[out.length - 1]
  if (last && last.color === color && last.stroke === stroke) {
    last.d += ' ' + d
  } else {
    out.push({ d, color, stroke })
  }
}

/** An expander and where its top-left corner goes, inside its `.me-parent`. */
type ExpanderPlace = { el: Expander; left: number; top: number }

type MainBranch = {
  el: Wrapper
  tpc: Topic
  /** Path of the line joining this main node to the root. */
  d: string
  branchColor: string
  /** Freshly attached, still empty `<svg>` that will hold this branch's sublinks. */
  svg: SVGSVGElement | null
  /** `null` when this branch was skipped because `mainNode` selected another one. */
  subPaths: SubPath[] | null
}

type Box = { T: number; L: number; W: number; H: number }

const boxOf = (ref: HTMLElement, tpc: HTMLElement): Box => {
  const { offsetLeft, offsetTop } = getOffsetLT(ref, tpc)
  return { L: offsetLeft, T: offsetTop, W: tpc.offsetWidth, H: tpc.offsetHeight }
}

const drawPaths = (svg: SVGElement, paths: SubPath[]) => {
  const frag = document.createDocumentFragment()
  for (const subPath of paths) {
    const path = createPath(subPath.d, subPath.color, subPath.stroke === 'line' ? '2' : '1.5')
    if (subPath.stroke === 'comment') path.setAttribute('stroke-dasharray', '1 4')
    if (subPath.stroke === 'free') path.setAttribute('stroke-dasharray', '6 4')
    if (subPath.stroke !== 'line') path.setAttribute('stroke-linecap', 'round')
    frag.appendChild(path)
  }
  svg.appendChild(frag)
}

/**
 * Link nodes with svg,
 * only link specific node if `mainNode` is present
 *
 * procedure:
 * 0. bring the per-node directions on the wrappers up to date with the data
 * 1. generate main link
 * 2. generate links inside main node, if `mainNode` is presented, only generate the link of the specific main node
 * 3. generate custom link
 * 4. generate summary
 * @param mainNode regenerate sublink of the specific main node
 */
const linkDiv = function (this: MindElixir, mainNode?: Wrapper) {
  console.time('linkDiv')
  // callers pass the offset parent of what changed; inside a comment or among
  // children of the second kind that is a `.me-parent`, so go up to its branch
  // (none for the root's own: then everything is redrawn)
  if (mainNode) mainNode = (mainNode.closest('.me-main > .me-wrapper') as Wrapper | null) ?? undefined

  // Writes only: directions and the room outlines need. Everything measured
  // below sees them.
  syncLayout(this)
  reserveOutlineSpace(this)

  const root = this.map.querySelector('.me-root') as HTMLElement
  const rootTpc = root.firstElementChild as Topic
  const rootBox = boxOf(this.nodes, rootTpc)
  const pT = rootBox.T
  const pL = rootBox.L
  const pW = rootBox.W
  const pH = rootBox.H
  // Loop invariants: they used to be read inside the loop, costing one forced
  // layout per main node for a value that cannot change while we draw.
  const containerHeight = this.nodes.offsetHeight
  const containerWidth = this.nodes.offsetWidth

  const mainNodeList = this.map.querySelectorAll('.me-main > .me-wrapper')
  this.lines.innerHTML = ''
  // a row of main nodes (down / up map): their lines run along it halfway
  // between the root and the row — the wrappers' near edges line up, the topics
  // need not (a comment above one pushes it down)
  let bus: number | undefined
  const row = this.map.querySelector<HTMLElement>('.me-main.down, .me-main.up')
  if (row && mainNodeList.length) {
    const first = mainNodeList[0] as HTMLElement
    const { offsetTop } = getOffsetLT(this.nodes, first)
    bus = row.classList.contains('down') ? (pT + pH + offsetTop) / 2 : (pT + offsetTop + first.offsetHeight) / 2
  }

  // ---- Phase 0: swap in fresh sublink containers ----
  const subSvgs: (SVGSVGElement | null)[] = []
  for (let i = 0; i < mainNodeList.length; i++) {
    const el = mainNodeList[i] as Wrapper
    if (mainNode && mainNode !== el) {
      subSvgs.push(null)
      continue
    }
    const svg = createLinkSvg('subLines')
    // svg tag name is lower case
    const svgLine = el.lastChild as SVGSVGElement
    if (svgLine.tagName === 'svg') svgLine.remove()
    el.appendChild(svg)
    subSvgs.push(svg)
  }

  // ---- Phase 1: measure ----
  // Every geometry read happens here, before any path is written.
  const branches: MainBranch[] = []
  const expanders: ExpanderPlace[] = []
  const rootTree = root.dataset.tree !== undefined
  const palette = this.theme.palette

  for (let i = 0; i < mainNodeList.length; i++) {
    const el = mainNodeList[i] as Wrapper
    const tpc = el.firstChild.firstChild
    const { offsetLeft: cL, offsetTop: cT } = getOffsetLT(this.nodes, tpc)
    const cW = tpc.offsetWidth
    const cH = tpc.offsetHeight
    const direction = directionOf(el.parentNode as Element)

    const branchColor = tpc.nodeObj.branchColor || palette[i % palette.length]
    const d = rootTree
      ? treeLine(rootBox, { L: cL, T: cT, W: cW, H: cH }, 'right', direction === 'up' ? 'up' : 'down', true)
      : this.generateMainBranch({
          pT,
          pL,
          pW,
          pH,
          cT,
          cL,
          cW,
          cH,
          direction,
          containerHeight,
          containerWidth,
          bus,
        })

    // generate link inside main node
    let subPaths: SubPath[] | null = null
    if (subSvgs[i]) {
      subPaths = []
      collectSubPaths(this, subPaths, expanders, branchColor, el, el, true)
    }

    branches.push({ el, tpc, svg: subSvgs[i], d, branchColor, subPaths })
  }

  // the root's comment and children of the second kind are drawn in the root's layer
  const rootPaths: SubPath[] = []
  collectExtras(this, rootPaths, expanders, this.theme.cssVar['--color'], this.nodes, root, root, rootBox, true)

  // ---- Phase 2: draw ----
  // No layout reads from here on, so nothing can force another reflow.
  for (const { el, left, top } of expanders) {
    el.style.left = left + 'px'
    el.style.top = top + 'px'
  }
  const mainFrag = document.createDocumentFragment()
  for (const branch of branches) {
    branch.tpc.style.borderColor = branch.branchColor
    mainFrag.appendChild(createPath(branch.d, branch.branchColor, '3'))

    if (!branch.svg || !branch.subPaths) continue
    drawPaths(branch.svg, branch.subPaths)
  }
  this.lines.appendChild(mainFrag)
  drawPaths(this.lines, rootPaths)

  this.labelContainer.innerHTML = ''
  this.renderArrow()
  this.renderSummary()
  console.timeEnd('linkDiv')
  this.bus.fire('linkDiv')
}

/** Where an expander goes: just outside the edge the children leave from. */
const placeExpander = (el: Expander, tpc: Topic, grow: Grow, boxed: boolean, treeSide?: 'left' | 'right'): ExpanderPlace => {
  const L = tpc.offsetLeft
  const T = tpc.offsetTop
  const W = tpc.offsetWidth
  const H = tpc.offsetHeight
  if (treeSide) {
    // where the tree's line leaves the node
    const inset = Math.min(18, W / 2)
    const x = treeSide === 'right' ? L + inset : L + W - inset
    const y = grow === 'up' ? T : boxed ? T + H : T + H + UNDERLINE
    return { el, left: x - 9, top: y - 9 }
  }
  const lineY = boxed ? T + H / 2 : T + H + UNDERLINE
  const out = boxed ? 1 : 13 // a box's expander sits on its border, an underlined node's past its end
  let x: number
  let y: number
  if (grow === 'right') {
    x = L + W + out
    y = lineY
  } else if (grow === 'left') {
    x = L - out
    y = lineY
  } else if (grow === 'down') {
    x = L + W / 2
    y = boxed ? T + H : T + H + UNDERLINE
  } else {
    x = L + W / 2
    y = T
  }
  return { el, left: x - 9, top: y - 9 }
}

/** The lines from a node (`host` is its `.me-parent` or the `.me-root`) to its comment and its children of the second kind. */
const collectExtras = function (
  mei: MindElixir,
  out: SubPath[],
  expanders: ExpanderPlace[],
  color: string,
  ref: HTMLElement,
  wrapper: HTMLElement,
  host: HTMLElement,
  p: Box,
  boxed: boolean
) {
  const comment = commentWrapperOf(host)
  if (comment) {
    const side = wrapper.dataset.callout === 'left' ? 'left' : 'right'
    pushSubPath(out, commentLine(p, boxOf(ref, comment.firstChild.firstChild), side), color, 'comment')
    collectSubPaths(mei, out, expanders, color, ref, comment, true)
  }
  const freeBox = freeBoxOf(host)
  if (freeBox) {
    const side = (wrapper.dataset.free || 'down') as Grow
    for (let i = 0; i < freeBox.children.length; i++) {
      const child = freeBox.children[i] as Wrapper
      const childTpc = child.firstChild.firstChild
      const bc = childTpc.nodeObj.branchColor || color
      pushSubPath(out, freeLine(p, boxOf(ref, childTpc), side, boxed), bc, 'free')
      collectSubPaths(mei, out, expanders, bc, ref, child, true)
    }
  }
}

/**
 * Collect the lines of a subtree into `out` (measure only, no writes): from the
 * node to its comment, to its children of the second kind, and to each of its
 * children, each line leaving the side the node's children grow to.
 *
 * @param ref the layer the lines are drawn in (the main wrapper, or the map for the root's extras)
 * @param boxed the node is drawn as a box (see `SubLineParams.boxed`)
 */
const collectSubPaths = function (
  mei: MindElixir,
  out: SubPath[],
  expanders: ExpanderPlace[],
  branchColor: string,
  ref: HTMLElement,
  wrapper: Wrapper,
  boxed: boolean
) {
  const parent = wrapper.firstChild
  const tpc = parent.firstChild
  const p = boxOf(ref, tpc)
  const grow = (wrapper.dataset.grow || 'right') as Grow

  collectExtras(mei, out, expanders, branchColor, ref, wrapper, parent, p, boxed)

  const expander = expanderOf(parent)
  if (!expander) return
  const treeSide = wrapper.dataset.tree as 'left' | 'right' | undefined
  expanders.push(placeExpander(expander, tpc, grow, boxed, treeSide))
  // `expanded` is set in the layout phase
  if (!expander.expanded) return
  const childrenEl = wrapper.children[1]
  if (!childrenEl?.classList.contains('me-children')) return
  const direction = classOfGrow[grow]
  // children in a row or a tree are boxes; children in a column are underlined
  const childBoxed = grow === 'down' || grow === 'up'
  if (treeSide) {
    for (let i = 0; i < childrenEl.children.length; i++) {
      const child = childrenEl.children[i] as Wrapper
      const childTpc = child.firstChild.firstChild
      const bc = childTpc.nodeObj.branchColor || branchColor
      pushSubPath(out, treeLine(p, boxOf(ref, childTpc), treeSide, grow, boxed), bc)
      collectSubPaths(mei, out, expanders, bc, ref, child, true)
    }
    return
  }
  // a row's lines run along it in the gap before it, half the gap away from it
  let bus: number | undefined
  if (childBoxed) {
    const gap = parseFloat(mei.container.style.getPropertyValue('--node-gap-x')) / 2
    const { offsetTop } = getOffsetLT(ref, childrenEl as HTMLElement)
    bus = grow === 'down' ? offsetTop - gap : offsetTop + (childrenEl as HTMLElement).offsetHeight + gap
  }
  const children = childrenEl.children
  for (let i = 0; i < children.length; i++) {
    const child = children[i] as Wrapper
    const childTpc = child.firstChild.firstChild
    const c = boxOf(ref, childTpc)
    const bc = childTpc.nodeObj.branchColor || branchColor
    pushSubPath(out, mei.generateSubBranch({ pT: p.T, pL: p.L, pW: p.W, pH: p.H, cT: c.T, cL: c.L, cW: c.W, cH: c.H, direction, boxed, bus }), bc)
    collectSubPaths(mei, out, expanders, bc, ref, child, childBoxed)
  }
}

export default linkDiv
