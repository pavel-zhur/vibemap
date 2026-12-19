// The map on the page: the library's editor, plus the changes drawn on the map
// (when the map lives in git) with a button for each change.

import MindElixir from '../mind-elixir-core/src/index'
import type { KeypressOptions, Theme } from '../mind-elixir-core/src/types/index'
import type { Topic } from '../mind-elixir-core/src/types/dom'
import diffRefreshPlugin from '../mind-elixir-core/src/plugin/diffRefresh'
import { type ItemKey, type ItemState, MAP_ITEM, type Picture, subNodes, withoutGhosts } from './changes'
import { type MapDoc, normalizeDoc, serialize } from './format'
import './view.css'

export type Action = { kind: 'stage' | 'unstage' | 'revert'; key: ItemKey } | { kind: 'stageAll' | 'unstageAll' }

export interface ViewOptions {
  el: HTMLElement
  /** The library's own undo (the web page); off where the host keeps the undo (VS Code). */
  undo: boolean
  /** Colors from the surrounding VS Code theme. */
  vscode: boolean
  /** Keys handled differently from the library's own map (or left to the host). */
  keys?: KeypressOptions
  /** The working map after the person changed it. */
  onEdit(doc: MapDoc): void
  /** A button of a change was pressed. Without it, changes are not shown. */
  onAction?(action: Action): void
}

const SIDE = MindElixir.SIDE

export class MapView {
  private mind: MindElixir
  private mapEl: HTMLElement
  private bar: HTMLElement | null = null
  private pic: Picture = { shown: {}, states: {}, titles: {} }
  private showChanges = true
  private lastText = ''
  private started = false
  private pending: Picture | null = null
  private pendingFresh = false
  private float: HTMLElement
  /** Grows with every picture shown, so the floating buttons are rebuilt for it. */
  private version = 0

  constructor(private opts: ViewOptions) {
    opts.el.classList.add('vm-root')
    this.mapEl = document.createElement('div')
    this.mapEl.className = 'vm-map'
    opts.el.appendChild(this.mapEl)
    this.float = document.createElement('div')
    this.float.className = 'vm-pill vm-float'
    if (opts.onAction) {
      this.bar = document.createElement('div')
      this.bar.className = 'vm-bar'
      opts.el.appendChild(this.bar)
      opts.el.appendChild(this.float)
    }

    const isGhost = (id: string) => !!this.pic.states[id]?.ghost && this.showChanges
    const touchesGhost = (args: unknown[]) => {
      const tpcs: Topic[] = []
      for (const a of args) {
        if (Array.isArray(a)) tpcs.push(...a.filter(x => x?.nodeObj))
        else if ((a as Topic)?.nodeObj) tpcs.push(a as Topic)
      }
      if (!tpcs.length) tpcs.push(...this.mind.currentNodes)
      return tpcs.some(t => isGhost(t.nodeObj.id))
    }
    const before: Record<string, (...args: unknown[]) => boolean> = {}
    for (const op of [
      'reshapeNode', 'insertSibling', 'insertParent', 'addChild', 'copyNodes', 'moveUpNode', 'moveDownNode',
      'removeNodes', 'moveNodesIn', 'moveNodesBefore', 'moveNodesAfter', 'beginEdit', 'setNodeTopic',
    ])
      before[op] = (...args) => !touchesGhost(args) // a removed node, shown where it was, is not edited

    this.mind = new MindElixir({
      el: this.mapEl,
      direction: SIDE,
      allowUndo: opts.undo,
      keypress: opts.keys ?? true,
      theme: this.theme(),
      before,
    })
    this.mind.install(diffRefreshPlugin)
    if (opts.onAction) this.watchHover()
    this.mind.bus.addListener('operation', op => {
      if (op.name === 'beginEdit') return
      this.edited()
    })
    this.mind.bus.addListener('changeDirection', () => this.edited())
    this.mind.bus.addListener('linkDiv', () => this.markInside())

    // When the editor's box changes size, keep the map where it was relative to the middle.
    let size: { w: number; h: number } | null = null
    new ResizeObserver(() => {
      const r = this.mapEl.getBoundingClientRect()
      if (size && this.started && r.width && r.height) this.mind.move((r.width - size.w) / 2, (r.height - size.h) / 2)
      if (r.width && r.height) size = { w: r.width, h: r.height }
      this.placeFloat()
    }).observe(this.mapEl)

    new MutationObserver(() => this.mind.changeTheme(this.theme(), true)).observe(document.body, {
      attributes: true,
      attributeFilter: ['class'],
    })
  }

