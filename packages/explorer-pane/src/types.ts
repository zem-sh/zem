export interface FileEntry {
  name: string
  path: string
  is_dir: boolean
  is_symlink: boolean
  size: number
  modified: number
  permissions?: string
}

export interface ColWidths {
  name: number
  size: number
  perms: number
  modified: number
}

export type InlineInput = {
  mode: 'create'
} | {
  mode: 'rename'
  path: string
  name: string
}
