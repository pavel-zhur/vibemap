import type MindElixir from '../index'
import { LEFT, RIGHT, SIDE, DOWN, UP } from '../const'
import type { Children } from '../types/dom'
import { DirectionClass, type NodeObj } from '../types/index'
import { createMain, shapeTpc } from './dom'
import { appendExtras } from './grow'

// Set main nodes' direction and invoke layoutChildren()
export const layout = function (this: MindElixir) {
  console.time('layout')
  this.nodes.innerHTML = ''
  // toggle the top-down layout class on the container
  this.nodes.classList.toggle('down', this.direction === DOWN)
  this.nodes.classList.toggle('up', this.direction === UP)

  const tpc = this.createTopic(this.nodeData)
  shapeTpc.call(this, tpc, this.nodeData) // shape root tpc
  tpc.draggable = false
  const root = document.createElement('div') // root node container
  root.className = 'me-root'
  root.appendChild(tpc)
  appendExtras(this, root, this.nodeData)

  const mainNodes = this.nodeData.children || []
  if (this.direction === SIDE) {
    // initiate direction of main nodes
    let lcount = 0
    let rcount = 0
    mainNodes.map(node => {
      if (node.direction === LEFT) {
        lcount += 1
      } else if (node.direction === RIGHT) {
        rcount += 1
      } else {
        if (lcount <= rcount) {
          node.direction = LEFT
          lcount += 1
        } else {
          node.direction = RIGHT
          rcount += 1
        }
      }
    })
  }
  layoutMainNode(this, mainNodes, root)
  console.timeEnd('layout')
}

const layoutMainNode = function (mei: MindElixir, data: NodeObj[], root: HTMLElement) {
  // Top-down / bottom-up layout: all main nodes in a single container below / above the root
  if (mei.direction === DOWN || mei.direction === UP) {
    const part = createMain(mei.direction === DOWN ? DirectionClass.DOWN : DirectionClass.UP)
    for (let i = 0; i < data.length; i++) {
      const { grp: w } = mei.createWrapper(data[i])
      part.appendChild(w)
    }
    if (mei.direction === DOWN) mei.nodes.append(root, part)
    else mei.nodes.append(part, root)

    mei.nodes.appendChild(mei.lines)
    mei.nodes.appendChild(mei.labelContainer)
    return
  }

  const leftPart = createMain(DirectionClass.LHS)
  const rightPart = createMain(DirectionClass.RHS)
  for (let i = 0; i < data.length; i++) {
    const nodeObj = data[i]
    const { grp: w } = mei.createWrapper(nodeObj)
    if (mei.direction === SIDE) {
      if (nodeObj.direction === LEFT) {
        leftPart.appendChild(w)
      } else {
        rightPart.appendChild(w)
      }
    } else if (mei.direction === LEFT) {
      leftPart.appendChild(w)
    } else {
      rightPart.appendChild(w)
    }
  }

  mei.nodes.appendChild(leftPart)
  mei.nodes.appendChild(root)
  mei.nodes.appendChild(rightPart)

  mei.nodes.appendChild(mei.lines)
  mei.nodes.appendChild(mei.labelContainer)
}

export const layoutChildren = function (mei: MindElixir, data: NodeObj[]) {
  const chldr = document.createElement('div') as unknown as Children
  chldr.className = 'me-children'
  for (let i = 0; i < data.length; i++) {
    const nodeObj = data[i]
    const { grp } = mei.createWrapper(nodeObj)
    chldr.appendChild(grp)
  }
  return chldr
}
