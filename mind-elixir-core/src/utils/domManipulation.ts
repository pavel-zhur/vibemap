import type MindElixir from '../index'
import { DOWN, LEFT, RIGHT, SIDE, UP } from '../const'
import { rmSubline } from '../nodeOperation'
import type { NodeObj } from '../types'
import type { Topic, Wrapper } from '../types/dom'
import { createExpander } from './dom'
import { expanderOf } from './grow'

// Judge new added node L or R
export const judgeDirection = function ({ map, direction }: MindElixir, obj: NodeObj) {
  if (direction === LEFT) {
    return LEFT
  } else if (direction === RIGHT) {
    return RIGHT
  } else if (direction === DOWN || direction === UP) {
    // top-down / bottom-up layout has a single main container, no side to pick
    return direction
  } else if (direction === SIDE) {
    const l = map.querySelector('.lhs')?.childElementCount || 0
    const r = map.querySelector('.rhs')?.childElementCount || 0
    if (l <= r) {
      obj.direction = LEFT
      return LEFT
    } else {
      obj.direction = RIGHT
      return RIGHT
    }
  }
}

export const addChildDom = function (mei: MindElixir, to: Topic, wrapper: Wrapper) {
  const tpc = wrapper.children[0].children[0]
  const top = to.parentElement
  if (top.classList.contains('me-parent')) {
    rmSubline(tpc)
    if (expanderOf(top)) {
      top.nextSibling.appendChild(wrapper)
    } else {
      const c = mei.createChildren([wrapper])
      // the expander follows the topic, before the node's comment and second-kind children
      to.insertAdjacentElement('afterend', createExpander(true))
      top.insertAdjacentElement('afterend', c)
    }
    mei.linkDiv(wrapper.offsetParent as Wrapper)
  } else if (top.classList.contains('me-root')) {
    const direction = judgeDirection(mei, tpc.nodeObj)
    if (direction === DOWN || direction === UP) {
      // `me-nodes` carries the `down` / `up` class as well, so qualify with `.me-main`
      mei.container.querySelector(direction === DOWN ? '.me-main.down' : '.me-main.up')?.appendChild(wrapper)
    } else if (direction === LEFT) {
      mei.container.querySelector('.lhs')?.appendChild(wrapper)
    } else {
      mei.container.querySelector('.rhs')?.appendChild(wrapper)
    }
    mei.linkDiv()
  }
}

export const removeNodeDom = function (tpc: Topic, siblingLength: number) {
  const p = tpc.parentNode
  if (siblingLength === 0) {
    // remove epd when children length === 0
    const c = p.parentNode.parentNode as HTMLElement as typeof p.parentNode.parentNode
    if (c.classList.contains('me-free')) {
      c.remove() // the last child of the second kind
    } else if (!c.classList.contains('me-main')) {
      // Root
      expanderOf(c.previousSibling)?.remove() // remove epd
      c.remove() // remove Children div
    }
  }
  p.parentNode.remove()
}
