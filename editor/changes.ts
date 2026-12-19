// What changed between two versions of a map, item by item, and how to carry
// one item's state from one version into another (stage, unstage, revert).
//
// An item is a node (its own fields and its place: parent and order among
// siblings), an arrow, a summary, or the map's own fields.

import { NODE_FIELDS, type Json, type JsonObject, type MapDoc, type MapNode, normalizeDoc, SECTIONS } from './format'

export type ItemKey = string // node id, "arrows:<id>", "summaries:<id>", or MAP_ITEM
export const MAP_ITEM = 'map'

export interface Change {
  kind: 'added' | 'removed' | 'changed'
  /** Fields whose values differ (for nodes: "topic" among them). */
  fields?: string[]
  /** The node now has another parent, or another place among its siblings. */
  moved?: boolean
}

interface NodeInfo {
  node: MapNode
  parent: string | null
  /** Where in the parent: "children", or the field holding it (a comment). */
  slot: string
}

/** Where nodes sit under a node: lists in order, or single places. */
const SLOTS: Record<string, 'one' | 'list'> = { children: 'list', ...NODE_FIELDS }
const isList = (slot: string) => SLOTS[slot] === 'list'

/** The nodes directly under a node: its children and the nodes its fields hold. */
export function subNodes(node: MapNode): { node: MapNode; slot: string }[] {
  const out: { node: MapNode; slot: string }[] = []
  for (const slot of Object.keys(SLOTS)) {
    const v = node[slot] as MapNode | MapNode[] | undefined
    if (!v) continue
    for (const n of Array.isArray(v) ? v : [v]) out.push({ node: n, slot })
  }
  return out
}

export interface Flat {
  nodes: Map<string, NodeInfo>
  items: Map<ItemKey, JsonObject>
  map: JsonObject
}

export function flatten(doc: MapDoc): Flat {
  const nodes = new Map<string, NodeInfo>()
  const walk = (node: MapNode, parent: string | null, slot: string) => {
    nodes.set(node.id, { node, parent, slot })
    for (const s of subNodes(node)) walk(s.node, node.id, s.slot)
  }
  if (doc.nodeData) walk(doc.nodeData, null, 'root')
  const items = new Map<ItemKey, JsonObject>()
  for (const s of SECTIONS) for (const item of (doc[s] as JsonObject[] | undefined) ?? []) items.set(`${s}:${item.id}`, item)
  return { nodes, items, map: mapFields(doc) }
}

function mapFields(doc: MapDoc): JsonObject {
  const out: JsonObject = {}
  for (const [k, v] of Object.entries(doc)) if (k !== 'nodeData' && !(SECTIONS as readonly string[]).includes(k)) out[k] = v as Json
  return out
}

export function ownFields(node: MapNode): JsonObject {
  const out: JsonObject = {}
  for (const [k, v] of Object.entries(node)) if (!SLOTS[k] && k !== 'id' && k !== 'parent') out[k] = v as Json
  return out
}

export function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function differingFields(a: JsonObject, b: JsonObject): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].filter(k => !same(a[k], b[k])).sort((x, y) => (x === 'topic' ? -1 : y === 'topic' ? 1 : x.localeCompare(y)))
}

/** Every item that differs from `a` to `b`. */
export function diff(a: MapDoc, b: MapDoc): Map<ItemKey, Change> {
  const fa = flatten(normalizeDoc(a))
  const fb = flatten(normalizeDoc(b))
  const out = new Map<ItemKey, Change>()

  const moved = movedNodes(fa, fb)
  for (const [id, ib] of fb.nodes) {
    const ia = fa.nodes.get(id)
    if (!ia) {
      out.set(id, { kind: 'added' })
      continue
    }
    const fields = differingFields(ownFields(ia.node), ownFields(ib.node))
    const isMoved = moved.has(id)
    if (fields.length || isMoved) out.set(id, { kind: 'changed', ...(fields.length ? { fields } : {}), ...(isMoved ? { moved: true } : {}) })
  }
  for (const id of fa.nodes.keys()) if (!fb.nodes.has(id)) out.set(id, { kind: 'removed' })

  for (const [key, ib] of fb.items) {
    const ia = fa.items.get(key)
    if (!ia) out.set(key, { kind: 'added' })
    else {
      const fields = differingFields(ia, ib)
      if (fields.length) out.set(key, { kind: 'changed', fields })
    }
  }
  for (const key of fa.items.keys()) if (!fb.items.has(key)) out.set(key, { kind: 'removed' })

  const mapChanged = differingFields(fa.map, fb.map)
  if (mapChanged.length) out.set(MAP_ITEM, { kind: 'changed', fields: mapChanged })
  return out
}

