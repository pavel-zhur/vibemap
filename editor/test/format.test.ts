// Run: node ../../vscode/node_modules/esbuild/bin/esbuild format.test.ts --bundle --platform=node --outfile=%TEMP%/t.cjs && node %TEMP%/t.cjs
import { parse, serialize } from '../format'
import { carry, diff, picture } from '../changes'
import example from '../../mind-elixir-core/src/exampleData/1'

let failed = 0
const check = (name: string, ok: boolean, info?: unknown) => {
  if (!ok) {
    failed++
    console.log('FAIL', name, info ?? '')
  } else console.log('ok  ', name)
}

// Round trip of the library's own example: text -> map -> text is the same text.
const text = serialize(example as any)
check('example round trip', serialize(parse(text)) === text, text.slice(0, 400))
check('example parse equals', JSON.stringify(parse(text)) === JSON.stringify(parse(serialize(parse(text)))))

const tricky = {
  direction: 2,
  nodeData: {
    id: 'r', topic: 'Root: with colon',
    children: [
      { id: 'a', topic: ' leading space', note: 'line1\n\n  indented\nlast', style: { color: '#f00' }, grow: 'down' },
      { id: 'b', topic: '"quoted" ^fake', tags: ['x', { text: 'y' }], hyperLink: 'https://x.y', metadata: { n: 1 } },
      { id: 'c', topic: 'multi\nline', expanded: false, note: '123', comment: { id: 'cm', topic: 'A comment', children: [{ id: 'cc', topic: 'under comment' }] }, children: [{ id: 'd', topic: 'true' }] },
      { id: 'f', topic: 'free', freeChildren: [{ id: 'f1', topic: 'free one' }, { id: 'f2', topic: 'free two', comment: { id: 'f2c', topic: 'c' } }] },
      { id: 'e', topic: '- dash', note: 'ends with newline\n', x: -5, y: 'null' },
    ],
  },
  arrows: [{ id: 'ar', label: 'goes', from: 'a', to: 'd', delta1: { x: 1, y: 2 }, bidirectional: true }],
  summaries: [{ id: 's', label: '', parent: 'r', start: 0, end: 1 }, { id: 'o', label: '', parent: 'r', start: 1, end: 1, kind: 'outline' }],
  meta: { k: 'v' },
}
const t2 = serialize(tricky as any)
console.log(t2)
check('tricky round trip text', serialize(parse(t2)) === t2)
check('tricky round trip data', JSON.stringify(parse(t2)) === JSON.stringify(parse(serialize(parse(t2)))))
const back = parse(t2) as any
check('note kept', back.nodeData.children[0].note === tricky.nodeData.children[0].note, back.nodeData.children[0].note)
check('topic kept', back.nodeData.children[1].topic === '"quoted" ^fake')
check('comment kept', back.nodeData.children[2].comment.children[0].topic === 'under comment')
check('free children kept', back.nodeData.children[3].freeChildren[1].comment.topic === 'c')
check('numbers', back.nodeData.children[4].x === -5 && back.nodeData.children[4].y === 'null')

// Hand-written lines without ids get ids.
const hand = parse('vibemap: 1\n- Root\n  - one\n  - two ^t2\n')
check('hand ids', !!hand.nodeData!.children![0].id && hand.nodeData!.children![1].id === 't2')

// Changes
const head = parse(t2)
const work = structuredClone(head) as any
work.nodeData.children[0].topic = 'edited'
work.nodeData.children.splice(1, 1) // remove b
work.nodeData.children.push({ id: 'n', topic: 'new', children: [{ id: 'n2', topic: 'new child' }] })
work.nodeData.children[1].children[0].topic = 'still true' // d edited (c is now index 1)
const d = diff(head, work)
check('diff', JSON.stringify([...d]) === JSON.stringify([...d]), [...d])
console.log([...d])
// Stage only the new child: brings its parent along, nothing else.
const idx1 = carry('n2', work, head) as any
const d1 = diff(head, idx1)
check('stage child brings parent', d1.size === 2 && d1.get('n')?.kind === 'added' && d1.get('n2')?.kind === 'added', [...d1])
// Revert the removal of b in working.
const w2 = carry('b', head, work) as any
check('revert removal puts back at place', w2.nodeData.children[1].id === 'b', w2.nodeData.children.map((c: any) => c.id))
// Moves: move d under a, then carry d alone.
const w3 = structuredClone(head) as any
const dd = w3.nodeData.children[2].children.pop()
delete w3.nodeData.children[2].children
w3.nodeData.children[0].children = [dd]
const d3 = diff(head, w3)
check('move seen', d3.size === 1 && d3.get('d')?.moved === true, [...d3])
const back3 = carry('d', head, w3)
check('move reverted', diff(head, back3).size === 0, [...diff(head, back3)])
// Reorder siblings: only the moved one is marked.
const w4 = structuredClone(head) as any
w4.nodeData.children.push(w4.nodeData.children.shift())
const d4 = diff(head, w4)
check('reorder marks one', d4.size === 1 && d4.has('a'), [...d4])
check('reorder revert', diff(head, carry('a', head, w4)).size === 0)
// Remove a node with a child, stage the removal of the parent: child goes too.
const w5 = structuredClone(head) as any
w5.nodeData.children.splice(2, 1)
check('remove subtree diff', diff(head, w5).size === 4, [...diff(head, w5)])
check('stage removal', diff(carry('c', w5, head), w5).size === 0, [...diff(carry('c', w5, head), w5)])
// Comment as an item.
const w6 = structuredClone(head) as any
w6.nodeData.children[2].comment.topic = 'changed comment'
check('comment change', diff(head, w6).get('cm')?.fields?.[0] === 'topic')
check('comment revert', diff(head, carry('cm', head, w6)).size === 0)
// Untracked file: index empty; staging a node creates the root.
const fromNothing = carry('d', head, {}) as any
check('stage into empty', fromNothing.nodeData.id === 'r' && fromNothing.nodeData.children[0].children[0].id === 'd', serialize(fromNothing))
// Picture: ghosts
const p = picture(head, head, work)
check('ghost b', p.states.b?.ghost === true && p.shown.nodeData!.children!.some(c => c.id === 'b'))
// Arrow staged needs its nodes
const w7 = structuredClone(work) as any
w7.arrows = [{ id: 'ar2', label: 'x', from: 'n2', to: 'a' }]
const i7 = carry('arrows:ar2', w7, head) as any
check('arrow brings nodes', JSON.stringify(i7).includes('"n2"'))
// Free children: reorder one, move one to ordinary children, carry back.
const w9 = structuredClone(head) as any
const free = w9.nodeData.children[3]
free.freeChildren.reverse()
const d9 = diff(head, w9)
check('free reorder marks one', d9.size === 1, [...d9])
check('free reorder revert', diff(head, carry([...d9.keys()][0], head, w9)).size === 0)
const w10 = structuredClone(head) as any
const f1 = w10.nodeData.children[3].freeChildren.shift()
w10.nodeData.children[3].children = [f1]
check('free to child is a move', diff(head, w10).get('f1')?.moved === true, [...diff(head, w10)])
check('free to child revert', diff(head, carry('f1', head, w10)).size === 0, serialize(carry('f1', head, w10)))
// map item
const w8 = { ...structuredClone(head), direction: 3 }
check('map item', diff(head, w8).get('map')?.fields?.[0] === 'direction')
check('map revert', diff(head, carry('map', head, w8)).size === 0)

console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
