// The map inside VS Code: shows what the extension sends, sends back the edits
// and the buttons pressed.

import { MapView } from '../../editor/view'
import './webview.css'
import type { ToWebview } from './extension'

declare function acquireVsCodeApi(): { postMessage(m: unknown): void }
const host = acquireVsCodeApi()

const errorBox = document.getElementById('error')!
const view = new MapView({
  el: document.getElementById('map')!,
  undo: false,
  vscode: true,
  // Insert belongs to VS Code's keybindings (it would toggle overtype otherwise):
  // the extension binds it to its commands, which come back here as messages.
  keys: { Insert: () => {} },
  onEdit: doc => host.postMessage({ type: 'edit', doc }),
  onAction: action => host.postMessage({ type: 'action', action }),
})

document.getElementById('open-text')!.onclick = () => host.postMessage({ type: 'openText' })

window.addEventListener('message', (e: MessageEvent<ToWebview>) => {
  const m = e.data
  if (m.type === 'addChild') view.addChild(m.free)
  else if (m.type === 'error') {
    errorBox.style.display = 'flex'
    document.getElementById('error-text')!.textContent = m.message
    view.setLocked(true)
  } else {
    errorBox.style.display = m.warning ? 'flex' : 'none'
    if (m.warning) document.getElementById('error-text')!.textContent = m.warning
    view.setLocked(false)
    view.show(m.picture)
  }
})

host.postMessage({ type: 'ready' })
