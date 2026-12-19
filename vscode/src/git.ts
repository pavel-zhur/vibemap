// The file's versions in git (HEAD and the index) and writing the index, with
// the git command line — the same way VS Code's own git stages a selection.

import { execFile } from 'node:child_process'
import * as path from 'node:path'
import * as vscode from 'vscode'

function gitPath(): string {
  const p = vscode.workspace.getConfiguration('git').get<string | string[]>('path')
  return (Array.isArray(p) ? p[0] : p) || 'git'
}

function run(cwd: string, args: string[], input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(gitPath(), args, { cwd, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { stderr }))
      else resolve(stdout)
    })
    if (input !== undefined) child.stdin!.end(input, 'utf8')
  })
}

export class GitFile {
  private constructor(
    readonly root: string,
    readonly gitDir: string,
    /** The file's path from the repository root, with forward slashes. */
    readonly rel: string,
  ) {}

  /** The repository the file is in, or null if it is in none (or git is missing). */
  static async of(file: vscode.Uri): Promise<GitFile | null> {
    if (file.scheme !== 'file') return null
    const dir = path.dirname(file.fsPath)
    try {
      const out = await run(dir, ['rev-parse', '--show-toplevel', '--absolute-git-dir', '--show-prefix'])
      const [root, gitDir, prefix] = out.split('\n')
      return new GitFile(root, gitDir, prefix + path.basename(file.fsPath))
    } catch {
      return null
    }
  }

  /** The text in HEAD, or null if HEAD does not have the file (or there is no commit). */
  head(): Promise<string | null> {
    return run(this.root, ['show', `HEAD:${this.rel}`]).catch(() => null)
  }

  /** The text in the index, or null if the index does not have the file. */
  async index(): Promise<string | null> {
    const listed = await run(this.root, ['ls-files', '--stage', '--', this.rel])
    if (!listed.trim()) return null
    return run(this.root, ['show', `:${this.rel}`])
  }

  /** Puts `text` into the index as the file's staged content. */
  async writeIndex(text: string) {
    const listed = await run(this.root, ['ls-files', '--stage', '--', this.rel])
    const mode = listed.trim() ? listed.split(' ')[0] : '100644'
    const sha = (await run(this.root, ['hash-object', '-w', '--stdin', '--path', this.rel], text)).trim()
    await run(this.root, ['update-index', '--add', '--cacheinfo', `${mode},${sha},${this.rel}`])
  }

  /** Takes the file out of the index (unstaging a file that HEAD does not have). */
  async removeFromIndex() {
    await run(this.root, ['rm', '--cached', '--quiet', '--', this.rel])
  }

  /** Calls back when the index or HEAD may have changed (stage, commit, checkout, by anyone). */
  watch(onChange: () => void): vscode.Disposable {
    const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(this.gitDir), '{index,HEAD,logs/HEAD}'))
    w.onDidChange(onChange)
    w.onDidCreate(onChange)
    w.onDidDelete(onChange)
    return w
  }
}