  private dark() {
    return this.opts.vscode
      ? document.body.classList.contains('vscode-dark') || document.body.classList.contains('vscode-high-contrast')
      : matchMedia('(prefers-color-scheme: dark)').matches
  }

  private theme(): Theme {
    const dark = this.dark()
    const base = dark ? MindElixir.DARK_THEME : MindElixir.THEME
    const theme: Theme = { ...base, palette: [dark ? '#8b98a8' : '#7a8794'], cssVar: { ...base.cssVar } }
    if (this.opts.vscode)
      Object.assign(theme.cssVar!, {
        '--bgcolor': 'var(--vscode-editor-background)',
        '--color': 'var(--vscode-editor-foreground)',
        '--main-color': 'var(--vscode-editor-foreground)',
        '--main-bgcolor': 'var(--vscode-editorWidget-background)',
        '--main-bgcolor-transparent': 'var(--vscode-editorWidget-background)',
        '--root-color': 'var(--vscode-button-foreground)',
        '--root-bgcolor': 'var(--vscode-button-background)',
        '--selected': 'var(--vscode-focusBorder)',
        '--panel-color': 'var(--vscode-foreground)',
        '--panel-bgcolor': 'var(--vscode-editorWidget-background)',
        '--panel-border-color': 'var(--vscode-widget-border, var(--vscode-editorWidget-border))',
      })
    return theme
  }

  /** Adds a child to the selected node: an ordinary one, or one of the second kind. */
  addChild(free: boolean) {
    if (free) this.mind.addFreeChild()
    else this.mind.addChild()
  }

  /** While the text cannot be read, the map stands still: it shows the last good version, dimmed. */
  setLocked(locked: boolean) {
    this.mind.editable = !locked
    this.opts.el.classList.toggle('vm-locked', locked)
  }

  /** The working map as the person sees it now, without removed nodes put back. */
  private working(): MapDoc {
    const data = this.mind.getData() as unknown as MapDoc
    return normalizeDoc(this.showChanges ? withoutGhosts(data, this.pic.states) : data)
  }

  private edited() {
    const doc = this.working()
    const text = serialize(doc)
    if (text !== this.lastText) {
      this.lastText = text
      this.opts.onEdit(doc)
    }
    this.decorate()
  }

  /**
   * Shows a map; with changes, if there is a picture of them. `fresh`: another
   * document than before, so the whole of it is fitted into view.
   */
  show(pic: Picture, fresh = false) {
    // Do not pull the text box from under the person typing; show when they finish.
    if (this.mapEl.querySelector('#input-box')) {
      if (!this.pending) requestAnimationFrame(() => this.whenEditDone())
      this.pending = pic
      this.pendingFresh ||= fresh
      return
    }
    this.pic = pic
    this.version++
    const data = (this.showChanges ? pic.shown : withoutGhosts(pic.shown, pic.states)) as any
    if (!data.nodeData) data.nodeData = { id: 'root', topic: '' }
    const direction = data.direction ?? SIDE
    if (!this.started) {
      this.mind.init({ ...data, direction })
      this.started = true
      this.decorate()
      this.fit()
    } else {
      if (this.mind.direction !== direction) {
        this.mind.direction = direction
        this.mind.refresh(data)
      } else this.mind.diffRefresh(data)
      this.decorate()
      if (fresh) this.fit()
    }
    this.lastText = serialize(withoutGhosts(normalizeDoc(data), pic.states))
    this.renderBar()
  }

