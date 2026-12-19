// The vibemap text format (.vmap): see FORMAT.md beside this file.
//
// One node per line, nested by indentation, each node carrying its id; a node's
// own fields follow it one per line; the order of everything is the map's own.
// So one change on the map is one small change in one place of the file.

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json }
export type JsonObject = { [k: string]: Json }

/** A node as the library keeps it, without `parent`. */
export interface MapNode {
  id: string
  topic: string
  children?: MapNode[]
  [field: string]: Json | MapNode | MapNode[] | undefined
}

/** A map: the root, the map's own fields, and sections of items (arrows, summaries). */
export interface MapDoc {
  nodeData?: MapNode
  [field: string]: Json | MapNode | undefined
}

export const VERSION = 1

const DIRECTIONS = ['left', 'right', 'side', 'down', 'up'] as const
/** The layout of a map that names none: branches on both sides. */
const SIDE = 2

/** Top-level fields that are lists of items with ids, written as sections. */
export const SECTIONS = ['arrows', 'summaries'] as const
/** The field an item's line shows, per section. */
const ITEM_TITLE = 'label'

/**
 * Node fields that hold nodes, written as nested nodes under the field's name:
 * `one` holds a node (a comment), `list` holds nodes in order (children of the second kind).
 */
export const NODE_FIELDS: Record<string, 'one' | 'list'> = { comment: 'one', freeChildren: 'list' }

/** Fields the library keeps that a map file does not: how it is shown, not what it is. */
const NOT_STORED = new Set(['theme'])

/** Node fields in the order they are written; any other field follows, by name. */
const NODE_ORDER = [
  'direction',
  'grow',
  'tree',
  'expanded',
  'branchColor',
  'style',
  'tags',
  'icons',
  'hyperLink',
  'image',
  'note',
  'dangerouslySetInnerHTML',
  'metadata',
]

export class FormatError extends Error {
  constructor(
    message: string,
    public line: number,
  ) {
    super(`line ${line}: ${message}`)
  }
}

// ---------------------------------------------------------------- writing

/** Puts a map into the canonical text. Equal maps give equal text. */
export function serialize(doc: MapDoc): string {
  const out: string[] = [`vibemap: ${VERSION}`]
  const top = normalizeDoc(doc)
  for (const key of topKeys(top)) {
    if (key === 'nodeData' || isSection(key)) continue
    const v = top[key] as Json
    if (key === 'direction') out.push(`direction: ${DIRECTIONS[v as number] ?? JSON.stringify(v)}`)
    else writeField(out, '', key, v)
  }
  if (top.nodeData) writeNode(out, '', top.nodeData)
  for (const key of SECTIONS) {
    const items = top[key] as JsonObject[] | undefined
    if (!items?.length) continue
    out.push(`${key}:`)
    for (const item of items) writeItem(out, '  ', item)
  }
  return out.join('\n') + '\n'
}

function topKeys(doc: MapDoc) {
  const first = ['direction', 'compact']
  return [...first.filter(k => k in doc), ...Object.keys(doc).filter(k => !first.includes(k)).sort()]
}

function writeNode(out: string[], indent: string, node: MapNode) {
  out.push(`${indent}- ${head(node.topic, node.id)}`)
  const inner = indent + '  '
  for (const key of nodeKeys(node)) writeField(out, inner, key, node[key] as Json | MapNode | MapNode[])
  for (const child of node.children ?? []) writeNode(out, inner, child)
}

function writeItem(out: string[], indent: string, item: JsonObject) {
  out.push(`${indent}- ${head(String(item[ITEM_TITLE] ?? ''), String(item.id))}`)
  const keys = Object.keys(item).filter(k => k !== 'id' && k !== ITEM_TITLE)
  for (const key of keys) writeField(out, indent + '  ', key, item[key])
}

export function nodeKeys(node: MapNode) {
  const keys = Object.keys(node).filter(k => k !== 'id' && k !== 'topic' && k !== 'children' && k !== 'parent')
  const known = NODE_ORDER.filter(k => keys.includes(k))
  const rest = keys.filter(k => !NODE_ORDER.includes(k)).sort()
  // Fields holding nodes come last, right before the children.
  const ordered = [...known, ...rest]
  return [...ordered.filter(k => !NODE_FIELDS[k]), ...Object.keys(NODE_FIELDS).filter(k => keys.includes(k))]
}

function writeField(out: string[], indent: string, key: string, v: Json | MapNode | MapNode[]) {
  if (NODE_FIELDS[key]) {
    out.push(`${indent}${key}:`)
    for (const n of Array.isArray(v) ? (v as MapNode[]) : [v as MapNode]) writeNode(out, indent + '  ', n)
    return
  }
  if (typeof v === 'string' && v.includes('\n') && !v.includes('\r') && !v.endsWith('\n')) {
    out.push(`${indent}${key}: |`)
    for (const line of v.split('\n')) out.push(line ? `${indent}  ${line}` : '')
    return
  }
  out.push(`${indent}${key}: ${scalar(v as Json)}`)
}

