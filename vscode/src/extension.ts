// Opens .vmap files as maps. The text document stays the one truth: the map's
// edits become text edits (so VS Code's save, undo, dirty state and git all
// work as for any file), and text edits show on the map.

import * as path from 'node:path'
import * as vscode from 'vscode'
import { carry, picture, type Picture } from '../../editor/changes'
import { FormatError, type MapDoc, parse, randomId, serialize } from '../../editor/format'
import type { Action } from '../../editor/view'
import { GitFile } from './git'

const VIEW_TYPE = 'vibemap.map'

export function activate(ctx: vscode.ExtensionContext) {
  const provider = new MapEditorProvider(ctx)
  const addChild = (free: boolean) => provider.active?.webview.postMessage({ type: 'addChild', free } satisfies ToWebview)
  ctx.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('vibemap.addChild', () => addChild(false)),
    vscode.commands.registerCommand('vibemap.addFreeChild', () => addChild(true)),
    vscode.commands.registerCommand('vibemap.openAsText', (uri?: vscode.Uri) => {
      const target = uri ?? activeMapUri()
      if (target) vscode.commands.executeCommand('vscode.openWith', target, 'default')
    }),
    vscode.commands.registerCommand('vibemap.openAsMap', (uri?: vscode.Uri) => {
      const target = uri ?? vscode.window.activeTextEditor?.document.uri
      if (target) vscode.commands.executeCommand('vscode.openWith', target, VIEW_TYPE)
    }),
  )
}

export function deactivate() {}

function activeMapUri(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input
  return input instanceof vscode.TabInputCustom ? input.uri : undefined
}

type FromWebview =
  | { type: 'ready' }
  | { type: 'edit'; doc: MapDoc }
  | { type: 'action'; action: Action }
  | { type: 'openText' }

export type ToWebview =
  | { type: 'show'; picture: Picture; warning?: string }
  | { type: 'error'; message: string }
  | { type: 'addChild'; free: boolean }

class MapEditorProvider implements vscode.CustomTextEditorProvider {
  /** The map editor in front, for the commands. */
  active: vscode.WebviewPanel | null = null

  constructor(private ctx: vscode.ExtensionContext) {}