/**
 * Nodes that changed parent, or left the longest run of siblings that kept
 * their order — so inserting one node does not mark its siblings as moved.
 */
function movedNodes(fa: Flat, fb: Flat): Set<string> {
  const moved = new Set<string>()
  for (const [id, ib] of fb.nodes) {
    const ia = fa.nodes.get(id)
    if (ia && (ia.parent !== ib.parent || ia.slot !== ib.slot)) moved.add(id)
  }
  for (const [id, ib] of fb.nodes) {
    const ia = fa.nodes.get(id)
    if (!ia) continue
    for (const slot of Object.keys(SLOTS).filter(isList)) {
      const common = (n: MapNode, other: Flat) =>
        ((n[slot] as MapNode[] | undefined) ?? []).map(c => c.id).filter(c => other.nodes.get(c)?.parent === id && other.nodes.get(c)?.slot === slot)
      const sa = common(ia.node, fb)
      const sb = common(ib.node, fa)
      const keep = new Set(lcs(sa, sb))
      for (const c of sb) if (!keep.has(c)) moved.add(c)
    }
  }
  return moved
}

function lcs(a: string[], b: string[]): string[] {
  const n = a.length
  const m = b.length
  const t: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1])
  const out: string[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push(a[i])
      i++
      j++
    } else if (t[i + 1][j] >= t[i][j + 1]) i++
    else j++
  }
  return out
}

// ---------------------------------------------------------------- carrying one item

/**
 * Returns `to` with item `key` made as it is in `from`: added, removed, its
 * fields and its place set. Other items stay as they are in `to`, except what
 * the item needs: a node's parent chain is carried with it, and the children of
 * a removed node go where `from` has them (or go with it, if `from` has them not).
 */
export function carry(key: ItemKey, from: MapDoc, to: MapDoc): MapDoc {
  const target = structuredClone(normalizeDoc(to))
  const source = normalizeDoc(from)
  if (key === MAP_ITEM) {
    const fields = mapFields(source)
    for (const k of Object.keys(mapFields(target))) delete target[k]
    Object.assign(target, fields)
    return reorderTop(target)
  }
  const section = SECTIONS.find(s => key.startsWith(s + ':'))
  if (section) {
    carryItem(section, key.slice(section.length + 1), source, target)
    return target
  }
  carryNode(key, flatten(source), target)
  return target
}

function reorderTop(doc: MapDoc): MapDoc {
  const out: MapDoc = {}
  for (const k of Object.keys(doc).sort()) out[k] = doc[k]
  return out
}

function carryItem(section: string, id: string, source: MapDoc, target: MapDoc) {
  const src = (source[section] as JsonObject[] | undefined) ?? []
  const list = ((target[section] as JsonObject[] | undefined) ?? []).filter(x => x.id !== id)
  const at = src.findIndex(x => x.id === id)
  if (at >= 0) {
    const item = src[at]
    // An item stands on nodes: carry those it names, if `target` lacks them.
    const fs = flatten(source)
    for (const ref of [item.from, item.to, item.parent])
      if (typeof ref === 'string' && fs.nodes.has(ref) && !findNode(target, ref)) carryNode(ref, fs, target)
    const prev = src
      .slice(0, at)
      .reverse()
      .find(x => list.some(y => y.id === x.id))
    list.splice(prev ? list.findIndex(y => y.id === prev.id) + 1 : 0, 0, structuredClone(item))
  }
  if (list.length) target[section] = list
  else delete target[section]
}

