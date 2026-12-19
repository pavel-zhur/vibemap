import type MindElixir from '../index'
import type { Topic } from '../types/dom'
import { encodeHTML, isTopic } from '../utils/index'
import './contextMenu.css'
import type { ArrowOptions } from '../arrow'
import type { LangPack } from '../i18n'
import { en } from '../i18n'
import { DOWN, LEFT, RIGHT, SIDE, UP } from '../const'
import type { Grow } from '../types/index'
import { isComment, opposite, placeOf } from '../utils/grow'

export type ContextMenuOption = {
  focus?: boolean
  link?: boolean
  extend?: {
    name: string
    key?: string
    onclick: (e: MouseEvent) => void
  }[]
  locale?: LangPack
}

export default function (mind: MindElixir, option: true | ContextMenuOption) {
  const defaultOption = {
    focus: true,
    link: true,
    locale: en,
  }
  option = option === true ? defaultOption : Object.assign(defaultOption, option)
  const createTips = (words: string) => {
    const div = document.createElement('div')
    div.innerText = words
    div.className = 'tips'
    return div
  }
  const createLi = (id: string, name: string, keyname: string) => {
    const li = document.createElement('li')
    li.id = id
    li.innerHTML = `<span>${encodeHTML(name)}</span><span ${keyname ? 'class="key"' : ''}>${encodeHTML(keyname)}</span>`
    return li
  }
  const lang = { ...en, ...option.locale! } as Required<LangPack>
  const add_child = createLi('cm-add_child', lang.addChild, 'Insert')
  const add_free_child = createLi('cm-add_free_child', lang.addFreeChild, 'Shift + Insert')
  const add_comment = createLi('cm-add_comment', lang.addComment, '')
  const outline = createLi('cm-outline', lang.outline, '')

  // where the children grow: one button per direction
  const growLi = document.createElement('li')
  growLi.id = 'cm-grow'
  growLi.className = 'grow'
  growLi.innerHTML = `<span>${encodeHTML(lang.childrenGrow)}</span>`
  const growButtons = document.createElement('span')
  growButtons.className = 'grow-buttons'
  growLi.appendChild(growButtons)
  type GrowChoice = Grow | 'both'
  const growChoices: [GrowChoice, string, string][] = [
    ['up', '↑', lang.growUp],
    ['down', '↓', lang.growDown],
    ['left', '←', lang.growLeft],
    ['right', '→', lang.growRight],
    ['both', '↔', lang.growBoth],
  ]
  const growButton = new Map<GrowChoice, HTMLButtonElement>()
  for (const [choice, arrow, title] of growChoices) {
    const b = document.createElement('button')
    b.textContent = arrow
    b.title = title
    b.dataset.grow = choice
    growButtons.appendChild(b)
    growButton.set(choice, b)
  }
  const mapDirection: Record<GrowChoice, number> = { left: LEFT, right: RIGHT, both: SIDE, down: DOWN, up: UP }

  // down and up: side by side in a row, or one under another as an indented tree
  const arrangeLi = document.createElement('li')
  arrangeLi.id = 'cm-arrange'
  arrangeLi.className = 'grow'
  arrangeLi.innerHTML = `<span>${encodeHTML(lang.childrenArrange)}</span>`
  const arrangeButtons = document.createElement('span')
  arrangeButtons.className = 'grow-buttons'
  arrangeLi.appendChild(arrangeButtons)
  const arrangeButton = new Map<boolean, HTMLButtonElement>()
  for (const [tree, mark, title] of [
    [false, '┬', lang.arrangeRow],
    [true, '├', lang.arrangeTree],
  ] as const) {
    const b = document.createElement('button')
    b.textContent = mark
    b.title = title
    arrangeButtons.appendChild(b)
    arrangeButton.set(tree, b)
  }
  const add_parent = createLi('cm-add_parent', lang.addParent, 'Ctrl + Enter')
  const add_sibling = createLi('cm-add_sibling', lang.addSibling, 'Enter')
  const remove_child = createLi('cm-remove_child', lang.removeNode, 'Delete')
  const focus = createLi('cm-fucus', lang.focus, '')
  const unfocus = createLi('cm-unfucus', lang.cancelFocus, '')
  const up = createLi('cm-up', lang.moveUp, 'PgUp')
  const down = createLi('cm-down', lang.moveDown, 'Pgdn')
  const link = createLi('cm-link', lang.link, '')
  const linkBidirectional = createLi('cm-link-bidirectional', lang.linkBidirectional, '')
  const summary = createLi('cm-summary', lang.summary, '')

  const menuUl = document.createElement('ul')
  menuUl.className = 'menu-list'
  menuUl.appendChild(add_child)
  menuUl.appendChild(add_free_child)
  menuUl.appendChild(add_parent)
  menuUl.appendChild(add_sibling)
  menuUl.appendChild(add_comment)
  menuUl.appendChild(remove_child)
  menuUl.appendChild(growLi)
  menuUl.appendChild(arrangeLi)
  if (option.focus) {
    menuUl.appendChild(focus)
    menuUl.appendChild(unfocus)
  }
  menuUl.appendChild(up)
  menuUl.appendChild(down)
  menuUl.appendChild(summary)
  menuUl.appendChild(outline)
  if (option.link) {
    menuUl.appendChild(link)
    menuUl.appendChild(linkBidirectional)
  }
  if (option && option.extend) {
    for (let i = 0; i < option.extend.length; i++) {
      const item = option.extend[i]
      const dom = createLi(item.name, item.name, item.key || '')
      menuUl.appendChild(dom)
      dom.onclick = e => {
        item.onclick(e)
      }
    }
  }
  const menuContainer = document.createElement('div')
  menuContainer.className = 'context-menu'
  menuContainer.appendChild(menuUl)
  menuContainer.hidden = true

  mind.container.append(menuContainer)
  let isRoot = true
  // Helper function to actually render and position context menu.
  const showMenu = (e: MouseEvent) => {
    const target = e.target as HTMLElement
    if (isTopic(target)) {
      if (target.parentElement!.classList.contains('me-root')) {
        isRoot = true
      } else {
        isRoot = false
      }
      if (isRoot) {
        focus.className = 'disabled'
        up.className = 'disabled'
        down.className = 'disabled'
        add_parent.className = 'disabled'
        add_sibling.className = 'disabled'
        remove_child.className = 'disabled'
      } else {
        focus.className = ''
        up.className = ''
        down.className = ''
        add_parent.className = ''
        add_sibling.className = ''
        remove_child.className = ''
      }
      const node = (target as Topic).nodeObj
      const comment = !isRoot && isComment(node)
      // a comment has no siblings, no parent to insert, no place to move to and no range to summarize
      if (comment) for (const li of [add_parent, add_sibling, up, down]) li.className = 'disabled'
      for (const li of [summary, outline]) li.className = comment ? 'disabled' : ''
      add_comment.className = node.comment || comment ? 'disabled' : ''
      // the root's children follow the map's direction; any other node chooses, but not back toward its parent
      const place = isRoot ? null : placeOf(target as Topic)
      for (const [choice, b] of growButton) {
        if (isRoot) {
          b.hidden = false
          b.disabled = false
          b.classList.toggle('on', mapDirection[choice] === mind.direction)
        } else {
          b.hidden = choice === 'both'
          b.disabled = !place || choice === opposite[place.sit]
          b.classList.toggle('on', !!place && choice === place.grow)
        }
      }
      // the row / tree choice is there when the children grow down or up
      const vertical = isRoot ? mind.direction === DOWN || mind.direction === UP : place?.grow === 'down' || place?.grow === 'up'
      const isTree = isRoot ? !!mind.nodeData.tree : !!place?.tree
      arrangeLi.className = vertical ? 'grow' : 'grow disabled'
      for (const [tree, b] of arrangeButton) b.classList.toggle('on', tree === isTree)
      menuContainer.hidden = false

      menuUl.style.top = ''
      menuUl.style.bottom = ''
      menuUl.style.left = ''
      menuUl.style.right = ''
      const height = menuUl.offsetHeight
      const width = menuUl.offsetWidth
      // for transformed container
      const rect = menuUl.getBoundingClientRect()
      const relativeY = e.clientY - rect.top
      const relativeX = e.clientX - rect.left

      if (height + relativeY > window.innerHeight) {
        menuUl.style.top = ''
        menuUl.style.bottom = '0px'
      } else {
        menuUl.style.bottom = ''
        menuUl.style.top = relativeY + 15 + 'px'
      }

      if (width + relativeX > window.innerWidth) {
        menuUl.style.left = ''
        menuUl.style.right = '0px'
      } else {
        menuUl.style.right = ''
        menuUl.style.left = relativeX + 10 + 'px'
      }
    }
  }

  mind.bus.addListener('showContextMenu', showMenu)

  menuContainer.onclick = e => {
    if (e.target === menuContainer) menuContainer.hidden = true
  }

  add_child.onclick = () => {
    mind.addChild()
    menuContainer.hidden = true
  }
  add_free_child.onclick = () => {
    mind.addFreeChild()
    menuContainer.hidden = true
  }
  add_comment.onclick = () => {
    if (add_comment.className === 'disabled') return
    mind.addComment()
    menuContainer.hidden = true
  }
  growButtons.onclick = e => {
    const b = (e.target as HTMLElement).closest('button')
    if (!b || b.disabled) return
    const choice = b.dataset.grow as GrowChoice
    menuContainer.hidden = true
    if (isRoot) {
      const init = { left: mind.initLeft, right: mind.initRight, both: mind.initSide, down: mind.initDown, up: mind.initUp }[choice]
      if (mapDirection[choice] !== mind.direction) init.call(mind)
    } else if (mind.currentNode) {
      mind.setGrow(mind.currentNode, choice as Grow)
    }
  }
  arrangeButtons.onclick = e => {
    const b = (e.target as HTMLElement).closest('button')
    if (!b || !mind.currentNode) return
    const tree = arrangeButton.get(true) === b
    menuContainer.hidden = true
    const place = placeOf(mind.currentNode)
    mind.setGrow(mind.currentNode, place ? place.grow : 'down', tree)
  }
  outline.onclick = () => {
    menuContainer.hidden = true
    mind.createSummary({ kind: 'outline' })
    mind.unselectNodes(mind.currentNodes)
  }
  add_parent.onclick = () => {
    mind.insertParent()
    menuContainer.hidden = true
  }
  add_sibling.onclick = () => {
    if (isRoot) return
    mind.insertSibling('after')
    menuContainer.hidden = true
  }
  remove_child.onclick = () => {
    if (isRoot) return
    mind.removeNodes(mind.currentNodes || [])
    menuContainer.hidden = true
  }
  focus.onclick = () => {
    if (isRoot) return
    mind.focusNode(mind.currentNode as Topic)
    menuContainer.hidden = true
  }
  unfocus.onclick = () => {
    mind.cancelFocus()
    menuContainer.hidden = true
  }
  up.onclick = () => {
    if (isRoot) return
    mind.moveUpNode()
    menuContainer.hidden = true
  }
  down.onclick = () => {
    if (isRoot) return
    mind.moveDownNode()
    menuContainer.hidden = true
  }
  // A pending link waits on a document-level capture click: a valid node click
  // creates the arrow, any other click (blank space, menu, outside the map)
  // cancels it. Triggering "link" again before that must cancel the previous
  // listener, otherwise one click fires both and creates two arrows from
  // stale origins.
  let pendingLink: (() => void) | null = null
  const cancelPendingLink = () => {
    if (!pendingLink) return
    const cleanup = pendingLink
    pendingLink = null
    cleanup()
  }
  const linkFunc = (options?: ArrowOptions) => {
    menuContainer.hidden = true
    cancelPendingLink()
    const from = mind.currentNode as Topic
    const tips = createTips(lang.clickTips)
    mind.container.appendChild(tips)
    const handler = (e: MouseEvent) => {
      pendingLink = null
      document.removeEventListener('click', handler, true)
      tips.remove()
      const target = e.target as HTMLElement
      const parent = target.parentElement
      if (parent && (parent.classList.contains('me-parent') || parent.classList.contains('me-root'))) {
        e.preventDefault()
        mind.createArrow(from, target as Topic, options)
      }
    }
    pendingLink = () => {
      document.removeEventListener('click', handler, true)
      tips.remove()
    }
    document.addEventListener('click', handler, true)
  }
  link.onclick = () => linkFunc()
  linkBidirectional.onclick = () => linkFunc({ bidirectional: true })
  summary.onclick = () => {
    menuContainer.hidden = true
    mind.createSummary()
    mind.unselectNodes(mind.currentNodes)
  }
  return () => {
    // maybe useful?
    add_child.onclick = null
    add_free_child.onclick = null
    add_comment.onclick = null
    growButtons.onclick = null
    arrangeButtons.onclick = null
    outline.onclick = null
    add_parent.onclick = null
    add_sibling.onclick = null
    remove_child.onclick = null
    focus.onclick = null
    unfocus.onclick = null
    up.onclick = null
    down.onclick = null
    link.onclick = null
    summary.onclick = null
    menuContainer.onclick = null
    mind.container.oncontextmenu = null
    cancelPendingLink()
  }
}
