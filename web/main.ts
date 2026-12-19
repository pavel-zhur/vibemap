// The map editor in a browser: open a .vmap file from disk, edit it as a map,
// save it back. Files are read and written with the File System Access API
// (Chrome, Edge). The editor itself only takes text in and gives text out, so
// other places of files can be added beside the disk.

import { type MapDoc, parse, randomId, serialize } from '../editor/format'
import { MapView } from '../editor/view'

type Handle = FileSystemFileHandle

const $ = (id: string) => document.getElementById(id)!
const picker = { types: [{ description: 'Vibemap map', accept: { 'text/plain': ['.vmap'] } }] }

let handle: Handle | null = null
let name = ''
let savedText = ''
let text = ''

const view = new MapView({
  el: $('map'),
  undo: true,
  vscode: false,
  onEdit(doc) {
    text = serialize(doc)
    status()
  },
})

function status() {
  $('name').textContent = name || 'Untitled.vmap'
  $('state').textContent = text !== savedText ? '● not saved' : handle ? 'saved' : ''
  ;($('save') as HTMLButtonElement).disabled = text === savedText && !!handle
  document.title = `${text !== savedText ? '● ' : ''}${name || 'Untitled'} — Vibemap`
}

function load(source: string, fileName: string, h: Handle | null) {
  let doc: MapDoc
  try {
    doc = parse(source)
  } catch (e) {
    $('error').style.display = 'block'
    $('error').textContent = `Cannot open ${fileName}: ${(e as Error).message}`
    return
  }
  $('error').style.display = 'none'
  if (!doc.nodeData) doc.nodeData = { id: randomId(), topic: fileName.replace(/\.vmap$/, '') }
  handle = h
  name = fileName
  text = serialize(doc)
  savedText = text
  view.show({ shown: doc, states: {}, titles: {} }, true)
  status()
}

function blank() {
  load(serialize({ nodeData: { id: randomId(), topic: 'New map' } }), '', null)
}

async function confirmLeave() {
  return text === savedText || confirm('The map has changes that are not saved. Discard them?')
}

async function open() {
  if (!(await confirmLeave())) return
  const [h] = await window.showOpenFilePicker(picker)
  const file = await h.getFile()
  load(await file.text(), file.name, h)
}

async function save(as: boolean) {
  let h = handle
  if (!h || as) {
    h = await window.showSaveFilePicker({ ...picker, suggestedName: name || 'map.vmap' })
    handle = h
    name = h.name
  }
  const w = await h.createWritable()
  await w.write(text)
  await w.close()
  savedText = text
  status()
}

$('new').onclick = async () => (await confirmLeave()) && blank()
$('open').onclick = () => open()
$('save').onclick = () => save(false)
$('saveAs').onclick = () => save(true)

window.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey)) return
  if (e.key === 's') {
    e.preventDefault()
    save(e.shiftKey)
  } else if (e.key === 'o') {
    e.preventDefault()
    open()
  }
})
window.addEventListener('beforeunload', e => {
  if (text !== savedText) e.preventDefault()
})

// Drop a file on the page to open it.
window.addEventListener('dragover', e => {
  e.preventDefault()
  document.body.classList.add('dragging')
})
window.addEventListener('dragleave', e => {
  if (!e.relatedTarget) document.body.classList.remove('dragging')
})
window.addEventListener('drop', async e => {
  e.preventDefault()
  document.body.classList.remove('dragging')
  const item = e.dataTransfer?.items[0]
  if (!item || !(await confirmLeave())) return
  const h = (await item.getAsFileSystemHandle?.()) as Handle | null
  const file = h ? await h.getFile() : item.getAsFile()
  if (file) load(await file.text(), file.name, h)
})

blank()