  /** Shows the whole map, centered, no larger than its natural size. */
  private fit() {
    const box = () => {
      const rs = [...this.mapEl.querySelectorAll('.me-tpc')].map(t => t.getBoundingClientRect())
      const l = Math.min(...rs.map(r => r.left))
      const t = Math.min(...rs.map(r => r.top))
      const r = Math.max(...rs.map(r => r.right))
      const b = Math.max(...rs.map(r => r.bottom))
      return { l, t, w: r - l, h: b - t }
    }
    const c = this.mind.container.getBoundingClientRect()
    const m = box()
    const s = Math.min(1, (c.width * 0.9) / m.w, (c.height * 0.85) / m.h) * this.mind.scaleVal
    this.mind.scale(Math.max(s, this.mind.scaleMin))
    const n = box()
    this.mind.move(c.left + c.width / 2 - (n.l + n.w / 2), c.top + c.height / 2 - (n.t + n.h / 2))
  }

  private whenEditDone() {
    if (this.mapEl.querySelector('#input-box')) {
      requestAnimationFrame(() => this.whenEditDone())
      return
    }
    const p = this.pending!
    const fresh = this.pendingFresh
    this.pending = null
    this.pendingFresh = false
    this.show(p, fresh)
  }

  // ------------------------------------------------------------ on the map

  private decorate() {
    const states = this.showChanges && this.opts.onAction ? this.pic.states : {}
    let resized = false
    for (const tpc of this.mapEl.querySelectorAll<Topic>('.me-tpc')) {
      const had = tpc.querySelector('.vm-old')
      tpc.classList.forEach(c => c.startsWith('vm-') && tpc.classList.remove(c))
      tpc.querySelectorAll('.vm-old').forEach(e => e.remove())
      const st = states[tpc.nodeObj.id]
      if (!st) {
        if (had) resized = true
        continue
      }
      const side = st.unstaged ? 'unstaged' : 'staged'
      const change = st[side]!
      const kind = st.ghost ? 'removed' : change.kind
      tpc.classList.add('vm-ch', `vm-${kind}`, `vm-${side}`)
      if (change.moved) tpc.classList.add('vm-moved')
      if (st.oldTopic !== undefined && !st.ghost) {
        const old = document.createElement('span')
        old.className = 'vm-old'
        old.textContent = st.oldTopic
        tpc.insertBefore(old, tpc.text)
        resized = true
      } else if (had) resized = true
    }
    if (resized) this.mind.linkDiv()
    else this.markInside()
    this.placeFloat()
  }

  // The buttons of the node under the mouse, or else of the selected node: one
  // pill over the map, not scaled with it, so it stays readable at any zoom.
  private hovered: Topic | null = null
  private hideTimer = 0

  private watchHover() {
    this.mapEl.addEventListener('mouseover', e => {
      const t = (e.target as HTMLElement).closest<Topic>('.me-tpc.vm-ch')
      if (!t) return
      clearTimeout(this.hideTimer)
      this.hovered = t
      this.placeFloat()
    })
    const leave = () => {
      clearTimeout(this.hideTimer)
      this.hideTimer = window.setTimeout(() => {
        this.hovered = null
        this.placeFloat()
      }, 350)
    }
    this.mapEl.addEventListener('mouseout', e => {
      if ((e.target as HTMLElement).closest('.me-tpc.vm-ch')) leave()
    })
    this.float.addEventListener('mouseenter', () => clearTimeout(this.hideTimer))
    this.float.addEventListener('mouseleave', leave)
    this.mind.bus.addListener('selectNodes', () => this.placeFloat())
    this.mind.bus.addListener('unselectNodes', () => this.placeFloat())
    this.mind.bus.addListener('scale', () => this.placeFloat())
    this.mind.bus.addListener('move', () => this.placeFloat())
    this.mapEl.addEventListener('wheel', () => requestAnimationFrame(() => this.placeFloat()), { passive: true })
    this.mapEl.addEventListener('pointermove', e => e.buttons && this.placeFloat())
  }

