import type MindElixir from '../index'
import { DOWN, LEFT, RIGHT, SIDE, UP } from '../const'
import type { Expander, Parent, Topic, Wrapper } from '../types/dom'
import { DirectionClass, type Grow, type NodeObj } from '../types/index'

/**
 * Per-node directions, comments and children of the second kind.
 *
 * Every wrapper carries attributes, written by {@link syncLayout} before each
 * measuring pass and read by the CSS and the line drawing:
 * - `data-sit`: the way the node sits from its parent (the parent's growth, or
 *   the side its parent's free children take); `up` for a comment; the main
 *   container's side for a main node;
 * - `data-grow`: the way its children grow — its own `grow`, unless that is
 *   missing or points back toward the parent, in which case it continues the
 *   way it sits;
 * - `data-free`: the side its children of the second kind take — the first
 *   free one of down, its outward side, the other side;
 * - `data-callout`: the side its comment stands on (`left` or `right`).
 *
 * They are derived from the data and the place of the wrapper in the tree, so a
 * node that was moved, or whose ancestor turned, is right after the next pass.
 */

export const opposite: Record<Grow, Grow> = { up: 'down', down: 'up', left: 'right', right: 'left' }

export const growOfClass: Record<DirectionClass, Grow> = { lhs: 'left', rhs: 'right', down: 'down', up: 'up' }
export const classOfGrow: Record<Grow, DirectionClass> = {
  left: DirectionClass.LHS,
  right: DirectionClass.RHS,
  down: DirectionClass.DOWN,
  up: DirectionClass.UP,
}

/** The direction a node's children take, given the way the node sits. */
export const resolveGrow = (grow: Grow | undefined, sit: Grow): Grow => (grow && grow !== opposite[sit] ? grow : sit)

/** The side a node's children of the second kind take: one not used by its parent line or its children. */
export const freeSide = (used: Grow[], outward: 'left' | 'right'): Grow => {
  const other = outward === 'left' ? 'right' : 'left'
  return (['down', outward, other, 'up'] as Grow[]).find(d => !used.includes(d))!
}

/** Is this node the comment of its parent? */
export const isComment = (node: NodeObj) => !!node.parent && node.parent.comment === node

/** Is this node a child of the second kind? */
export const isFreeChild = (node: NodeObj) => !!node.parent?.freeChildren?.includes(node)

const childByClass = <T extends HTMLElement>(host: Element, cls: string) =>
  Array.prototype.find.call(host.children, (el: Element) => el.classList.contains(cls)) as T | undefined

/** The expander of a `.me-parent`, if it has one. */
export const expanderOf = (parent: Element) => childByClass<Expander>(parent, 'me-epd')

/** The `.me-comment` box of a `.me-parent` or `.me-root`, if the node has a comment. */
export const commentBoxOf = (host: Element) => childByClass<HTMLElement>(host, 'me-comment')

/** The wrapper of a node's comment, if the node has one. */
export const commentWrapperOf = (host: Element) => commentBoxOf(host)?.firstElementChild as Wrapper | undefined

/** The `.me-free` box holding the children of the second kind of a `.me-parent` or `.me-root`. */
export const freeBoxOf = (host: Element) => childByClass<HTMLElement>(host, 'me-free')

/** The side a node's siblings stand as an indented tree on, if they do (its parent's `data-tree`). */
export const treeSideOf = (wrapper: HTMLElement): Side | null => {
  const container = wrapper.parentElement
  const owner = container?.classList.contains('me-main') ? container : container?.classList.contains('me-children') ? container.parentElement : null
  const side = owner?.dataset.tree
  return side === 'left' || side === 'right' ? side : null
}

/**
 * The way a rendered node sits and grows, as the last pass laid it out. The
 * root has neither. `column`: its siblings stand one under another (a column,
 * or an indented tree); otherwise side by side in a row.
 */
export const placeOf = (tpc: Topic): { sit: Grow; grow: Grow; tree: boolean; column: boolean; treeSide: Side | null } | null => {
  const wrapper = tpc.parentElement?.parentElement as HTMLElement | null
  if (!wrapper?.classList.contains('me-wrapper')) return null
  const { sit, grow } = wrapper.dataset
  if (!sit || !grow) return null
  const treeSide = treeSideOf(wrapper)
  return {
    sit: sit as Grow,
    grow: grow as Grow,
    tree: wrapper.dataset.tree !== undefined,
    column: sit === 'left' || sit === 'right' || !!treeSide,
    treeSide,
  }
}

/** Element holding a comment wrapper. */
export const createCommentBox = function (mei: MindElixir, comment: NodeObj) {
  const box = document.createElement('div')
  box.className = 'me-comment'
  box.appendChild(mei.createWrapper(comment).grp)
  return box
}

/** Element holding the wrappers of the children of the second kind. */
export const createFreeBox = function (mei: MindElixir, nodes: NodeObj[]) {
  const box = document.createElement('div')
  box.className = 'me-free'
  for (const node of nodes) box.appendChild(mei.createWrapper(node).grp)
  return box
}