interface Located {
  node: MapNode
  parent: MapNode | null
}

function findNode(doc: MapDoc, id: string): Located | null {
  const walk = (node: MapNode, parent: MapNode | null): Located | null => {
    if (node.id === id) return { node, parent }
    for (const s of subNodes(node)) {
      const r = walk(s.node, node)
      if (r) return r
    }
    return null
  }
  return doc.nodeData ? walk(doc.nodeData, null) : null
}

function isWithin(doc: MapDoc, id: string, ancestor: string): boolean {
  const a = findNode(doc, ancestor)
  if (!a) return false
  const walk = (n: MapNode): boolean => n.id === id || subNodes(n).some(s => walk(s.node))
  return walk(a.node)
}

function detach(at: Located, doc: MapDoc) {
  const p = at.parent
  if (!p) {
    delete doc.nodeData
    return
  }
  const slot = subNodes(p).find(s => s.node === at.node)!.slot
  if (!isList(slot)) delete p[slot]
  else {
    const list = (p[slot] as MapNode[]).filter(c => c !== at.node)
    if (list.length) p[slot] = list
    else delete p[slot]
  }
}

/** Puts `node` into `parent` where `source` has it: its slot, and after the sibling before it. */
function attach(node: MapNode, parent: MapNode, info: NodeInfo, fs: Flat) {
  if (!isList(info.slot)) {
    parent[info.slot] = node
    return
  }
  const siblings = ((fs.nodes.get(info.parent!)!.node[info.slot] as MapNode[] | undefined) ?? []).map(c => c.id)
  const at = siblings.indexOf(node.id)
  const list = ((parent[info.slot] as MapNode[] | undefined) ??= [])
  const prev = siblings
    .slice(0, at)
    .reverse()
    .find(s => list.some(c => c.id === s))
  list.splice(prev ? list.findIndex(c => c.id === prev) + 1 : 0, 0, node)
}

function carryNode(id: string, fs: Flat, target: MapDoc) {
  const info = fs.nodes.get(id)
  const here = findNode(target, id)

  if (!info) {
    if (!here) return
    // Children that live on in `source` go to their place there; the rest go with the node.
    for (const c of subNodes(here.node)) if (fs.nodes.has(c.node.id)) carryNode(c.node.id, fs, target)
    const again = findNode(target, id)
    if (again) detach(again, target)
    return
  }

  const fields = ownFields(info.node)
  if (info.parent === null) {
    // The root: its fields; a different root in `target` gives way, keeping its children.
    const old = target.nodeData
    const children = old && old.id !== id ? old.children : here?.node.children
    if (here && here.parent) detach(here, target)
    target.nodeData = { id, ...fields, ...(children?.length ? { children } : {}) } as MapNode
    return
  }

  // The parent chain first.
  if (!findNode(target, info.parent)) carryNode(info.parent, fs, target)
  // If the new parent sits inside this node in `target`, lift the outermost
  // such ancestor (as `source` has it) out first.
  const chain: string[] = []
  for (let p: string | null = info.parent; p; p = fs.nodes.get(p)?.parent ?? null) chain.unshift(p)
  for (const p of chain) if (p !== id && isWithin(target, p, id)) carryNode(p, fs, target)

  let node: MapNode
  const now = findNode(target, id)
  if (now) {
    detach(now, target)
    node = now.node
    const kept: Record<string, unknown> = {}
    for (const k of Object.keys(node)) {
      if (SLOTS[k]) kept[k] = node[k]
      if (k !== 'id') delete node[k]
    }
    Object.assign(node, structuredClone(fields), kept)
  } else node = { id, ...structuredClone(fields) } as MapNode

  attach(node, findNode(target, info.parent)!.node, info, fs)
}

// ---------------------------------------------------------------- the picture of changes