  private placeFloat() {
    const float = this.float
    const sel = this.mind.currentNodes?.length === 1 ? this.mind.currentNodes[0] : null
    const t = [this.hovered, sel].find(x => x?.isConnected && x.classList.contains('vm-ch')) ?? null
    const st = t && this.pic.states[t.nodeObj.id]
    if (!t || !st || !this.showChanges) {
      float.style.display = 'none'
      float.dataset.key = ''
      return
    }
    if (float.dataset.key !== t.nodeObj.id || float.dataset.v !== String(this.version)) {
      float.replaceChildren(...this.pill(t.nodeObj.id, st).childNodes)
      float.dataset.key = t.nodeObj.id
      float.dataset.v = String(this.version)
    }
    float.style.display = 'inline-flex'
    const r = t.getBoundingClientRect()
    const box = this.opts.el.getBoundingClientRect()
    const w = float.offsetWidth
    const h = float.offsetHeight
    float.style.left = `${Math.max(4, Math.min(box.width - w - 4, r.right - box.left - w))}px`
    float.style.top = `${Math.max(4, r.top - box.top - h - 4)}px`
  }

  /** A folded node with changes inside gets a dot. */
  private markInside() {
    this.mapEl.querySelectorAll('.vm-inside').forEach(e => e.classList.remove('vm-inside'))
    if (!this.showChanges || !this.opts.onAction) return
    for (const id of Object.keys(this.pic.states)) {
      if (id === MAP_ITEM || id.includes(':') || this.tpc(id)) continue
      const holder = this.visibleAncestor(id)
      holder?.classList.add('vm-inside')
    }
  }

  private visibleAncestor(id: string): Topic | null {
    const path: string[] = []
    const walk = (n: any): boolean => {
      if (n.id === id) return true
      for (const { node: c } of subNodes(n)) {
        path.push(c.id)
        if (walk(c)) return true
        path.pop()
      }
      return false
    }
    const root = this.mind.nodeData
    if (!walk(root)) return null
    path.unshift(root.id)
    for (let i = path.length - 2; i >= 0; i--) {
      const t = this.tpc(path[i])
      if (t) return t
    }
    return null
  }

  private tpc(id: string): Topic | null {
    return this.mapEl.querySelector<Topic>(`[data-nodeid="me${CSS.escape(id)}"]`)
  }

  private pill(key: ItemKey, st: ItemState): HTMLElement {
    const pill = document.createElement('div')
    pill.className = 'vm-pill'
    const label = document.createElement('span')
    label.className = 'vm-label'
    label.textContent = describe(st)
    pill.appendChild(label)
    if (st.unstaged) {
      pill.appendChild(this.button('+', 'Stage this change', { kind: 'stage', key }))
      pill.appendChild(this.button('↺', 'Revert this change (back to the staged or committed state)', { kind: 'revert', key }))
    }
    if (st.staged) pill.appendChild(this.button('−', 'Unstage this change', { kind: 'unstage', key }))
    return pill
  }

  private button(text: string, title: string, action: Action) {
    const b = document.createElement('button')
    b.textContent = text
    b.title = title
    b.className = `vm-btn vm-${action.kind}`
    b.onclick = () => this.opts.onAction!(action)
    return b
  }

  // ------------------------------------------------------------ beside the map