/** Put a node's free children and comment into its `.me-parent` / `.me-root`. */
export const appendExtras = function (mei: MindElixir, host: HTMLElement, nodeObj: NodeObj) {
  if (nodeObj.freeChildren?.length) host.appendChild(createFreeBox(mei, nodeObj.freeChildren))
  if (nodeObj.comment) host.appendChild(createCommentBox(mei, nodeObj.comment))
}

/** Rebuild a node's free children and comment from its data. */
export const renderExtras = function (mei: MindElixir, host: HTMLElement, nodeObj: NodeObj) {
  freeBoxOf(host)?.remove()
  commentBoxOf(host)?.remove()
  appendExtras(mei, host, nodeObj)
}

const setData = (el: HTMLElement, key: string, value: string) => {
  if (el.dataset[key] !== value) el.dataset[key] = value
}

type Side = 'left' | 'right'

/** How the parent lays out the node's siblings, as far as the node is concerned. */
type From = {
  /** The side the branch leans to: where a node standing in a row puts its comment, and where a tree is indented. */
  side: Side
  /** The parent's children stand as an indented tree (and the node continues it if it goes on the same way). */
  tree: boolean
}

const setTree = (el: HTMLElement, side: Side | null) => {
  if (side) setData(el, 'tree', side)
  else if (el.dataset.tree !== undefined) delete el.dataset.tree
}

const visitExtras = (wrapper: HTMLElement, host: Element, used: Grow[], outward: Side) => {
  const free = freeSide(used, outward)
  setData(wrapper, 'free', free)
  const comment = commentWrapperOf(host)
  if (comment) visit(comment, 'up', { side: outward, tree: false })
  const freeBox = freeBoxOf(host)
  if (freeBox) for (let i = 0; i < freeBox.children.length; i++) visit(freeBox.children[i] as Wrapper, free, { side: outward, tree: false })
}

/**
 * Whether a node growing down or up stands its children as an indented tree:
 * its own `tree` if set, otherwise as its parent does when it goes on the
 * parent's way.
 */
export const resolveTree = (node: NodeObj, sit: Grow, grow: Grow, parentTree: boolean) =>
  (grow === 'down' || grow === 'up') && (node.tree ?? (parentTree && grow === sit))

const visit = (wrapper: Wrapper, sit: Grow, from: From) => {
  const p = wrapper.firstElementChild as Parent
  const node = (p.firstElementChild as Topic).nodeObj
  const grow = resolveGrow(node.grow, sit)
  const outward: Side = grow === 'left' || grow === 'right' ? grow : sit === 'left' || sit === 'right' ? sit : from.side
  const tree = resolveTree(node, sit, grow, from.tree)
  setData(wrapper, 'sit', sit)
  setData(wrapper, 'grow', grow)
  setData(wrapper, 'callout', outward)
  setTree(wrapper, tree ? outward : null)
  visitExtras(wrapper, p, tree ? [opposite[sit], grow, outward] : [opposite[sit], grow], outward)
  const children = wrapper.children[1]
  if (children?.classList.contains('me-children')) {
    for (let i = 0; i < children.children.length; i++) visit(children.children[i] as Wrapper, grow, { side: outward, tree })
  }
}

/** The ways the root's children grow, by the map's direction. */
export const rootGrows = (direction: number): Grow[] =>
  direction === LEFT
    ? ['left']
    : direction === RIGHT
      ? ['right']
      : direction === SIDE
        ? ['left', 'right']
        : direction === DOWN
          ? ['down']
          : direction === UP
            ? ['up']
            : []

/**
 * Write `data-sit` / `data-grow` / `data-free` / `data-callout` on every
 * wrapper. Writes only, no reads, so it costs one style recalculation before
 * the measuring pass that follows.
 */
export const syncLayout = function (mei: MindElixir) {
  const root = mei.nodes.querySelector('.me-root') as HTMLElement | null
  if (!root) return
  setData(root, 'callout', 'right')
  // the root's children stand as a tree in a down or up map when the root says so
  const rootTree = (mei.direction === DOWN || mei.direction === UP) && !!mei.nodeData.tree
  setTree(root, rootTree ? 'right' : null)
  mei.nodes.classList.toggle('tree', rootTree)
  visitExtras(root, root, rootTree ? [...rootGrows(mei.direction), 'right'] : rootGrows(mei.direction), 'right')
  mei.nodes.querySelectorAll<HTMLElement>(':scope > .me-main').forEach(main => {
    const cls = [DirectionClass.LHS, DirectionClass.RHS, DirectionClass.DOWN, DirectionClass.UP].find(c => main.classList.contains(c))!
    const sit = growOfClass[cls]
    setTree(main, rootTree ? 'right' : null)
    for (let i = 0; i < main.children.length; i++) visit(main.children[i] as Wrapper, sit, { side: 'right', tree: rootTree })
  })
}
