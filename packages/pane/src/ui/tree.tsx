import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react'
import { Icon } from '@zem-sh/pane'

import { ChevronRightIcon, Loading01Icon } from '@hugeicons/core-free-icons'

import { cn } from './cn'

export interface TreeEntry {
  path: string
  name: string
  isDir: boolean
}

interface TreeNodeProps<T extends TreeEntry> {
  entry: T
  depth: number
  refreshKey?: number
  showHidden?: boolean
  loadChildren?: (entry: T) => Promise<readonly T[]>
  isSelected?: (entry: T) => boolean
  onSelect?: (entry: T) => void
  onActivate?: (entry: T) => void
  onToggle?: (entry: T, expanded: boolean) => void
  expandOnClick?: boolean
  renderRowStart?: (entry: T, expanded: boolean) => ReactNode
  renderRowEnd?: (entry: T, expanded: boolean) => ReactNode
  rowClassName?: (entry: T, expanded: boolean) => string | undefined
  rowProps?: (entry: T) => HTMLAttributes<HTMLDivElement>
}

interface TreeViewProps<T extends TreeEntry> extends Omit<TreeNodeProps<T>, 'entry' | 'depth'> {
  entries: readonly T[] | null
  loading?: boolean
  error?: string | null
}

function statusRow(label: string, spinner: boolean) {
  return (
    <div className="flex items-center gap-2 py-1 pl-5 pr-2 text-xs text-muted-foreground">
      {spinner && <Icon icon={Loading01Icon} size="sm" className="animate-spin" />}
      <span className="truncate">{label}</span>
    </div>
  )
}

function filterHidden<T extends TreeEntry>(entries: readonly T[], showHidden: boolean): readonly T[] {
  return showHidden ? entries : entries.filter((e) => !e.name.startsWith('.'))
}

/** One expandable tree row with lazy-loaded children, loading and error
 *  states. Content is pane-supplied via the render props; the host styles the
 *  shell. */
export function TreeNode<T extends TreeEntry>({
  entry,
  depth,
  refreshKey,
  showHidden = true,
  loadChildren,
  isSelected,
  onSelect,
  onActivate,
  onToggle,
  expandOnClick = false,
  renderRowStart,
  renderRowEnd,
  rowClassName,
  rowProps,
}: TreeNodeProps<T>) {
  const [expanded, setExpanded] = useState(false)
  const [children, setChildren] = useState<readonly T[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hasLoadedRef = useRef(false)

  const load = async () => {
    if (!loadChildren) return
    setLoading(true)
    setError(null)
    try {
      const list = await loadChildren(entry)
      setChildren(list)
      hasLoadedRef.current = true
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (expanded && hasLoadedRef.current) void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey])

  const toggle = () => {
    const next = !expanded
    setExpanded(next)
    onToggle?.(entry, next)
    if (next && !hasLoadedRef.current) void load()
  }

  const selected = isSelected?.(entry) ?? false
  const handleRowClick = () => {
    onSelect?.(entry)
    if (entry.isDir && expandOnClick) toggle()
    else onActivate?.(entry)
  }

  return (
    <div>
      <div
        data-slot="tree-row"
        data-path={entry.path}
        data-is-dir={entry.isDir}
        className={cn(
          'flex items-center py-2 pr-2 cursor-pointer rounded mx-1 transition-colors duration-150',
          'hover:bg-accent/50',
          'focus-visible:bg-accent/50 focus-visible:outline-none',
          selected && 'bg-accent/50',
          rowClassName?.(entry, expanded),
        )}
        style={{ paddingLeft: `${4 + depth * 16}px` }}
        tabIndex={0}
        onClick={handleRowClick}
        onDoubleClick={() => {
          // Files already activate on single click; a double click must not
          // fire the activation twice, so only directories use it (open).
          if (entry.isDir) onActivate?.(entry)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            onActivate?.(entry)
          } else if (entry.isDir && e.key === 'ArrowRight' && !expanded) {
            e.preventDefault()
            toggle()
          } else if (entry.isDir && e.key === 'ArrowLeft' && expanded) {
            e.preventDefault()
            toggle()
          }
        }}
        {...rowProps?.(entry)}
      >
        {entry.isDir && (
          <span
            className="shrink-0 p-0.5 rounded hover:bg-accent"
            onClick={(e) => {
              e.stopPropagation()
              toggle()
            }}
          >
            <Icon
              icon={ChevronRightIcon}
              className={cn('transition-transform duration-200', expanded && 'rotate-90')}
            />
          </span>
        )}
        {renderRowStart?.(entry, expanded) ?? <span className="truncate">{entry.name}</span>}
        {renderRowEnd?.(entry, expanded)}
      </div>

      {entry.isDir && expanded && (
        <div>
          {loading && statusRow('loading...', true)}
          {error && statusRow(error, false)}
          {!loading &&
            !error &&
            filterHidden(children ?? [], showHidden).map((child) => (
              <TreeNode
                key={child.path}
                entry={child}
                depth={depth + 1}
                refreshKey={refreshKey}
                showHidden={showHidden}
                loadChildren={loadChildren}
                isSelected={isSelected}
                onSelect={onSelect}
                onActivate={onActivate}
                onToggle={onToggle}
                expandOnClick={expandOnClick}
                renderRowStart={renderRowStart}
                renderRowEnd={renderRowEnd}
                rowClassName={rowClassName}
                rowProps={rowProps}
              />
            ))}
        </div>
      )}
    </div>
  )
}

/** Root of a lazy-loading tree view. Renders the entries as TreeNodes and
 *  shows the root loading / error states. */
export function TreeView<T extends TreeEntry>({
  entries,
  loading,
  error,
  ...nodeProps
}: TreeViewProps<T>) {
  if (loading) return statusRow('loading...', true)
  if (error) return statusRow(error, false)
  return (
    <>
      {(entries ?? []).map((entry) => (
        <TreeNode key={entry.path} entry={entry} depth={0} {...nodeProps} />
      ))}
    </>
  )
}
