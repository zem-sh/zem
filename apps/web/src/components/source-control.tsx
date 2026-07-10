import { useState, useEffect, useCallback } from "react"
import { Circle, Plus, Pencil, Trash2, Loader2, GitCommitHorizontal, GitBranch } from "lucide-react"
import { cn } from "@/lib/utils"
import { FileIcon } from "@react-symbols/icons/utils"
import { ScrollFade } from "./scroll-fade"
import { isTauri } from "@/lib/platform"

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

export function SourceControl({ onBranch }: { onBranch?: (branch: string) => void }) {
  const [status, setStatus] = useState<GitStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [initLoading, setInitLoading] = useState(false)
  const [message, setMessage] = useState("")
  const [committing, setCommitting] = useState(false)

  const loadStatus = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      if (!isTauri()) {
        setError("Git operations are only available in the desktop app")
        return
      }
      const { invoke } = await import("@tauri-apps/api/core")
      const s = await invoke<GitStatus>("git_status", { path: "." })
      setStatus(s)
      onBranch?.(s.branch)
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(false)
    }
  }, [onBranch])

  useEffect(() => { loadStatus() }, [loadStatus])

  const handleInit = async () => {
    setInitLoading(true)
    try {
      if (!isTauri()) return
      const { invoke } = await import("@tauri-apps/api/core")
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
      if (!isTauri()) return
      const { invoke } = await import("@tauri-apps/api/core")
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
    onBranch?.("")
    return (
      <div className="flex flex-col items-start gap-3 px-3 py-4 text-muted-foreground">
        <span>Not a git repository</span>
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
      <div className="px-3 py-2  text-muted-foreground">
        {error}
      </div>
    )
  }

  if (!status) return null

  const sorted = [...status.files].sort((a, b) =>
    a.path.localeCompare(b.path),
  )

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div className="py-2 shrink-0">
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
            className="flex-1 min-w-0 bg-sidebar-accent rounded outline-none placeholder:text-muted-foreground/50"
          />
          <button
            onClick={handleCommit}
            disabled={!message.trim() || committing}
            className="flex items-center gap-1 py-2 bg-sidebar-accent rounded hover:bg-sidebar-accent/80 transition-colors disabled:opacity-50 shrink-0"
          >
            {committing ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <GitCommitHorizontal className="size-3.5" />
            )}
          </button>
        </div>
      </div>

      <ScrollFade>
        {sorted.length > 0 ? (
          <div>
            {sorted.map((f) => <GitFileRow key={f.path} file={f} />)}
          </div>
        ) : (
          <div className="px-2 py-3  text-muted-foreground text-center">
            No changes
          </div>
        )}
      </ScrollFade>
    </div>
  )
}

function GitFileRow({ file }: { file: GitFileStatus }) {
  const [name, dir] = splitPath(file.path)
  const StatusIcon = statusIcon[file.status] ?? Circle

  return (
    <button className="flex w-full py-1 gap-2 items-center hover:bg-sidebar-accent rounded-sm transition-colors text-left group">
      <span className="shrink-0 flex items-center">
        <FileIcon fileName={file.path} width={16} height={16} autoAssign />
      </span>
      <span className="truncate min-w-0 flex items-baseline gap-1.5">
        <span className="shrink-0">{name}</span>
        {dir && (
          <span className="text-muted-foreground truncate  text-xs min-w-0">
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
