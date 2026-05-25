import { useState, useEffect } from "react"
import { invoke } from "@tauri-apps/api/core"
import { Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  FolderIcon,
  FileIcon,
  DefaultFolderOpenedIcon,
} from "@react-symbols/icons/utils"

interface FileEntry {
  name: string
  path: string
  is_dir: boolean
  is_symlink: boolean
  size: number
  modified: number
}

function Icon({ entry, expanded }: { entry: FileEntry; expanded: boolean }) {
  const size = 18

  if (entry.is_dir) {
    if (expanded) {
      return <DefaultFolderOpenedIcon width={size} height={size} />
    }
    return <FolderIcon folderName={entry.name} width={size} height={size} />
  }

  return <FileIcon fileName={entry.name} width={size} height={size} autoAssign />
}

function TreeNode({
  entry,
  depth,
}: {
  entry: FileEntry
  depth: number
}) {
  const [expanded, setExpanded] = useState(false)
  const [children, setChildren] = useState<FileEntry[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleClick = async () => {
    if (!entry.is_dir) return

    if (expanded) {
      setExpanded(false)
      return
    }

    setExpanded(true)

    if (children !== null) return

    setLoading(true)
    setError(null)
    try {
      const result = await invoke<FileEntry[]>("list_directory", {
        path: entry.path,
      })
      setChildren(result)
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div>
      <button
        onClick={handleClick}
        className="flex w-full py-0.5 gap-1.5 items-center text-xs hover:bg-sidebar-accent rounded-sm transition-colors text-left"
        style={{ paddingLeft: `${4 + depth * 12}px` }}
      >
        <span className="shrink-0 flex items-center">
          <Icon entry={entry} expanded={expanded} />
        </span>
        <span className="truncate">{entry.name}</span>
      </button>
      {entry.is_dir && expanded && (
        <div>
          {loading && (
            <div
              className="flex items-center gap-2 py-0.5 text-xs text-muted-foreground"
              style={{ paddingLeft: `${24 + (depth + 1) * 16}px` }}
            >
              <Loader2 className="size-3 animate-spin" />
              loading...
            </div>
          )}
          {error && (
            <div
              className="py-0.5 text-xs text-red-400"
              style={{ paddingLeft: `${24 + (depth + 1) * 16}px` }}
            >
              {error}
            </div>
          )}
          {children && (
            <FileTree
              entries={children.filter((e) => !e.name.startsWith("."))}
              depth={depth + 1}
            />
          )}
        </div>
      )}
    </div>
  )
}

function FileTree({
  entries,
  depth,
}: {
  entries: FileEntry[]
  depth: number
}) {
  return (
    <div>
      {entries.map((entry) => (
        <TreeNode key={entry.path} entry={entry} depth={depth} />
      ))}
    </div>
  )
}

export function FileExplorer() {
  const [entries, setEntries] = useState<FileEntry[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setLoading(true)
    setError(null)
    invoke<string>("home_dir")
      .then((home) => invoke<FileEntry[]>("list_directory", { path: home }))
      .then((result) => setEntries(result))
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false))
  }, [])

  if (loading) {
    return (
      <div className="flex items-center justify-center">
        <Loader2 className="size-4 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="px-3 py-2 text-xs text-muted-foreground">{error}</div>
    )
  }

  if (!entries || entries.length === 0) {
    return (
      <div className="px-3 py-2 text-xs text-muted-foreground">empty</div>
    )
  }

  return (
    <div className="select-none">
      <FileTree
        entries={entries.filter((e) => !e.name.startsWith("."))}
        depth={0}
      />
    </div>
  )
}