  async resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel) {
    if (panel.active) this.active = panel
    panel.onDidChangeViewState(() => {
      if (panel.active) this.active = panel
      else if (this.active === panel) this.active = null
    })
    panel.onDidDispose(() => {
      if (this.active === panel) this.active = null
    })
    const webview = panel.webview
    webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.ctx.extensionUri, 'dist')] }
    webview.html = this.html(webview)

    const git = await GitFile.of(document.uri)
    let head: MapDoc | null = null
    let index: MapDoc | null = null
    let gitError = ''
    let ready = false

    const readText = (text: string | null) => (text === null ? null : parse(text))
    const working = (): MapDoc => {
      const doc = parse(document.getText())
      if (!doc.nodeData) doc.nodeData = { id: randomId(), topic: path.basename(document.uri.fsPath, '.vmap') }
      return doc
    }

    const post = (m: ToWebview) => webview.postMessage(m)
    const show = () => {
      if (!ready) return
      let doc: MapDoc
      try {
        doc = working()
      } catch (e) {
        post({ type: 'error', message: e instanceof FormatError ? e.message : String(e) })
        return
      }
      post({
        type: 'show',
        picture: git && !gitError ? picture(head, index, doc) : { shown: doc, states: {}, titles: {} },
        ...(gitError ? { warning: gitError } : {}),
      })
    }

    const readGit = async () => {
      if (!git) return
      try {
        ;[head, index] = await Promise.all([git.head().then(readText), git.index().then(readText)])
        gitError = ''
      } catch (e) {
        gitError = `The version in git cannot be read: ${e instanceof Error ? e.message : e}`
      }
    }

    let queued: Promise<void> | null = null
    const refreshGit = () =>
      (queued ??= Promise.resolve().then(async () => {
        queued = null
        await readGit()
        show()
      }))

    const disposables: vscode.Disposable[] = [
      vscode.workspace.onDidChangeTextDocument(e => {
        if (e.document === document && e.contentChanges.length) show()
      }),
      webview.onDidReceiveMessage(async (m: FromWebview) => {
        try {
          if (m.type === 'ready') {
            ready = true
            await readGit()
            show()
          } else if (m.type === 'edit') {
            // Never write over a text that cannot be read: the map shown is not that text.
            working()
            await this.write(document, serialize(m.doc))
          }
          else if (m.type === 'openText') vscode.commands.executeCommand('vscode.openWith', document.uri, 'default')
          else if (m.type === 'action' && git) await this.act(m.action, git, document, head, index, working())
          if (m.type === 'action') await refreshGit()
        } catch (e) {
          vscode.window.showErrorMessage(`Vibemap: ${e instanceof Error ? e.message : e}`)
        }
      }),
    ]
    if (git) disposables.push(git.watch(() => refreshGit()))
    panel.onDidDispose(() => disposables.forEach(d => d.dispose()))
  }

  private async act(a: Action, git: GitFile, document: vscode.TextDocument, head: MapDoc | null, index: MapDoc | null, work: MapDoc) {
    switch (a.kind) {
      case 'stage':
        return git.writeIndex(serialize(carry(a.key, work, index ?? {})))
      case 'unstage':
        return git.writeIndex(serialize(carry(a.key, head ?? {}, index ?? {})))
      case 'revert':
        return this.write(document, serialize(carry(a.key, index ?? {}, work)))
      case 'stageAll':
        return git.writeIndex(serialize(work))
      case 'unstageAll':
        return head ? git.writeIndex(serialize(head)) : git.removeFromIndex()
    }
  }

  /** Replaces only the lines that differ, so undo and the text's own diff stay small. */
  private async write(document: vscode.TextDocument, text: string) {
    const oldLines = document.getText().split(/\r?\n/)
    const newLines = text.split('\n')
    let p = 0
    while (p < oldLines.length && p < newLines.length && oldLines[p] === newLines[p]) p++
    let s = 0
    while (s < oldLines.length - p && s < newLines.length - p && oldLines[oldLines.length - 1 - s] === newLines[newLines.length - 1 - s]) s++
    if (p === oldLines.length && p === newLines.length) return
    const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n'
    const start = new vscode.Position(p, 0)
    const endLine = oldLines.length - s
    // Whole lines [p, endLine) go; the new middle lines come in their place.
    const middle = newLines.slice(p, newLines.length - s)
    let range: vscode.Range
    let insert: string
    if (endLine < oldLines.length) {
      range = new vscode.Range(start, new vscode.Position(endLine, 0))
      insert = middle.map(l => l + eol).join('')
    } else if (p > 0) {
      // Up to the end of the text: also take the line break before, so no empty line is left.
      range = new vscode.Range(document.lineAt(p - 1).range.end, document.lineAt(document.lineCount - 1).range.end)
      insert = middle.map(l => eol + l).join('')
    } else {
      range = new vscode.Range(start, document.lineAt(document.lineCount - 1).range.end)
      insert = middle.join(eol)
    }
    const edit = new vscode.WorkspaceEdit()
    edit.replace(document.uri, range, insert)
    await vscode.workspace.applyEdit(edit)
  }

  private html(webview: vscode.Webview) {
    const uri = (f: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.ctx.extensionUri, 'dist', f))
    const nonce = randomId() + randomId()
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} https: data:; style-src ${webview.cspSource} 'unsafe-inline'; font-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${uri('webview.css')}">
</head>
<body>
<div id="error"><span id="error-text"></span> <button id="open-text">Open as text</button></div>
<div id="map"></div>
<script nonce="${nonce}" src="${uri('webview.js')}"></script>
</body>
</html>`
  }
}