  private renderBar() {
    const bar = this.bar
    if (!bar) return
    bar.innerHTML = ''
    const entries = Object.entries(this.pic.states)
    const unstaged = entries.filter(([, s]) => s.unstaged).length
    const staged = entries.filter(([, s]) => s.staged).length

    const row = document.createElement('div')
    row.className = 'vm-row'
    bar.appendChild(row)
    if (!entries.length) {
      row.appendChild(text('vm-clean', 'No changes'))
      return
    }
    if (unstaged) row.appendChild(text('vm-count vm-unstaged-count', `${unstaged} not staged`))
    if (staged) row.appendChild(text('vm-count vm-staged-count', `${staged} staged`))

    const nav = (step: number) => () => this.goTo(step)
    row.appendChild(this.barButton('‹', 'Previous change', nav(-1)))
    row.appendChild(this.barButton('›', 'Next change', nav(1)))
    if (unstaged) row.appendChild(this.barButton('Stage all', 'Stage every change', () => this.opts.onAction!({ kind: 'stageAll' })))
    if (staged) row.appendChild(this.barButton('Unstage all', 'Unstage every change', () => this.opts.onAction!({ kind: 'unstageAll' })))
    const toggle = this.barButton(this.showChanges ? 'Hide changes' : 'Show changes', 'Show the changes on the map, or the map alone', () => {
      this.showChanges = !this.showChanges
      this.show(this.pic)
    })
    row.appendChild(toggle)

    if (this.showChanges) {
      const legend = document.createElement('div')
      legend.className = 'vm-legend'
      legend.innerHTML =
        '<span class="vm-key vm-added vm-unstaged">added</span><span class="vm-key vm-changed vm-unstaged"><span class="vm-old">old</span> new</span><span class="vm-key vm-removed vm-unstaged">removed</span><span class="vm-sep">dashed: not staged · solid: staged</span>'
      bar.appendChild(legend)
    }

    // What is not a node: arrows, summaries, the map's own fields.
    for (const [key, st] of entries) {
      if (key !== MAP_ITEM && !key.includes(':')) continue
      const item = document.createElement('div')
      item.className = 'vm-item'
      const kind = key === MAP_ITEM ? 'Map' : key.startsWith('arrows:') ? 'Arrow' : 'Summary'
      const name = this.pic.titles[key]
      item.appendChild(text('vm-item-name', key === MAP_ITEM ? 'Map settings' : `${kind}${name ? ` “${name}”` : ''}`))
      const pill = this.pill(key, st)
      pill.classList.add('vm-inline')
      item.appendChild(pill)
      bar.appendChild(item)
    }
  }

  private barButton(label: string, title: string, onClick: () => void) {
    const b = document.createElement('button')
    b.className = 'vm-bar-btn'
    b.textContent = label
    b.title = title
    b.onclick = onClick
    return b
  }

  private cursor = -1
  private goTo(step: number) {
    const ids = [...this.mapEl.querySelectorAll<Topic>('.me-tpc.vm-ch, .me-tpc.vm-inside')].map(t => t.nodeObj.id)
    if (!ids.length) return
    const current = this.mind.currentNode?.nodeObj.id
    const at = current ? ids.indexOf(current) : -1
    this.cursor = at >= 0 ? (at + step + ids.length) % ids.length : step > 0 ? 0 : ids.length - 1
    const t = this.tpc(ids[this.cursor])
    if (t) this.mind.selectNode(t)
  }
}

function text(cls: string, s: string) {
  const e = document.createElement('span')
  e.className = cls
  e.textContent = s
  return e
}

function describe(st: ItemState): string {
  const c = st.unstaged ?? st.staged!
  const kind = st.ghost ? 'removed' : c.kind
  let s = kind === 'changed' ? (c.fields?.length ? `edited: ${c.fields.map(f => (f === 'topic' ? 'text' : f)).join(', ')}` : '') : kind
  if (c.moved) s = s ? `${s}, moved` : 'moved'
  s += st.unstaged ? (st.staged ? ' · partly staged' : ' · not staged') : ' · staged'
  return s
}