const PLAIN = /^[^\s"{[|\-0-9.+][^\n\r]*$/
const RESERVED = new Set(['true', 'false', 'null'])

function scalar(v: Json): string {
  if (typeof v === 'string') return PLAIN.test(v) && !/\s$/.test(v) && !RESERVED.has(v) ? v : JSON.stringify(v)
  return JSON.stringify(v)
}

/** A node's or an item's line after "- ": its text, then its id (with no text, the id alone). */
function head(text: string, id: string): string {
  if (!text) return `^${id}`
  return `${/^\s|\s$|^"|^\^|[\n\r]/.test(text) ? JSON.stringify(text) : text} ^${id}`
}

/** Drops what the library adds that says nothing: defaults, empty lists, viewer state. */
export function normalizeDoc(doc: MapDoc): MapDoc {
  // The layout is always written, so a map that had none does not change on its first edit.
  const out: MapDoc = { direction: SIDE }
  for (const [k, v] of Object.entries(doc)) {
    if (v === undefined || NOT_STORED.has(k)) continue
    if (k === 'nodeData') out.nodeData = normalizeNode(v as MapNode)
    else if (k === 'compact' && v === false) continue
    else if (k === 'meta' && isEmptyObject(v)) continue
    else if (isSection(k) && Array.isArray(v) && v.length === 0) continue
    else out[k] = v as Json
  }
  return out
}

export function normalizeNode(node: MapNode): MapNode {
  const out: MapNode = { id: node.id, topic: node.topic }
  for (const [k, v] of Object.entries(node)) {
    if (k === 'id' || k === 'topic' || k === 'parent' || v === undefined) continue
    if (k === 'children') {
      if ((v as MapNode[]).length) out.children = (v as MapNode[]).map(normalizeNode)
      continue
    }
    if (NODE_FIELDS[k] === 'one') {
      out[k] = normalizeNode(v as MapNode)
      continue
    }
    if (NODE_FIELDS[k] === 'list') {
      if ((v as MapNode[]).length) out[k] = (v as MapNode[]).map(normalizeNode)
      continue
    }
    if (k === 'expanded' && v === true) continue
    if ((k === 'style' || k === 'metadata') && isEmptyObject(v)) continue
    if ((k === 'tags' || k === 'icons') && Array.isArray(v) && v.length === 0) continue
    if ((k === 'note' || k === 'hyperLink') && v === '') continue
    out[k] = v as Json
  }
  return out
}

function isEmptyObject(v: unknown) {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length === 0
}

function isSection(key: string) {
  return (SECTIONS as readonly string[]).includes(key)
}

// ---------------------------------------------------------------- reading

interface Line {
  no: number
  indent: number
  text: string
}

/** Reads the text of a map. Ids missing in hand-written lines are made up. */
export function parse(source: string, newId: () => string = randomId): MapDoc {
  const raw = source.replace(/^\uFEFF/, '').split(/\r?\n/)
  const lines: Line[] = raw.map((s, i) => ({ no: i + 1, indent: s.length - s.trimStart().length, text: s.trim() }))
  let i = 0
  const doc: MapDoc = {}

  const skipBlank = () => {
    while (i < lines.length && lines[i].text === '') i++
  }

  skipBlank()
  if (i >= lines.length) return doc
  const head = /^vibemap:\s*(\d+)$/.exec(lines[i].text)
  if (!head || lines[i].indent) throw new FormatError('a map file starts with "vibemap: 1"', lines[i].no)
  if (Number(head[1]) > VERSION) throw new FormatError(`this is vibemap ${head[1]}; this editor knows ${VERSION}`, lines[i].no)
  i++

  // A field's value: a scalar on its line, or a `|` block of deeper lines.
  const readValue = (line: Line, rest: string): Json => {
    if (rest === '|') {
      const body: string[] = []
      i++
      while (i < lines.length && (lines[i].text === '' || lines[i].indent > line.indent)) {
        body.push(raw[lines[i].no - 1].slice(line.indent + 2))
        i++
      }
      while (body.length && body[body.length - 1] === '') body.pop()
      return body.join('\n')
    }
    i++
    return readScalar(rest, line.no)
  }

  const readHeadLine = (line: Line): { title: string; id: string } => {
    const body = line.text.slice(2)
    let titleText: string
    let rest: string
    if (body.startsWith('"')) {
      const end = jsonStringEnd(body)
      if (end < 0) throw new FormatError('unclosed quote', line.no)
      titleText = JSON.parse(body.slice(0, end))
      rest = body.slice(end).trim()
    } else if (/^\^\S+$/.test(body)) {
      titleText = ''
      rest = body
    } else {
      const m = /^(.*?)(?:\s+\^(\S+))?$/.exec(body)!
      titleText = m[1]
      rest = m[2] ? '^' + m[2] : ''
    }
    if (rest && !/^\^\S+$/.test(rest)) throw new FormatError(`unexpected "${rest}" after the text`, line.no)
    return { title: titleText, id: rest ? rest.slice(1) : newId() }
  }

  // The fields (and, for nodes, children) under a `- ` line at `indent`.
  const readBody = (indent: number, target: Record<string, unknown>, isNode: boolean) => {
    const inner = indent + 2
    for (;;) {
      skipBlank()
      if (i >= lines.length || lines[i].indent <= indent) return
      const line = lines[i]
      if (line.indent !== inner) throw new FormatError(`expected indentation of ${inner} spaces`, line.no)
      if (line.text.startsWith('- ')) {
        if (!isNode) throw new FormatError('an item has no children', line.no)
        const child = readNode(inner)
        ;((target as MapNode).children ??= []).push(child)
        continue
      }
      if ((target as MapNode).children?.length) throw new FormatError('fields go before children', line.no)
      const m = /^([A-Za-z_$][\w$-]*):(?:\s+(.*))?$/.exec(line.text)
      if (!m) throw new FormatError('expected "field: value" or "- child"', line.no)
      if (m[1] in target) throw new FormatError(`"${m[1]}" given twice`, line.no)
      const holds = isNode ? NODE_FIELDS[m[1]] : undefined
      if (holds) {
        // A field holding nodes: they follow, one level deeper.
        if (m[2]) throw new FormatError(`"${m[1]}:" is followed by its nodes on the next lines`, line.no)
        i++
        const nodes: MapNode[] = []
        for (;;) {
          skipBlank()
          if (i >= lines.length || lines[i].indent <= inner) break
          if (lines[i].indent !== inner + 2 || !lines[i].text.startsWith('- ')) throw new FormatError('expected "- node"', lines[i].no)
          nodes.push(readNode(inner + 2))
        }
        if (!nodes.length) throw new FormatError(`"${m[1]}:" has no nodes under it`, line.no)
        if (holds === 'one' && nodes.length > 1) throw new FormatError(`"${m[1]}" holds one node`, line.no)
        target[m[1]] = holds === 'one' ? nodes[0] : nodes
        continue
      }
      target[m[1]] = readValue(line, m[2] ?? '')
    }
  }

  const readNode = (indent: number): MapNode => {
    const line = lines[i]
    const { title: topic, id } = readHeadLine(line)
    i++
    const node: MapNode = { id, topic }
    readBody(indent, node, true)
    return node
  }

  for (;;) {
    skipBlank()
    if (i >= lines.length) break
    const line = lines[i]
    if (line.indent) throw new FormatError('unexpected indentation', line.no)
    if (line.text.startsWith('- ')) {
      if (doc.nodeData) throw new FormatError('a map has one root', line.no)
      doc.nodeData = readNode(0)
      continue
    }
    const m = /^([A-Za-z_$][\w$-]*):(?:\s+(.*))?$/.exec(line.text)
    if (!m) throw new FormatError('expected "field: value", "- root" or a section', line.no)
    const [, key, rest = ''] = m
    if (key in doc) throw new FormatError(`"${key}" given twice`, line.no)
    if (isSection(key)) {
      if (rest) throw new FormatError(`"${key}:" is followed by its items on the next lines`, line.no)
      i++
      const items: JsonObject[] = []
      for (;;) {
        skipBlank()
        if (i >= lines.length || lines[i].indent === 0) break
        const itemLine = lines[i]
        if (itemLine.indent !== 2 || !itemLine.text.startsWith('- ')) throw new FormatError('expected "  - item"', itemLine.no)
        const { title: label, id } = readHeadLine(itemLine)
        i++
        const item: JsonObject = { id, [ITEM_TITLE]: label }
        readBody(2, item, false)
        items.push(item)
      }
      doc[key] = items
      continue
    }
    if (key === 'direction') {
      const d = DIRECTIONS.indexOf(rest as (typeof DIRECTIONS)[number])
      doc.direction = d >= 0 ? d : readScalar(rest, line.no)
      i++
      continue
    }
    doc[key] = readValue(line, rest)
  }
  return doc
}

function readScalar(text: string, no: number): Json {
  if (text === '') throw new FormatError('a value is missing', no)
  if (/^["{[\-0-9]|^(true|false|null)$/.test(text)) {
    try {
      return JSON.parse(text)
    } catch {
      if (/^["{[]/.test(text)) throw new FormatError(`cannot read the value ${text}`, no)
    }
  }
  return text
}

function jsonStringEnd(s: string): number {
  for (let k = 1; k < s.length; k++) {
    if (s[k] === '\\') k++
    else if (s[k] === '"') return k + 1
  }
  return -1
}

export function randomId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 8)
}