export type Side = 'staged' | 'unstaged'

export interface ItemState {
  staged?: Change
  unstaged?: Change
  /** Text before the change shown (for a changed topic). */
  oldTopic?: string
  /** Not in the working map: shown where it was, struck through. */
  ghost?: boolean
}

export interface Picture {
  /** The working map with removed nodes put back where they were. */
  shown: MapDoc
  states: Record<ItemKey, ItemState>
  /** Items' titles for the list of changes beside the map. */
  titles: Record<ItemKey, string>
}

/**
 * Compares HEAD, index and working tree. `head`/`index` are null when the file
 * is not in them; without git at all, pass the working map for both.
 */
export function picture(head: MapDoc | null, index: MapDoc | null, working: MapDoc): Picture {
  const h = head ?? {}
  const x = index ?? {}
  const staged = diff(h, x)
  const unstaged = diff(x, working)
  const states: Record<ItemKey, ItemState> = {}
  for (const [k, c] of staged) (states[k] ??= {}).staged = c
  for (const [k, c] of unstaged) (states[k] ??= {}).unstaged = c

  const fh = flatten(normalizeDoc(h))
  const fx = flatten(normalizeDoc(x))
  const fw = flatten(normalizeDoc(working))
  for (const [k, s] of Object.entries(states)) {
    const c = s.unstaged?.fields?.includes('topic') ? 'unstaged' : s.staged?.fields?.includes('topic') ? 'staged' : null
    if (c) s.oldTopic = (c === 'unstaged' ? fx : fh).nodes.get(k)!.node.topic
  }

  // Put removed nodes back: from the index if it has them, else from HEAD.
  const shown = structuredClone(normalizeDoc(working)) as MapDoc
  const ghosts = [...fx.nodes.keys(), ...fh.nodes.keys()].filter(id => !fw.nodes.has(id))
  const placed = new Set<string>()
  const place = (id: string) => {
    if (placed.has(id) || !shown.nodeData) return
    placed.add(id)
    const src = fx.nodes.has(id) ? fx : fh
    const info = src.nodes.get(id)!
    if (info.parent === null) return
    if (!findNode(shown, info.parent)) {
      if (!ghosts.includes(info.parent)) return
      place(info.parent)
      if (!findNode(shown, info.parent)) return
    }
    const parent = findNode(shown, info.parent)!.node
    // A comment's place can be taken by another comment; then this one is only listed.
    if (!isList(info.slot) && parent[info.slot]) return
    attach({ ...structuredClone(ownFields(info.node)), id } as MapNode, parent, info, src)
    ;(states[id] ??= {}).ghost = true
  }
  for (const id of ghosts) place(id)

  // Removed arrows and summaries are not drawn (their nodes may be gone); they are listed.
  const titles: Record<ItemKey, string> = {}
  for (const k of Object.keys(states)) {
    if (k === MAP_ITEM) titles[k] = 'Map settings'
    else {
      const item = fw.items.get(k) ?? fx.items.get(k) ?? fh.items.get(k)
      const node = fw.nodes.get(k) ?? fx.nodes.get(k) ?? fh.nodes.get(k)
      titles[k] = item ? String(item.label ?? '') : (node?.node.topic ?? '')
    }
  }
  return { shown, states, titles }
}

/** Removes from a map shown with ghosts the ghosts, giving the working map. */
export function withoutGhosts(doc: MapDoc, states: Record<ItemKey, ItemState>): MapDoc {
  const strip = (n: MapNode): MapNode => {
    const out = { ...n }
    for (const slot of Object.keys(SLOTS)) delete out[slot]
    for (const s of subNodes(n)) {
      if (states[s.node.id]?.ghost) continue
      if (isList(s.slot)) ((out[s.slot] as MapNode[] | undefined) ??= []).push(strip(s.node))
      else out[s.slot] = strip(s.node)
    }
    return out
  }
  return doc.nodeData ? { ...doc, nodeData: strip(doc.nodeData) } : doc
}
