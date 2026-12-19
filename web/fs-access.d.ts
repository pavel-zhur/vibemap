// The File System Access API (Chrome, Edge), not yet in TypeScript's DOM types.
interface FilePickerOptions {
  types?: { description?: string; accept: Record<string, string[]> }[]
  suggestedName?: string
}
interface Window {
  showOpenFilePicker(options?: FilePickerOptions): Promise<FileSystemFileHandle[]>
  showSaveFilePicker(options?: FilePickerOptions): Promise<FileSystemFileHandle>
}
interface DataTransferItem {
  getAsFileSystemHandle?(): Promise<FileSystemHandle | null>
}
