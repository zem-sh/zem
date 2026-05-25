import { useState, useEffect, useCallback } from "react"
import { invoke } from "@tauri-apps/api/core"
import {
  GitBranch, Circle, Plus, Pencil, Trash2, Loader2, GitCommitHorizontal,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { FileIcon } from "@react-symbols/icons/utils"

interface GitFileStatus {
  path: string
  status: string
  staged: boolean
}

interface GitStatus {
  branch: string
  files: GitFileStatus[]
}

function splitPath(p: string): [string, string] {
  const i = p.lastIndexOf("/")
  if (i === -1) return [p, ""]
  return [p.slice(i + 1), p.slice(0, i)]
}

const statusIcon: Record<string, typeof Circle> = {
  M: Pencil,
  A: Plus,
  D: Trash2,
  "??": Plus,
  R: Plus,
  C: Plus,
}

const statusColor: Record<string, string> = {
  M: "text-yellow-400",
  A: "text-green-400",
  D: "text-red-400",
  "??": "text-blue-400",
  R: "text-green-400",
  C: "text-green-400",
}

export function SourceControl() {
  const [status, setStatus] = useState<GitStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [initLoading, setInitLoading] = useState(false)
  const [message, setMessage] = useState("")
  const [committing, setCommitting] = useState(false)

  const loadStatus = useCallback(() => {
    setLoading(true)
    setError(null)
    invoke<GitStatus>("git_status", { path: "." })
      .then(setStatus)
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { loadStatus() }, [loadStatus])

  const handleInit = async () => {
    setInitLoading(true)
    try {
      await invoke("git_init", { path: "." })
      await loadStatus()
    } catch (e) {
      setError(String(e))
    } finally {
      setInitLoading(false)
    }
  }

  const handleCommit = async () => {
    if (!message.trim()) return
    setCommitting(true)
    try {
      await invoke("git_commit", { path: ".", message: message.trim() })
      setMessage("")
      await loadStatus()
    } catch (e) {
      setError(String(e))
    } finally {
      setCommitting(false)
    }
  }

  const isNotRepo = error?.includes("not a git repository")

  if (loading) {
    return (
      <div className="flex items-center justify-center py-4">
        <Loader2 className="size-4 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (isNotRepo) {
    return (
      <div className="px-3 py-4 text-xs text-muted-foreground space-y-3">
        <p>Not a git repository</p>
        <button
          onClick={handleInit}
          disabled={initLoading}
          className="flex items-center gap-2 px-3 py-1.5 bg-sidebar-accent rounded-md hover:bg-sidebar-accent/80 transition-colors disabled:opacity-50"
        >
          {initLoading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <GitBranch className="size-3.5" />
          )}
          Init Git
        </button>
      </div>
    )
  }

  if (error) {
    return (
      <div className="px-3 py-2 text-xs text-muted-foreground">
        {error}
      </div>
    )
  }

  if (!status) return null

  const sorted = [...status.files].sort((a, b) =>
    a.path.localeCompare(b.path),
  )

  return (
    <div className="select-none text-xs">
      <div className="flex items-center gap-1.5 px-2 py-1.5 text-muted-foreground">
        <GitBranch className="size-3.5 shrink-0" />
        <span className="truncate font-medium">{status.branch}</span>
      </div>

      {sorted.length > 0 ? (
        sorted.map((f) => <GitFileRow key={f.path} file={f} />)
      ) : (
        <div className="px-2 py-3 text-muted-foreground text-center">
          No changes
        </div>
      )}

      <div className="border-t border-sidebar-border mt-1 p-2 space-y-1.5">
        <div className="flex gap-1.5">
          <input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && message.trim()) {
                e.preventDefault()
                handleCommit()
              }
            }}
            placeholder="Commit message..."
            className="flex-1 min-w-0 bg-sidebar-accent rounded px-2 py-1 text-xs outline-none placeholder:text-muted-foreground/50"
          />
          <button
            onClick={handleCommit}
            disabled={!message.trim() || committing}
            className="flex items-center gap-1 px-2 py-1 bg-sidebar-accent rounded hover:bg-sidebar-accent/80 transition-colors disabled:opacity-50 shrink-0"
          >
            {committing ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <GitCommitHorizontal className="size-3.5" />
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

function GitFileRow({ file }: { file: GitFileStatus }) {
  const [name, dir] = splitPath(file.path)
  const StatusIcon = statusIcon[file.status] ?? Circle

  return (
    <button className="flex w-full py-0.5 px-2 gap-2 items-center text-xs hover:bg-sidebar-accent rounded-sm transition-colors text-left group">
      <span className="shrink-0 flex items-center">
        <FileIcon fileName={file.path} width={16} height={16} autoAssign />
      </span>
      <span className="truncate min-w-0 flex items-baseline gap-1.5">
        <span className="shrink-0">{name}</span>
        {dir && (
          <span className="text-muted-foreground truncate min-w-0">
            {dir}
          </span>
        )}
      </span>
      <span className="ml-auto shrink-0">
        <StatusIcon
          className={cn(
            "size-3",
            statusColor[file.status] ?? "text-muted-foreground",
          )}
        />
      </span>
    </button>
  )
}
